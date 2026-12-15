//! Configuração do painel (`painel/config.json`, ao lado do executável; ver `servidor::pastas`):
//! pasta do servidor, caminho do Java, memória e porta do RCON (T8-09, RNF-08).

use std::fs;
use std::path::{Path, PathBuf};
use std::process::Command;

use serde::{Deserialize, Serialize};

/// Versão atual do arquivo; sobe quando o formato mudar, para migrar arquivos antigos.
pub const VERSAO_ATUAL: u32 = 1;
/// Memória que fica para o Windows e o painel, fora do Xmx.
pub const RESERVA_SISTEMA_MB: u32 = 2048;
pub const MEMORIA_MINIMA_MB: u32 = 2048;
/// Teto da memória do servidor, mesmo em PCs com muita RAM.
pub const MEMORIA_MAXIMA_MB: u32 = 16384;
/// Versão do Java exigida pelo servidor.
pub const JAVA_EXIGIDO: u32 = 21;

/// Configuração gravada em `config.json`.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", default)]
pub struct Config {
    pub versao: u32,
    pub pasta_servidor: String,
    pub java: String,
    pub xms_mb: u32,
    pub xmx_mb: u32,
    pub porta_rcon: u16,
}

impl Default for Config {
    fn default() -> Self {
        Self {
            versao: VERSAO_ATUAL,
            pasta_servidor: String::new(),
            java: String::new(),
            xms_mb: 4096,
            xmx_mb: 8192,
            porta_rcon: 25575,
        }
    }
}

/// Resultado de `testar_config`, mostrado na tela.
#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ResultadoTeste {
    pub pasta_ok: bool,
    pub jar_servidor: Option<String>,
    pub versao_java: Option<u32>,
    pub problemas: Vec<String>,
}

/// Onde procurar a pasta do servidor e o Java na primeira abertura.
pub struct Deteccao<'a> {
    pub pastas: &'a [PathBuf],
    pub raizes_java: &'a [PathBuf],
}

/// Primeira abertura: usa a primeira pasta candidata que existir e o primeiro Java 21 achado.
pub fn detectar(deteccao: &Deteccao) -> Config {
    let pasta = deteccao
        .pastas
        .iter()
        .find(|p| p.is_dir())
        .map(|p| p.to_string_lossy().into_owned())
        .unwrap_or_default();
    let java = deteccao
        .raizes_java
        .iter()
        .find_map(|raiz| procurar_java(raiz))
        .map(|p| p.to_string_lossy().into_owned())
        .unwrap_or_default();
    Config {
        pasta_servidor: pasta,
        java,
        ..Config::default()
    }
}

/// Procura `bin/java.exe` (ou `bin/java`) numa pasta de JDK cujo nome cita a versão 21,
/// até dois níveis abaixo da raiz (ex.: a pasta de Javas do Modrinth).
pub fn procurar_java(raiz: &Path) -> Option<PathBuf> {
    let mut pastas = vec![raiz.to_path_buf()];
    for _ in 0..2 {
        let mut proximas = Vec::new();
        for pasta in &pastas {
            let Ok(entradas) = fs::read_dir(pasta) else {
                continue;
            };
            let mut filhas: Vec<PathBuf> = entradas
                .flatten()
                .filter(|e| e.file_type().is_ok_and(|t| t.is_dir()))
                .map(|e| e.path())
                .collect();
            filhas.sort();
            for filha in filhas {
                let nome = filha.file_name()?.to_string_lossy().to_lowercase();
                if nome.contains(&JAVA_EXIGIDO.to_string()) {
                    for exe in ["java.exe", "java"] {
                        let candidato = filha.join("bin").join(exe);
                        if candidato.is_file() {
                            return Some(candidato);
                        }
                    }
                }
                proximas.push(filha);
            }
        }
        pastas = proximas;
    }
    None
}

