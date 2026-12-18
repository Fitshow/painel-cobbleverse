//! Comandos do processo do servidor: `iniciar_servidor`, `parar_servidor`, `forcar_parada` e
//! `estado_servidor`. O Java e os argumentos vêm só da configuração validada, nunca do front.

use std::ffi::OsString;
use std::path::{Path, PathBuf};
use std::sync::Arc;

use serde::Serialize;
use tauri::{AppHandle, Emitter, Manager, State};

use crate::comandos::config::{arquivo, obter_em, ram_total_mb};
use crate::comandos::historico::registrar;
use crate::comandos::log::LogVivo;
use crate::seguranca::nivel;
use crate::servidor::config::{self, Config};
use crate::servidor::processo::{
    ESPERA_PARAR, Estado, Gerenciador, Ouvinte, argumentos, ja_rodando,
};
use crate::servidor::propriedades;

/// Porta do jogo e pasta do mundo, se o `server.properties` não disser outras.
const PORTA_PADRAO: u16 = 25565;
const MUNDO_PADRAO: &str = "world";

/// Avisa o front das mudanças de estado (`servidor://estado`) e passa as linhas da saída do
/// processo para o log ao vivo.
pub struct Emissor {
    pub app: AppHandle,
    pub log: Arc<LogVivo>,
}

impl Ouvinte for Emissor {
    fn estado(&self, estado: Estado) {
        let _ = self.app.emit("servidor://estado", estado);
        crate::comandos::bandeja::atualizar(&self.app, estado);
        crate::comandos::discord::ao_mudar_estado(&self.app, estado);
        crate::comandos::jogadores_online::ao_mudar_estado(&self.app, estado);
        crate::comandos::vigia::ao_mudar_estado(&self.app, estado);
    }

    fn linha(&self, linha: &str) {
        self.log.receber(linha);
    }
}

/// Estado e tempo ligado, para a tela.
#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct StatusServidor {
    pub estado: Estado,
    pub segundos_ligado: Option<u64>,
}

/// O que é preciso para iniciar, montado só a partir da configuração validada.
#[derive(Debug, PartialEq, Eq)]
pub struct Inicio {
    pub java: PathBuf,
    pub args: Vec<OsString>,
    pub pasta: PathBuf,
    pub ja_rodando: bool,
}

/// Pasta do mundo (`level-name`) e porta do jogo (`server-port`) do `server.properties`.
pub fn mundo_e_porta(pasta: &Path) -> (String, u16) {
    let props = propriedades::ler_da_pasta(pasta).unwrap_or_default();
    let mundo = props
        .get("level-name")
        .filter(|m| !m.is_empty())
        .cloned()
        .unwrap_or_else(|| MUNDO_PADRAO.into());
    let porta = props
        .get("server-port")
        .and_then(|p| p.parse().ok())
        .unwrap_or(PORTA_PADRAO);
    (mundo, porta)
}

/// Lê e valida a configuração, acha o .jar e confere se o servidor já roda fora do painel.
pub fn preparar_inicio(config: &Config, ram_total_mb: u32) -> Result<Inicio, String> {
    let config = config::validar(config, ram_total_mb)?;
    let pasta = PathBuf::from(&config.pasta_servidor);
    let jar = config::procurar_jar(&pasta)
        .ok_or_else(|| String::from("Não achei o .jar do servidor na pasta configurada."))?;
    let (mundo, porta) = mundo_e_porta(&pasta);
    Ok(Inicio {
        java: PathBuf::from(&config.java),
        args: argumentos(config.xms_mb, config.xmx_mb, &jar),
        ja_rodando: ja_rodando(&pasta, &mundo, porta),
        pasta,
    })
}

pub fn status(gerenciador: &Gerenciador) -> StatusServidor {
    StatusServidor {
        estado: gerenciador.estado(),
        segundos_ligado: gerenciador.tempo_ligado().map(|t| t.as_secs()),
    }
}

fn iniciar_com(gerenciador: &Arc<Gerenciador>, config: &Config, ram: u32) -> Result<(), String> {
    let inicio = preparar_inicio(config, ram)?;
    gerenciador.iniciar(&inicio.java, &inicio.args, &inicio.pasta, inicio.ja_rodando)
}

/// Inicia o servidor com a configuração salva (substitui o `iniciar-servidor.bat`).
#[tauri::command]
pub fn iniciar_servidor(
    app: AppHandle,
    gerenciador: State<'_, Arc<Gerenciador>>,
) -> Result<(), String> {
    nivel::exigir("iniciar_servidor")?;
    iniciar_registrando(&app, &gerenciador)
}

/// Iniciar pela bandeja: o mesmo caminho do comando, com o mesmo registro no histórico.
pub fn iniciar_e_registrar(app: &AppHandle) -> Result<(), String> {
    nivel::exigir("iniciar_servidor")?;
    let gerenciador = app.state::<Arc<Gerenciador>>();
    iniciar_registrando(app, &gerenciador)
}

fn iniciar_registrando(app: &AppHandle, gerenciador: &Arc<Gerenciador>) -> Result<(), String> {
    let resultado =
        arquivo(app).and_then(|a| iniciar_com(gerenciador, &obter_em(&a), ram_total_mb()));
    registrar("iniciar_servidor", &resultado, "");
    resultado
}

