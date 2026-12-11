//! Comandos da configuração do painel: `obter_config`, `salvar_config` e `testar_config`.

use std::path::{Path, PathBuf};

use tauri::{AppHandle, Manager};

use crate::comandos::historico::registrar;
use crate::seguranca::nivel;
use crate::servidor::config::{self, Config, Deteccao, PASTA_PADRAO, ResultadoTeste};

/// `config.json` na pasta de dados do app (fora do repositório e da pasta do servidor).
pub fn arquivo(app: &AppHandle) -> Result<PathBuf, String> {
    app.path()
        .app_data_dir()
        .map(|pasta| pasta.join("config.json"))
        .map_err(|_| String::from("Não achei a pasta de dados do painel."))
}

/// Lê a configuração; na primeira abertura detecta `D:\Server Mine` e o Java do Modrinth.
#[tauri::command]
pub fn obter_config(app: AppHandle) -> Result<Config, String> {
    nivel::exigir("obter_config")?;
    Ok(obter_em(&arquivo(&app)?))
}

/// Valida e salva a configuração; devolve o que foi gravado.
#[tauri::command]
pub fn salvar_config(app: AppHandle, config: Config) -> Result<Config, String> {
    nivel::exigir("salvar_config")?;
    let resultado = arquivo(&app).and_then(|a| salvar_em(&a, &config, ram_total_mb()));
    registrar("salvar_config", &resultado, "");
    resultado
}

/// Confere a pasta (com o .jar do servidor) e o Java (`java -version` responde 21).
#[tauri::command]
pub fn testar_config(config: Config) -> Result<ResultadoTeste, String> {
    nivel::exigir("testar_config")?;
    Ok(config::testar(&config))
}

pub fn obter_em(arquivo: &Path) -> Config {
    config::carregar(arquivo, || {
        let pastas = [PathBuf::from(PASTA_PADRAO)];
        let raizes_java = raizes_java_modrinth();
        config::detectar(&Deteccao {
            pastas: &pastas,
            raizes_java: &raizes_java,
        })
    })
}

pub fn salvar_em(arquivo: &Path, config: &Config, ram_total_mb: u32) -> Result<Config, String> {
    let valida = config::validar(config, ram_total_mb)?;
    config::salvar(arquivo, &valida)?;
    Ok(valida)
}

/// Pastas onde o app do Modrinth guarda os Javas que baixa.
fn raizes_java_modrinth() -> Vec<PathBuf> {
    std::env::var_os("APPDATA")
        .map(PathBuf::from)
        .map(|appdata| {
            ["ModrinthApp", "com.modrinth.theseus"]
                .iter()
                .map(|app| appdata.join(app).join("meta").join("java_versions"))
                .collect()
        })
        .unwrap_or_default()
}

/// Memória total do PC em MB (para limitar o Xmx).
#[cfg(windows)]
pub fn ram_total_mb() -> u32 {
    #[repr(C)]
    struct MemoryStatusEx {
        dw_length: u32,
        dw_memory_load: u32,
        ull_total_phys: u64,
        ull_avail_phys: u64,
        ull_total_page_file: u64,
        ull_avail_page_file: u64,
        ull_total_virtual: u64,
        ull_avail_virtual: u64,
        ull_avail_extended_virtual: u64,
    }
    #[link(name = "kernel32")]
    unsafe extern "system" {
        fn GlobalMemoryStatusEx(buffer: *mut MemoryStatusEx) -> i32;
    }
    let mut status = MemoryStatusEx {
        dw_length: std::mem::size_of::<MemoryStatusEx>() as u32,
        dw_memory_load: 0,
        ull_total_phys: 0,
        ull_avail_phys: 0,
        ull_total_page_file: 0,
        ull_avail_page_file: 0,
        ull_total_virtual: 0,
        ull_avail_virtual: 0,
        ull_avail_extended_virtual: 0,
    };
    // SAFETY: a struct tem o layout de MEMORYSTATUSEX e dw_length preenchido, como a API pede.
    let ok = unsafe { GlobalMemoryStatusEx(&mut status) } != 0;
    if ok {
        u32::try_from(status.ull_total_phys / (1024 * 1024)).unwrap_or(u32::MAX)
    } else {
        config::MEMORIA_MINIMA_MB + config::RESERVA_SISTEMA_MB
    }
}