/// Lê o `config.json`. Ausente ou corrompido: usa `padrao()` (detecção). Versão antiga: migra.
pub fn carregar(arquivo: &Path, padrao: impl FnOnce() -> Config) -> Config {
    let Ok(texto) = fs::read_to_string(arquivo) else {
        return padrao();
    };
    match serde_json::from_str::<Config>(&texto) {
        Ok(config) => migrar(config),
        Err(_) => {
            // Guarda o arquivo estragado para não perder o que havia nele.
            let _ = fs::rename(arquivo, arquivo.with_extension("json.corrompido"));
            padrao()
        }
    }
}

/// Atualiza um arquivo de versão antiga para a atual (campos novos vêm do padrão).
fn migrar(mut config: Config) -> Config {
    if config.versao < VERSAO_ATUAL {
        config.versao = VERSAO_ATUAL;
    }
    config
}

/// Limites da memória do servidor neste PC, para a tela Configurações.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct LimitesMemoria {
    pub ram_total_mb: u32,
    pub minimo_mb: u32,
    pub maximo_mb: u32,
}

/// O Xmx vai de 2 GB até a RAM do PC menos 2 GB, sem passar de 16 GB.
pub fn limites_memoria(ram_total_mb: u32) -> LimitesMemoria {
    LimitesMemoria {
        ram_total_mb,
        minimo_mb: MEMORIA_MINIMA_MB,
        maximo_mb: maximo_xmx(ram_total_mb),
    }
}

fn maximo_xmx(ram_total_mb: u32) -> u32 {
    ram_total_mb
        .saturating_sub(RESERVA_SISTEMA_MB)
        .clamp(MEMORIA_MINIMA_MB, MEMORIA_MAXIMA_MB)
}

/// Confere a configuração antes de salvar. `ram_total_mb` é a memória do PC.
pub fn validar(config: &Config, ram_total_mb: u32) -> Result<Config, String> {
    if config.versao > VERSAO_ATUAL {
        return Err("Configuração de uma versão mais nova do painel.".into());
    }
    validar_pasta(Path::new(&config.pasta_servidor))?;
    validar_java(Path::new(&config.java))?;
    let maximo = maximo_xmx(ram_total_mb);
    if !(MEMORIA_MINIMA_MB..=maximo).contains(&config.xmx_mb) {
        return Err(format!(
            "A memória máxima precisa ficar entre {MEMORIA_MINIMA_MB} e {maximo} MB neste PC."
        ));
    }
    if !(MEMORIA_MINIMA_MB..=config.xmx_mb).contains(&config.xms_mb) {
        return Err("A memória inicial precisa ficar entre 2048 MB e a memória máxima.".into());
    }
    if config.porta_rcon < 1024 {
        return Err("A porta do RCON precisa ficar entre 1024 e 65535.".into());
    }
    Ok(Config {
        versao: VERSAO_ATUAL,
        ..config.clone()
    })
}

/// A pasta do servidor precisa ser absoluta, existir, ser pasta e não ser a raiz do disco.
pub fn validar_pasta(pasta: &Path) -> Result<(), String> {
    let absoluta = pasta.is_absolute() || pasta.has_root();
    let real = pasta.canonicalize().ok().filter(|p| p.is_dir());
    match real {
        Some(real) if absoluta && real.parent().is_some() => Ok(()),
        Some(_) if absoluta => Err("A pasta do servidor não pode ser a raiz do disco.".into()),
        _ => Err("Escolha uma pasta do servidor que exista.".into()),
    }
}

/// O Java precisa ser um `java.exe` (ou `java`) que exista.
pub fn validar_java(java: &Path) -> Result<(), String> {
    let nome_ok = java
        .file_name()
        .and_then(|n| n.to_str())
        .is_some_and(|n| n.eq_ignore_ascii_case("java.exe") || n == "java");
    if nome_ok && java.is_absolute() && java.is_file() {
        Ok(())
    } else {
        Err("Escolha o java.exe do Java 21.".into())
    }
}

