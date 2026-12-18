//! Resumo da tela Início: versões, memória do processo, disco e backups.

use std::path::Path;
use std::sync::Arc;

use serde::Serialize;
use tauri::{AppHandle, State};

use crate::comandos::config::{arquivo, obter_em};
use crate::seguranca::nivel;
use crate::servidor::config::{Config, executar_java_version, validar_java};
use crate::servidor::processo::Gerenciador;
use crate::servidor::resumo::{self, UltimoBackup, Versoes};

/// Resposta de `resumo_inicio`. Bytes, para o front formatar como o Explorador.
#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ResumoInicio {
    pub versoes: Versoes,
    /// Versão principal do Java configurado (ex.: 21).
    pub java: Option<u32>,
    /// Memória do processo do servidor (conjunto de trabalho), se o painel o iniciou.
    pub memoria_usada_bytes: Option<u64>,
    /// Xmx da configuração.
    pub memoria_maxima_bytes: u64,
    /// Espaço livre e total do disco da pasta do servidor.
    pub disco_livre_bytes: Option<u64>,
    pub disco_total_bytes: Option<u64>,
    pub backups_bytes: u64,
    pub ultimo_backup: Option<UltimoBackup>,
}

/// Monta o resumo a partir da configuração e do PID do processo (se houver).
pub fn montar(config: &Config, pid: Option<u32>) -> ResumoInicio {
    let pasta = Path::new(&config.pasta_servidor);
    let java = validar_java(Path::new(&config.java))
        .ok()
        .and_then(|()| executar_java_version(Path::new(&config.java)));
    let (livre, total) = disco(pasta).unzip();
    ResumoInicio {
        versoes: resumo::versoes(pasta),
        java,
        memoria_usada_bytes: pid.and_then(memoria_do_processo),
        memoria_maxima_bytes: u64::from(config.xmx_mb) * 1024 * 1024,
        disco_livre_bytes: livre,
        disco_total_bytes: total,
        backups_bytes: resumo::tamanho_backups(pasta),
        ultimo_backup: resumo::ultimo_backup(pasta).ok().flatten(),
    }
}

/// Resumo para a tela Início.
#[tauri::command]
pub async fn resumo_inicio(
    app: AppHandle,
    gerenciador: State<'_, Arc<Gerenciador>>,
) -> Result<ResumoInicio, String> {
    nivel::exigir("resumo_inicio")?;
    let config = obter_em(&arquivo(&app)?);
    let pid = gerenciador.pid();
    tauri::async_runtime::spawn_blocking(move || montar(&config, pid))
        .await
        .map_err(|_| String::from("Não foi possível montar o resumo."))
}

/// Memória do processo (conjunto de trabalho, como o Gerenciador de Tarefas mostra).
#[cfg(windows)]
fn memoria_do_processo(pid: u32) -> Option<u64> {
    #[repr(C)]
    struct ProcessMemoryCounters {
        cb: u32,
        page_fault_count: u32,
        peak_working_set_size: usize,
        working_set_size: usize,
        quota_peak_paged_pool_usage: usize,
        quota_paged_pool_usage: usize,
        quota_peak_non_paged_pool_usage: usize,
        quota_non_paged_pool_usage: usize,
        pagefile_usage: usize,
        peak_pagefile_usage: usize,
    }
    const PROCESS_QUERY_LIMITED_INFORMATION: u32 = 0x1000;
    #[link(name = "kernel32")]
    unsafe extern "system" {
        fn OpenProcess(acesso: u32, herdar: i32, pid: u32) -> *mut std::ffi::c_void;
        fn CloseHandle(handle: *mut std::ffi::c_void) -> i32;
        fn K32GetProcessMemoryInfo(
            processo: *mut std::ffi::c_void,
            contadores: *mut ProcessMemoryCounters,
            tamanho: u32,
        ) -> i32;
    }
    let tamanho = std::mem::size_of::<ProcessMemoryCounters>() as u32;
    let mut contadores = ProcessMemoryCounters {
        cb: tamanho,
        page_fault_count: 0,
        peak_working_set_size: 0,
        working_set_size: 0,
        quota_peak_paged_pool_usage: 0,
        quota_paged_pool_usage: 0,
        quota_peak_non_paged_pool_usage: 0,
        quota_non_paged_pool_usage: 0,
        pagefile_usage: 0,
        peak_pagefile_usage: 0,
    };
    // SAFETY: o handle é conferido antes do uso e fechado depois; a struct tem o layout de
    // PROCESS_MEMORY_COUNTERS com `cb` preenchido, como a API pede.
    unsafe {
        let processo = OpenProcess(PROCESS_QUERY_LIMITED_INFORMATION, 0, pid);
        if processo.is_null() {
            return None;
        }
        let ok = K32GetProcessMemoryInfo(processo, &mut contadores, tamanho) != 0;
        CloseHandle(processo);
        ok.then_some(contadores.working_set_size as u64)
    }
}

