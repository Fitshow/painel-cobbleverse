//! Comandos `gerar_relatorio_spark` (O) e `estado_relatorio_spark` (V).

use std::sync::{Arc, Mutex, MutexGuard};
use std::time::{Duration, SystemTime, UNIX_EPOCH};

use tauri::State;

use crate::comandos::historico::registrar;
use crate::seguranca::nivel;
use crate::servidor::comando::Comando;
use crate::servidor::processo::{Estado, Gerenciador};
use crate::servidor::spark::{EstadoRelatorio, Relatorio, comando_iniciar, link_valido};

/// Quanto esperar a primeira resposta do Spark (ex.: "já há um perfil em andamento").
const ESPERA_INICIO: Duration = Duration::from_secs(2);
const SILENCIO_INICIO: Duration = Duration::from_millis(300);

/// Relatório em curso, compartilhado entre o comando e o ouvinte do log.
#[derive(Default)]
pub struct RelatorioSpark(Mutex<Relatorio>);

fn agora() -> u64 {
    SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .map_or(0, |d| d.as_secs())
}

impl RelatorioSpark {
    fn travar(&self) -> MutexGuard<'_, Relatorio> {
        self.0.lock().unwrap_or_else(|e| e.into_inner())
    }

    /// Recebe cada linha do log (ligado no `setup`).
    pub fn ver_linha(&self, linha: &str) {
        self.travar().ver_linha(linha, agora());
    }

    pub fn estado(&self) -> EstadoRelatorio {
        self.travar().estado(agora())
    }
}

/// Inicia o perfil: só com o servidor Online pelo painel e sem outro relatório em andamento.
pub fn iniciar(
    relatorio: &RelatorioSpark,
    gerenciador: &Gerenciador,
) -> Result<EstadoRelatorio, String> {
    if gerenciador.estado() != Estado::Online || !gerenciador.tem_processo() {
        return Err("Ligue o servidor pelo painel para gerar o relatório.".into());
    }
    relatorio.travar().iniciar(agora())?;
    let enviado = Comando::livre(&comando_iniciar())
        .and_then(|c| gerenciador.enviar(&c, ESPERA_INICIO, SILENCIO_INICIO, false));
    if let Err(erro) = enviado {
        relatorio.travar().falhar(erro.clone());
        return Err(erro);
    }
    Ok(relatorio.estado())
}

/// Gera um relatório de 30 s; o link chega depois pelo log (veja `estado_relatorio_spark`).
#[tauri::command]
pub async fn gerar_relatorio_spark(
    relatorio: State<'_, Arc<RelatorioSpark>>,
    gerenciador: State<'_, Arc<Gerenciador>>,
) -> Result<EstadoRelatorio, String> {
    nivel::exigir("gerar_relatorio_spark")?;
    let relatorio = Arc::clone(&relatorio);
    let gerenciador = Arc::clone(&gerenciador);
    let resultado = tauri::async_runtime::spawn_blocking(move || iniciar(&relatorio, &gerenciador))
        .await
        .unwrap_or_else(|_| Err("Não foi possível iniciar o relatório.".into()));
    registrar("gerar_relatorio_spark", &resultado, "");
    resultado
}

/// Situação do relatório: ocioso, em andamento, pronto (com o link) ou erro.
#[tauri::command]
pub fn estado_relatorio_spark(
    relatorio: State<'_, Arc<RelatorioSpark>>,
) -> Result<EstadoRelatorio, String> {
    nivel::exigir("estado_relatorio_spark")?;
    Ok(relatorio.estado())
}

/// Link do relatório pronto, conferido de novo. Nunca vem do front.
pub fn link_para_abrir(estado: &EstadoRelatorio) -> Result<String, String> {
    match estado {
        EstadoRelatorio::Pronto { link, .. } => {
            link_valido(link).ok_or_else(|| "O link do relatório não é do spark.lucko.me.".into())
        }
        _ => Err("Nenhum relatório pronto para abrir.".into()),
    }
}

/// Programa que abre um endereço no navegador padrão (sem passar por um shell).
fn programa_navegador() -> &'static str {
    if cfg!(windows) {
        "explorer.exe"
    } else if cfg!(target_os = "macos") {
        "open"
    } else {
        "xdg-open"
    }
}

/// Abre o relatório pronto no navegador padrão.
#[tauri::command]
pub fn abrir_relatorio_spark(relatorio: State<'_, Arc<RelatorioSpark>>) -> Result<(), String> {
    nivel::exigir("abrir_relatorio_spark")?;
    let link = link_para_abrir(&relatorio.estado())?;
    std::process::Command::new(programa_navegador())
        .arg(&link)
        .spawn()
        .map(|_| ())
        .map_err(|_| "Não foi possível abrir o navegador.".into())
}