/// Grava o `config.json` de forma atômica (temporário + renomear).
pub fn salvar(arquivo: &Path, config: &Config) -> Result<(), String> {
    let erro = || String::from("Não foi possível salvar a configuração do painel.");
    let texto = serde_json::to_string_pretty(config).map_err(|_| erro())?;
    if let Some(pasta) = arquivo.parent() {
        fs::create_dir_all(pasta).map_err(|_| erro())?;
    }
    let temporario = arquivo.with_extension("json.tmp");
    fs::write(&temporario, texto)
        .and_then(|()| fs::rename(&temporario, arquivo))
        .map_err(|_| {
            let _ = fs::remove_file(&temporario);
            erro()
        })
}

/// Testa a configuração: a pasta existe e tem o .jar do servidor, e `java -version` responde 21.
pub fn testar(config: &Config) -> ResultadoTeste {
    let mut problemas = Vec::new();
    let pasta = Path::new(&config.pasta_servidor);
    let pasta_ok = validar_pasta(pasta).is_ok();
    let jar_servidor = if pasta_ok { procurar_jar(pasta) } else { None };
    if !pasta_ok {
        problemas.push("A pasta do servidor não existe.".into());
    } else if jar_servidor.is_none() {
        problemas.push("Não achei o .jar do servidor nessa pasta.".into());
    }
    let versao_java = if validar_java(Path::new(&config.java)).is_ok() {
        executar_java_version(Path::new(&config.java))
    } else {
        None
    };
    match versao_java {
        Some(v) if v == JAVA_EXIGIDO => {}
        Some(v) => problemas.push(format!(
            "O Java escolhido é o {v}; o servidor precisa do {JAVA_EXIGIDO}."
        )),
        None => problemas.push("O Java escolhido não respondeu.".into()),
    }
    ResultadoTeste {
        pasta_ok,
        jar_servidor,
        versao_java,
        problemas,
    }
}

/// Primeiro `.jar` na raiz da pasta do servidor (ex.: `fabric-server-launch.jar`).
pub fn procurar_jar(pasta: &Path) -> Option<String> {
    let mut jars: Vec<String> = fs::read_dir(pasta)
        .ok()?
        .flatten()
        .filter(|e| e.file_type().is_ok_and(|t| t.is_file()))
        .filter_map(|e| e.file_name().into_string().ok())
        .filter(|n| n.to_lowercase().ends_with(".jar"))
        .collect();
    jars.sort();
    jars.into_iter().next()
}

/// Roda `java -version` direto, sem shell, e lê a versão principal.
pub fn executar_java_version(java: &Path) -> Option<u32> {
    let saida = Command::new(java).arg("-version").output().ok()?;
    let texto = String::from_utf8_lossy(&saida.stderr) + String::from_utf8_lossy(&saida.stdout);
    versao_java(&texto)
}

/// Lê a versão principal da saída de `java -version` (`openjdk version "21.0.5"`, `"1.8.0_392"`).
pub fn versao_java(saida: &str) -> Option<u32> {
    let inicio = saida.find("version \"")? + "version \"".len();
    let resto = &saida[inicio..];
    let versao = &resto[..resto.find('"')?];
    let mut partes = versao.split(['.', '_', '-', '+']);
    let primeira: u32 = partes.next()?.parse().ok()?;
    if primeira == 1 {
        partes.next()?.parse().ok()
    } else {
        Some(primeira)
    }
}

#[cfg(test)]
mod testes {
    use super::*;