/// Memória total do PC em MB (para limitar o Xmx).
#[cfg(not(windows))]
pub fn ram_total_mb() -> u32 {
    std::fs::read_to_string("/proc/meminfo")
        .ok()
        .and_then(|texto| ler_meminfo(&texto))
        .unwrap_or(config::MEMORIA_MINIMA_MB + config::RESERVA_SISTEMA_MB)
}

#[cfg(not(windows))]
fn ler_meminfo(texto: &str) -> Option<u32> {
    let linha = texto.lines().find(|l| l.starts_with("MemTotal:"))?;
    let kb: u64 = linha.split_whitespace().nth(1)?.parse().ok()?;
    u32::try_from(kb / 1024).ok()
}

#[cfg(test)]
mod testes {
    use super::*;
    use std::fs;

    fn temp(nome: &str) -> PathBuf {
        let pasta =
            std::env::temp_dir().join(format!("painel-cmd-config-{nome}-{}", std::process::id()));
        let _ = fs::remove_dir_all(&pasta);
        fs::create_dir_all(&pasta).unwrap();
        pasta
    }

    #[test]
    fn obter_sem_arquivo_devolve_a_deteccao() {
        let pasta = temp("obter");
        let config = obter_em(&pasta.join("config.json"));
        assert_eq!(config.versao, config::VERSAO_ATUAL);
        fs::remove_dir_all(pasta).unwrap();
    }

    #[test]
    fn salvar_valida_antes_de_gravar() {
        let pasta = temp("salvar");
        let arquivo = pasta.join("config.json");
        let invalida = Config {
            pasta_servidor: "../../Windows".into(),
            ..Config::default()
        };
        assert!(salvar_em(&arquivo, &invalida, 16384).is_err());
        assert!(!arquivo.exists());

        let servidor = pasta.join("servidor");
        fs::create_dir_all(servidor.join("bin")).unwrap();
        fs::write(servidor.join("bin/java.exe"), "").unwrap();
        let valida = Config {
            pasta_servidor: servidor.to_string_lossy().into_owned(),
            java: servidor.join("bin/java.exe").to_string_lossy().into_owned(),
            ..Config::default()
        };
        assert_eq!(salvar_em(&arquivo, &valida, 16384), Ok(valida.clone()));
        assert_eq!(obter_em(&arquivo), valida);
        fs::remove_dir_all(pasta).unwrap();
    }

    #[test]
    fn testar_config_responde_sem_executar_java_invalido() {
        let r = testar_config(Config {
            java: "cmd.exe".into(),
            ..Config::default()
        })
        .unwrap();
        assert_eq!(r.versao_java, None);
        assert!(!r.problemas.is_empty());
    }

    #[test]
    fn le_a_memoria_do_meminfo() {
        assert_eq!(
            ler_meminfo("MemTotal:       16384000 kB\nMemFree: 1 kB"),
            Some(16000)
        );
        assert_eq!(ler_meminfo("MemFree: 1 kB"), None);
        assert!(ram_total_mb() >= config::MEMORIA_MINIMA_MB);
    }

    #[test]
    fn raizes_do_modrinth_vem_do_appdata() {
        // Sem APPDATA (Linux) não há onde procurar; no Windows são duas pastas.
        let raizes = raizes_java_modrinth();
        assert!(raizes.is_empty() || raizes.len() == 2);
        assert!(raizes.iter().all(|r| r.ends_with("meta/java_versions")));
    }
}
