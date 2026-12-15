//! Comandos da configuração do painel: `obter_config`, `salvar_config`, `testar_config` e
//! `limites_memoria`.

use std::path::{Path, PathBuf};

use tauri::{AppHandle, Manager};

use crate::comandos::historico::registrar;
use crate::seguranca::nivel;
use crate::servidor::config::{self, Config, Deteccao, LimitesMemoria, ResultadoTeste};
use crate::servidor::pastas::Pastas;

/// Pastas do app, a partir de onde está o executável. No build de desenvolvimento, a variável
/// `PAINEL_PASTA_BASE` (do ambiente ou do `.env.local`) troca a base.
pub fn localizar_pastas() -> Option<Pastas> {
    #[cfg(debug_assertions)]
    if let Some(base) = base_de_desenvolvimento() {
        return Some(Pastas::nova(base));
    }
    Pastas::do_executavel(&std::env::current_exe().ok()?)
}

#[cfg(debug_assertions)]
fn base_de_desenvolvimento() -> Option<PathBuf> {
    use crate::servidor::pastas::{VARIAVEL_BASE, base_do_env};
    if let Some(base) = std::env::var_os(VARIAVEL_BASE) {
        return Some(PathBuf::from(base)).filter(|b| b.is_absolute());
    }
    let env = Path::new(env!("CARGO_MANIFEST_DIR")).join("../.env.local");
    base_do_env(&std::fs::read_to_string(env).ok()?)
}

/// `painel/config.json`, ao lado do executável.
pub fn arquivo(app: &AppHandle) -> Result<PathBuf, String> {
    app.try_state::<Pastas>()
        .map(|pastas| pastas.config())
        .ok_or_else(|| String::from("Não achei a pasta de dados do painel."))
}

/// Lê a configuração; na primeira abertura detecta a pasta `servidor` ao lado do executável e
/// o Java do Modrinth.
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

/// Limites da memória neste PC (mínimo, máximo e RAM total), para a tela Configurações.
#[tauri::command]
pub fn limites_memoria() -> Result<LimitesMemoria, String> {
    nivel::exigir("limites_memoria")?;
    Ok(config::limites_memoria(ram_total_mb()))
}

/// Confere a pasta (com o .jar do servidor) e o Java (`java -version` responde 21).
#[tauri::command]
pub fn testar_config(config: Config) -> Result<ResultadoTeste, String> {
    nivel::exigir("testar_config")?;
    Ok(config::testar(&config))
}

pub fn obter_em(arquivo: &Path) -> Config {
    let pastas = Pastas::do_config(arquivo);
    let mut config = config::carregar(arquivo, || {
        let servidor: Vec<PathBuf> = pastas.iter().map(Pastas::servidor).collect();
        let raizes_java = raizes_java_modrinth();
        config::detectar(&Deteccao {
            pastas: &servidor,
            raizes_java: &raizes_java,
        })
    });
    if let Some(pastas) = &pastas {
        config.pasta_servidor = pastas.para_usar(&config.pasta_servidor);
        config.java = pastas.para_usar(&config.java);
    }
    config
}

pub fn salvar_em(arquivo: &Path, config: &Config, ram_total_mb: u32) -> Result<Config, String> {
    let valida = config::validar(config, ram_total_mb)?;
    let mut gravada = valida.clone();
    if let Some(pastas) = Pastas::do_config(arquivo) {
        gravada.pasta_servidor = pastas.para_gravar(&valida.pasta_servidor);
        gravada.java = pastas.para_gravar(&valida.java);
    }
    config::salvar(arquivo, &gravada)?;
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

#[cfg(any(test, not(windows)))]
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
        let base = temp("obter");
        let arquivo = base.join("painel/config.json");
        // Sem a pasta `servidor` ao lado, fica vazio: nunca usa outra pasta do PC.
        let config = obter_em(&arquivo);
        assert_eq!(config.versao, config::VERSAO_ATUAL);
        assert_eq!(config.pasta_servidor, "");

        fs::create_dir(base.join("servidor")).unwrap();
        assert_eq!(
            PathBuf::from(obter_em(&arquivo).pasta_servidor),
            base.join("servidor")
        );
        fs::remove_dir_all(base).unwrap();
    }

    #[test]
    fn a_pasta_inteira_pode_mudar_de_lugar() {
        let raiz = temp("arrastar");
        let antes = raiz.join("antes/Server Cobbleverse");
        let depois = raiz.join("outro lugar/Server Cobbleverse");
        let java_de_fora = raiz.join("jdk-21/bin/java.exe");
        fs::create_dir_all(antes.join("servidor")).unwrap();
        fs::create_dir_all(java_de_fora.parent().unwrap()).unwrap();
        fs::write(&java_de_fora, "").unwrap();
        let config = Config {
            pasta_servidor: antes.join("servidor").to_string_lossy().into_owned(),
            java: java_de_fora.to_string_lossy().into_owned(),
            xmx_mb: 6144,
            ..Config::default()
        };
        salvar_em(&antes.join("painel/config.json"), &config, 16384).unwrap();

        fs::create_dir_all(depois.parent().unwrap()).unwrap();
        fs::rename(&antes, &depois).unwrap();

        let lida = obter_em(&depois.join("painel/config.json"));
        assert_eq!(PathBuf::from(&lida.pasta_servidor), depois.join("servidor"));
        assert_eq!(lida.java, config.java);
        assert_eq!(lida.xmx_mb, 6144);
        assert!(config::validar(&lida, 16384).is_ok());
        fs::remove_dir_all(raiz).unwrap();
    }

    #[test]
    fn config_adulterada_com_caminho_que_sobe_e_recusada() {
        let base = temp("adulterada");
        let arquivo = base.join("painel/config.json");
        fs::create_dir_all(arquivo.parent().unwrap()).unwrap();
        fs::write(
            &arquivo,
            r#"{"versao":1,"pastaServidor":"servidor/../../"}"#,
        )
        .unwrap();
        let lida = obter_em(&arquivo);
        assert!(config::validar_pasta(Path::new(&lida.pasta_servidor)).is_err());
        fs::remove_dir_all(base).unwrap();
    }

    #[test]
    fn salvar_valida_antes_de_gravar() {
        let pasta = temp("salvar");
        let arquivo = pasta.join("painel/config.json");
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
            java: servidor
                .join("bin")
                .join("java.exe")
                .to_string_lossy()
                .into_owned(),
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