    #[test]
    fn limites_da_memoria_conforme_a_ram() {
        assert_eq!(
            limites_memoria(32_768),
            LimitesMemoria {
                ram_total_mb: 32_768,
                minimo_mb: 2048,
                maximo_mb: 16_384
            }
        );
        assert_eq!(limites_memoria(8192).maximo_mb, 6144);
        assert_eq!(limites_memoria(1024).maximo_mb, 2048);
        assert_eq!(limites_memoria(0).maximo_mb, MEMORIA_MINIMA_MB);
        assert_eq!(
            serde_json::to_value(limites_memoria(8192)).unwrap(),
            serde_json::json!({"ramTotalMb": 8192, "minimoMb": 2048, "maximoMb": 6144})
        );
    }

    struct Temp(PathBuf);

    impl Temp {
        fn nova(nome: &str) -> Self {
            let pasta =
                std::env::temp_dir().join(format!("painel-config-{nome}-{}", std::process::id()));
            let _ = fs::remove_dir_all(&pasta);
            fs::create_dir_all(&pasta).unwrap();
            Temp(pasta)
        }
    }

    impl Drop for Temp {
        fn drop(&mut self) {
            let _ = fs::remove_dir_all(&self.0);
        }
    }

    /// Monta uma pasta de servidor com .jar e um `java.exe` falso.
    fn ambiente(t: &Temp) -> Config {
        let servidor = t.0.join("servidor");
        fs::create_dir_all(&servidor).unwrap();
        fs::write(servidor.join("fabric-server-launch.jar"), "").unwrap();
        let bin = t.0.join("zulu21.38.21-ca-jre21.0.5-win_x64").join("bin");
        fs::create_dir_all(&bin).unwrap();
        fs::write(bin.join("java.exe"), "").unwrap();
        Config {
            pasta_servidor: servidor.to_string_lossy().into_owned(),
            java: bin.join("java.exe").to_string_lossy().into_owned(),
            ..Config::default()
        }
    }

    #[test]
    fn arquivo_ausente_usa_o_padrao() {
        let t = Temp::nova("ausente");
        let config = carregar(&t.0.join("config.json"), || Config {
            pasta_servidor: "detectada".into(),
            ..Config::default()
        });
        assert_eq!(config.pasta_servidor, "detectada");
    }

    #[test]
    fn arquivo_corrompido_usa_o_padrao_e_guarda_o_estragado() {
        let t = Temp::nova("corrompido");
        let arquivo = t.0.join("config.json");
        fs::write(&arquivo, "{ isso não é json").unwrap();
        assert_eq!(carregar(&arquivo, Config::default), Config::default());
        assert!(t.0.join("config.json.corrompido").exists());
    }