#[cfg(test)]
mod testes {
    use super::*;
    use crate::servidor::processo::Ouvinte;

    struct Mudo;
    impl Ouvinte for Mudo {
        fn estado(&self, _: Estado) {}
    }

    #[test]
    fn sem_servidor_online_nao_inicia() {
        let r = RelatorioSpark::default();
        let g = Gerenciador::novo(Box::new(Mudo));
        assert!(iniciar(&r, &g).unwrap_err().contains("Ligue o servidor"));
        assert_eq!(r.estado(), EstadoRelatorio::Ocioso);
    }

    #[test]
    fn link_do_log_deixa_pronto() {
        let r = RelatorioSpark::default();
        r.travar().iniciar(agora()).unwrap();
        r.ver_linha("[20:15:01] [Server thread/INFO]: <Fitshow> https://spark.lucko.me/Xyz");
        assert!(matches!(r.estado(), EstadoRelatorio::EmAndamento { .. }));
        r.ver_linha("[20:15:31] [spark-worker/INFO]: [⚡] https://spark.lucko.me/Xyz");
        assert!(matches!(
            r.estado(),
            EstadoRelatorio::Pronto { link, .. } if link == "https://spark.lucko.me/Xyz"
        ));
    }

    #[test]
    fn so_abre_o_link_do_relatorio_pronto() {
        assert!(link_para_abrir(&EstadoRelatorio::Ocioso).is_err());
        assert!(
            link_para_abrir(&EstadoRelatorio::EmAndamento {
                desde: 1,
                segundos: 30
            })
            .is_err()
        );
        let pronto = |link: &str| EstadoRelatorio::Pronto {
            link: link.into(),
            em: 1,
        };
        assert_eq!(
            link_para_abrir(&pronto("https://spark.lucko.me/AbC1")).as_deref(),
            Ok("https://spark.lucko.me/AbC1")
        );
        for link in [
            "https://evil.com/x",
            "https://spark.lucko.me/a b",
            "file:///etc/passwd",
        ] {
            assert!(link_para_abrir(&pronto(link)).is_err(), "{link}");
        }
        assert!(!programa_navegador().is_empty());
    }

    #[cfg(unix)]
    #[test]
    fn inicia_com_servidor_falso_e_recebe_o_link() {
        use std::fs;
        use std::os::unix::fs::PermissionsExt;
        use std::process::{Command, Stdio};
        use std::thread;

        // No app o log ao vivo repassa cada linha ao relatório; aqui o ouvinte faz esse papel.
        struct Repassa(Arc<RelatorioSpark>);
        impl Ouvinte for Repassa {
            fn estado(&self, _: Estado) {}
            fn linha(&self, l: &str) {
                self.0.ver_linha(l);
            }
        }

        let pasta = std::env::temp_dir().join(format!("painel-spark-{}", std::process::id()));
        let _ = fs::remove_dir_all(&pasta);
        fs::create_dir_all(&pasta).unwrap();
        let script = pasta.join("java-falso");
        fs::write(
            &script,
            "#!/bin/sh\necho '[20:10:00] [Server thread/INFO]: Done (1s)! For help, type \"help\"'\nwhile read l; do\n  [ \"$l\" = stop ] && exit 0\n  echo '[20:12:00] [Server thread/INFO]: [⚡] Profiler is now running!'\n  echo '[20:12:00] [Server thread/INFO]: <Fitshow> https://spark.lucko.me/Falso'\n  echo '[20:12:30] [spark-worker/INFO]: [⚡] https://spark.lucko.me/Teste123'\ndone\n",
        )
        .unwrap();
        fs::set_permissions(&script, fs::Permissions::from_mode(0o755)).unwrap();
        for _ in 0..100 {
            let ok = Command::new(&script)
                .stdin(Stdio::null())
                .stdout(Stdio::null())
                .status()
                .is_ok();
            if ok {
                break;
            }
            thread::sleep(Duration::from_millis(20));
        }
        let r = Arc::new(RelatorioSpark::default());
        let g = Gerenciador::novo(Box::new(Repassa(Arc::clone(&r))));
        g.iniciar(&script, &[], &pasta, false).unwrap();
        assert!(g.aguardar_fora_de(Estado::Iniciando, Duration::from_secs(5)));

        iniciar(&r, &g).unwrap();
        let limite = std::time::Instant::now() + Duration::from_secs(5);
        while matches!(r.estado(), EstadoRelatorio::EmAndamento { .. })
            && std::time::Instant::now() < limite
        {
            thread::sleep(Duration::from_millis(20));
        }
        assert!(matches!(
            r.estado(),
            EstadoRelatorio::Pronto { link, .. } if link == "https://spark.lucko.me/Teste123"
        ));
        assert_eq!(g.parar(Duration::from_secs(5)), Ok(true));
        fs::remove_dir_all(&pasta).unwrap();
    }
}