/// Envia `stop` e espera até 60 s. `false`: não parou a tempo (a tela oferece o Forçar).
#[tauri::command]
pub async fn parar_servidor(gerenciador: State<'_, Arc<Gerenciador>>) -> Result<bool, String> {
    nivel::exigir("parar_servidor")?;
    let gerenciador = Arc::clone(&gerenciador);
    let resultado = tauri::async_runtime::spawn_blocking(move || gerenciador.parar(ESPERA_PARAR))
        .await
        .map_err(|_| String::from("Não foi possível parar o servidor."))
        .and_then(|r| r);
    let detalhe = match resultado {
        Ok(false) => "não parou em 60 s",
        _ => "",
    };
    registrar("parar_servidor", &resultado, detalhe);
    resultado
}

/// Mata o processo do servidor; exige `confirmado`.
#[tauri::command]
pub fn forcar_parada(
    gerenciador: State<'_, Arc<Gerenciador>>,
    confirmado: bool,
) -> Result<(), String> {
    nivel::exigir("forcar_parada")?;
    let resultado = gerenciador.forcar(confirmado);
    registrar("forcar_parada", &resultado, "");
    resultado
}

/// Estado atual e tempo ligado.
#[tauri::command]
pub fn estado_servidor(gerenciador: State<'_, Arc<Gerenciador>>) -> Result<StatusServidor, String> {
    nivel::exigir("estado_servidor")?;
    Ok(status(&gerenciador))
}

/// Usado pelo `setup` do app para registrar o gerenciador.
pub fn criar_gerenciador(app: &AppHandle, log: Arc<LogVivo>) -> Arc<Gerenciador> {
    Gerenciador::novo(Box::new(Emissor {
        app: app.clone(),
        log,
    }))
}

#[cfg(test)]
mod testes {
    use super::*;
    use std::fs;

    struct Mudo;
    impl Ouvinte for Mudo {
        fn estado(&self, _: Estado) {}
    }

    fn ambiente(nome: &str) -> (PathBuf, Config) {
        let base =
            std::env::temp_dir().join(format!("painel-cmd-servidor-{nome}-{}", std::process::id()));
        let _ = fs::remove_dir_all(&base);
        let servidor = base.join("Server Mine");
        fs::create_dir_all(servidor.join("world")).unwrap();
        fs::write(servidor.join("fabric-server-launch.jar"), "").unwrap();
        fs::create_dir_all(base.join("jdk-21/bin")).unwrap();
        fs::write(base.join("jdk-21/bin/java"), "").unwrap();
        let config = Config {
            pasta_servidor: servidor.to_string_lossy().into_owned(),
            java: base.join("jdk-21/bin/java").to_string_lossy().into_owned(),
            xms_mb: 2048,
            xmx_mb: 4096,
            ..Config::default()
        };
        (base, config)
    }

    #[test]
    fn prepara_o_inicio_so_com_a_configuracao_validada() {
        let (base, config) = ambiente("preparar");
        fs::write(
            PathBuf::from(&config.pasta_servidor).join("server.properties"),
            "server-port=0\nlevel-name=world\n",
        )
        .unwrap();
        let inicio = preparar_inicio(&config, 16384).unwrap();
        assert_eq!(inicio.java, PathBuf::from(&config.java));
        assert_eq!(inicio.pasta, PathBuf::from(&config.pasta_servidor));
        assert_eq!(
            inicio.args,
            [
                "-Xms2048M",
                "-Xmx4096M",
                "-jar",
                "fabric-server-launch.jar",
                "nogui"
            ]
            .map(OsString::from)
        );
        assert!(!inicio.ja_rodando);
        fs::remove_dir_all(base).unwrap();
    }

    #[test]
    fn recusa_configuracao_invalida_ou_sem_jar() {
        let (base, config) = ambiente("invalida");
        let ruim = Config {
            java: "cmd.exe".into(),
            ..config.clone()
        };
        assert!(preparar_inicio(&ruim, 16384).is_err());
        let memoria = Config {
            xmx_mb: 15000,
            ..config.clone()
        };
        assert!(preparar_inicio(&memoria, 16384).is_err());
        fs::remove_file(PathBuf::from(&config.pasta_servidor).join("fabric-server-launch.jar"))
            .unwrap();
        assert!(
            preparar_inicio(&config, 16384)
                .unwrap_err()
                .contains(".jar")
        );
        fs::remove_dir_all(base).unwrap();
    }

    #[test]
    fn iniciar_com_configuracao_invalida_nao_muda_o_estado() {
        let gerenciador = Gerenciador::novo(Box::new(Mudo));
        let erro = iniciar_com(&gerenciador, &Config::default(), 16384);
        assert!(erro.is_err());
        assert_eq!(
            status(&gerenciador),
            StatusServidor {
                estado: Estado::Desligado,
                segundos_ligado: None
            }
        );
    }

    #[test]
    fn status_serializa_para_o_front() {
        let json = serde_json::to_value(StatusServidor {
            estado: Estado::Online,
            segundos_ligado: Some(90),
        })
        .unwrap();
        assert_eq!(json["estado"], "online");
        assert_eq!(json["segundosLigado"], 90);
    }
}