    #[test]
    fn versao_antiga_migra_e_completa_os_campos() {
        let t = Temp::nova("antiga");
        let arquivo = t.0.join("config.json");
        fs::write(&arquivo, r#"{"versao":0,"pastaServidor":"D:\\Mine"}"#).unwrap();
        let config = carregar(&arquivo, || unreachable!());
        assert_eq!(config.versao, VERSAO_ATUAL);
        assert_eq!(config.pasta_servidor, r"D:\Mine");
        assert_eq!(config.xmx_mb, Config::default().xmx_mb);
    }

    #[test]
    fn salva_e_le_de_volta() {
        let t = Temp::nova("salvar");
        let arquivo = t.0.join("dados/config.json");
        let config = ambiente(&t);
        salvar(&arquivo, &config).unwrap();
        assert_eq!(carregar(&arquivo, || unreachable!()), config);
        assert!(!t.0.join("dados/config.json.tmp").exists());
    }

    #[test]
    fn falha_ao_salvar_nao_deixa_temporario() {
        let t = Temp::nova("salvar-falha");
        let arquivo = t.0.join("config.json");
        fs::create_dir(&arquivo).unwrap();
        assert!(salvar(&arquivo, &Config::default()).is_err());
        assert!(!t.0.join("config.json.tmp").exists());
    }

    #[test]
    fn detecta_pasta_e_java_do_modrinth() {
        let t = Temp::nova("detectar");
        let esperado = ambiente(&t);
        fs::create_dir_all(t.0.join("zulu17.44-ca-jre17/bin")).unwrap();
        fs::write(t.0.join("zulu17.44-ca-jre17/bin/java.exe"), "").unwrap();
        let config = detectar(&Deteccao {
            pastas: &[
                t.0.join("nao-existe"),
                PathBuf::from(&esperado.pasta_servidor),
            ],
            raizes_java: &[t.0.join("nao-existe"), t.0.clone()],
        });
        assert_eq!(config.pasta_servidor, esperado.pasta_servidor);
        assert_eq!(config.java, esperado.java);
        let vazia = detectar(&Deteccao {
            pastas: &[],
            raizes_java: &[],
        });
        assert_eq!(vazia, Config::default());
    }

    #[test]
    fn procura_java_dois_niveis_abaixo() {
        let t = Temp::nova("java-fundo");
        let bin = t.0.join("meta/java_versions/jdk-21.0.5/bin");
        fs::create_dir_all(&bin).unwrap();
        fs::write(bin.join("java"), "").unwrap();
        assert_eq!(procurar_java(&t.0.join("meta")), Some(bin.join("java")));
        assert_eq!(procurar_java(&t.0.join("nao-existe")), None);
    }

    #[test]
    fn valida_configuracao_certa() {
        let t = Temp::nova("valida");
        let config = ambiente(&t);
        assert_eq!(validar(&config, 16384), Ok(config));
    }

    #[test]
    fn xmx_limitado_pela_ram_do_pc() {
        let t = Temp::nova("ram");
        let config = ambiente(&t);
        assert!(
            validar(
                &Config {
                    xmx_mb: 14336,
                    ..config.clone()
                },
                16384
            )
            .is_ok()
        );
        assert!(
            validar(
                &Config {
                    xmx_mb: 14337,
                    ..config.clone()
                },
                16384
            )
            .is_err()
        );
        assert!(
            validar(
                &Config {
                    xmx_mb: 1023,
                    xms_mb: 1023,
                    ..config.clone()
                },
                16384
            )
            .is_err()
        );
        assert!(
            validar(
                &Config {
                    xms_mb: 9000,
                    ..config.clone()
                },
                16384
            )
            .is_err()
        );
        let pouca = Config {
            xmx_mb: 2048,
            xms_mb: 2048,
            ..config.clone()
        };
        assert!(validar(&pouca, 2048).is_ok());
        let muita = Config {
            xmx_mb: MEMORIA_MAXIMA_MB,
            ..config.clone()
        };
        assert!(validar(&muita, 65536).is_ok());
        let demais = Config {
            xmx_mb: MEMORIA_MAXIMA_MB + 1,
            ..config.clone()
        };
        assert!(validar(&demais, 65536).is_err());
        let pouco_xms = Config {
            xms_mb: MEMORIA_MINIMA_MB - 1,
            ..config.clone()
        };
        assert!(validar(&pouco_xms, 16384).is_err());
        assert!(
            validar(
                &Config {
                    porta_rcon: 80,
                    ..config.clone()
                },
                16384
            )
            .is_err()
        );
        assert!(
            validar(
                &Config {
                    versao: VERSAO_ATUAL + 1,
                    ..config
                },
                16384
            )
            .is_err()
        );
    }

    #[test]
    fn recusa_pasta_invalida() {
        let t = Temp::nova("pasta");
        let config = ambiente(&t);
        let arquivo = t.0.join("arquivo.txt");
        fs::write(&arquivo, "").unwrap();
        for pasta in [
            arquivo.to_string_lossy().into_owned(),
            t.0.join("nao-existe").to_string_lossy().into_owned(),
            "/".into(),
            "relativa".into(),
            String::new(),
        ] {
            let c = Config {
                pasta_servidor: pasta.clone(),
                ..config.clone()
            };
            assert!(validar(&c, 16384).is_err(), "aceitou {pasta:?}");
        }
        assert_eq!(
            validar_pasta(Path::new("/")),
            Err("A pasta do servidor não pode ser a raiz do disco.".into())
        );
    }

    #[test]
    fn recusa_java_que_nao_e_java_exe_existente() {
        let t = Temp::nova("java");
        let config = ambiente(&t);
        let outro = t.0.join("cmd.exe");
        fs::write(&outro, "").unwrap();
        for java in [
            outro.to_string_lossy().into_owned(),
            t.0.join("java.exe").to_string_lossy().into_owned(),
            "java.exe".into(),
            "cmd /c java.exe".into(),
            "java.exe & calc".into(),
            String::new(),
        ] {
            let c = Config {
                java: java.clone(),
                ..config.clone()
            };
            assert!(validar(&c, 16384).is_err(), "aceitou {java:?}");
        }
    }

    #[test]
    fn le_a_versao_do_java() {
        assert_eq!(
            versao_java("openjdk version \"21.0.5\" 2024-10-15 LTS"),
            Some(21)
        );
        assert_eq!(versao_java("java version \"1.8.0_392\""), Some(8));
        assert_eq!(versao_java("openjdk version \"17\""), Some(17));
        assert_eq!(versao_java("openjdk version \"21-ea\""), Some(21));
        for ruim in [
            "",
            "version",
            "version \"abc\"",
            "version \"21.0.5",
            "version \"1\"",
        ] {
            assert_eq!(versao_java(ruim), None, "leu {ruim:?}");
        }
    }

    #[test]
    fn testar_aponta_os_problemas() {
        let t = Temp::nova("testar");
        let config = ambiente(&t);
        // O java.exe falso não executa: o teste diz que o Java não respondeu.
        let r = testar(&config);
        assert!(r.pasta_ok);
        assert_eq!(r.jar_servidor.as_deref(), Some("fabric-server-launch.jar"));
        assert_eq!(r.versao_java, None);
        assert_eq!(r.problemas, ["O Java escolhido não respondeu."]);

        fs::remove_file(Path::new(&config.pasta_servidor).join("fabric-server-launch.jar"))
            .unwrap();
        assert!(testar(&config).problemas[0].contains(".jar"));

        let sem_pasta = Config {
            pasta_servidor: "/nao/existe".into(),
            ..config
        };
        let r = testar(&sem_pasta);
        assert!(!r.pasta_ok);
        assert_eq!(r.jar_servidor, None);
    }

    #[cfg(unix)]
    #[test]
    fn testar_roda_o_java_sem_shell() {
        use std::os::unix::fs::PermissionsExt;
        let t = Temp::nova("java-falso");
        let mut config = ambiente(&t);
        let java = t.0.join("jdk-21/bin/java");
        fs::create_dir_all(java.parent().unwrap()).unwrap();
        for (versao, esperado) in [("21.0.5", None), ("17.0.2", Some("17"))] {
            fs::write(
                &java,
                format!("#!/bin/sh\necho 'openjdk version \"{versao}\"' >&2\n"),
            )
            .unwrap();
            fs::set_permissions(&java, fs::Permissions::from_mode(0o755)).unwrap();
            config.java = java.to_string_lossy().into_owned();
            let r = testar(&config);
            assert_eq!(
                r.versao_java,
                versao.split('.').next().unwrap().parse().ok()
            );
            match esperado {
                None => assert!(r.problemas.is_empty(), "{:?}", r.problemas),
                Some(v) => assert!(r.problemas[0].contains(v)),
            }
        }
    }

    #[test]
    fn serializa_para_o_frontend() {
        let json = serde_json::to_value(Config::default()).unwrap();
        for campo in [
            "versao",
            "pastaServidor",
            "java",
            "xmsMb",
            "xmxMb",
            "portaRcon",
        ] {
            assert!(json.get(campo).is_some(), "faltou {campo}");
        }
    }
}