/// Memória do processo (VmRSS do `/proc`).
#[cfg(not(windows))]
fn memoria_do_processo(pid: u32) -> Option<u64> {
    let status = std::fs::read_to_string(format!("/proc/{pid}/status")).ok()?;
    ler_vmrss(&status)
}

#[cfg(any(test, not(windows)))]
fn ler_vmrss(status: &str) -> Option<u64> {
    let linha = status.lines().find(|l| l.starts_with("VmRSS:"))?;
    let kb: u64 = linha.split_whitespace().nth(1)?.parse().ok()?;
    Some(kb * 1024)
}

/// Espaço livre e total do disco onde está a pasta (como o Explorador mostra).
#[cfg(windows)]
pub fn disco(pasta: &Path) -> Option<(u64, u64)> {
    use std::os::windows::ffi::OsStrExt;
    #[link(name = "kernel32")]
    unsafe extern "system" {
        fn GetDiskFreeSpaceExW(
            pasta: *const u16,
            livre_para_usuario: *mut u64,
            total: *mut u64,
            livre_total: *mut u64,
        ) -> i32;
    }
    if !pasta.is_dir() {
        return None;
    }
    let largo: Vec<u16> = pasta.as_os_str().encode_wide().chain(Some(0)).collect();
    let (mut livre, mut total, mut livre_total) = (0u64, 0u64, 0u64);
    // SAFETY: `largo` termina em zero e os três ponteiros apontam para u64 válidos.
    let ok =
        unsafe { GetDiskFreeSpaceExW(largo.as_ptr(), &mut livre, &mut total, &mut livre_total) }
            != 0;
    ok.then_some((livre, total))
}

/// Fora do Windows o disco não é medido (o painel roda no PC Windows do servidor).
#[cfg(not(windows))]
pub fn disco(_pasta: &Path) -> Option<(u64, u64)> {
    None
}

#[cfg(test)]
mod testes {
    use super::*;
    use std::fs;

    #[test]
    fn monta_o_resumo_de_uma_pasta_de_teste() {
        let base = std::env::temp_dir().join(format!("painel-inicio-{}", std::process::id()));
        let _ = fs::remove_dir_all(&base);
        fs::create_dir_all(base.join("versions/1.21.1")).unwrap();
        fs::create_dir_all(base.join("backup")).unwrap();
        fs::write(base.join("backup/2026-12-10_18.00.00.zip"), [0u8; 2048]).unwrap();
        let config = Config {
            pasta_servidor: base.to_string_lossy().into_owned(),
            java: "cmd.exe".into(),
            xmx_mb: 8192,
            ..Config::default()
        };
        let resumo = montar(&config, Some(std::process::id()));
        assert_eq!(resumo.versoes.minecraft.as_deref(), Some("1.21.1"));
        assert_eq!(resumo.java, None, "Java fora da regra nem é executado");
        assert_eq!(resumo.memoria_maxima_bytes, 8192 * 1024 * 1024);
        assert_eq!(resumo.backups_bytes, 2048);
        let ultimo = resumo.ultimo_backup.expect("último backup");
        assert_eq!(ultimo.nome, "2026-12-10_18.00.00.zip");
        assert_eq!(ultimo.origem, crate::servidor::backups::Origem::Automatico);
        assert!(resumo.memoria_usada_bytes.is_some_and(|m| m > 0));
        fs::remove_dir_all(base).unwrap();
    }

    #[test]
    fn pasta_inexistente_nao_quebra() {
        let resumo = montar(&Config::default(), None);
        assert_eq!(resumo.versoes, Versoes::default());
        assert_eq!(resumo.backups_bytes, 0);
        assert_eq!(resumo.memoria_usada_bytes, None);
        assert_eq!(resumo.ultimo_backup, None);
    }

    #[test]
    fn le_a_memoria_do_proc() {
        assert_eq!(
            ler_vmrss("Name: java\nVmRSS:\t  2048 kB\n"),
            Some(2048 * 1024)
        );
        assert_eq!(ler_vmrss("Name: java\n"), None);
        assert_eq!(memoria_do_processo(u32::MAX), None);
        // O disco só é medido no Windows.
        assert_eq!(disco(Path::new("/")).is_some(), cfg!(windows));
        assert_eq!(disco(Path::new("/nao/existe")), None);
    }

    #[test]
    fn serializa_para_o_front() {
        let json = serde_json::to_value(montar(&Config::default(), None)).unwrap();
        for campo in [
            "versoes",
            "java",
            "memoriaUsadaBytes",
            "memoriaMaximaBytes",
            "discoLivreBytes",
            "discoTotalBytes",
            "backupsBytes",
            "ultimoBackup",
        ] {
            assert!(json.get(campo).is_some(), "faltou {campo}");
        }
    }
}
