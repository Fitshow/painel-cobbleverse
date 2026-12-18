//! Coleta das métricas a cada 5 s e os comandos `metricas_atuais` e `serie_metricas`.

use std::sync::{Arc, Mutex};
use std::thread;
use std::time::{Duration, SystemTime, UNIX_EPOCH};

use sysinfo::{Pid, ProcessRefreshKind, ProcessesToUpdate, System};
use tauri::State;

use crate::seguranca::nivel;
use crate::servidor::comando::Comando;
use crate::servidor::metricas::{
    Historico, INTERVALO_S, Periodo, Ponto, Serie, ler_spark_tps, marcador_da_linha,
};
use crate::servidor::processo::{Estado, Gerenciador};

/// Quanto esperar a resposta do `spark tps` e o silêncio que encerra a resposta.
const ESPERA_SPARK: Duration = Duration::from_secs(2);
const SILENCIO_SPARK: Duration = Duration::from_millis(150);

/// Histórico das métricas, compartilhado entre a coleta e os comandos.
#[derive(Default)]
pub struct Metricas(pub Mutex<Historico>);

fn agora() -> u64 {
    SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .map_or(0, |d| d.as_secs())
}

impl Metricas {
    fn historico(&self) -> std::sync::MutexGuard<'_, Historico> {
        self.0.lock().unwrap_or_else(|e| e.into_inner())
    }

    /// Guarda o marcador que a linha do log indicar (reinício, backup, entrada).
    pub fn ver_linha(&self, linha: &str) {
        if let Some(marcador) = marcador_da_linha(linha, agora()) {
            self.historico().marcar(marcador);
        }
    }
}

/// Memória (bytes) e CPU (%) do processo, lidas pelo `sysinfo`.
pub fn ler_processo(sistema: &mut System, pid: u32) -> (Option<u64>, Option<f64>) {
    let pid = Pid::from_u32(pid);
    sistema.refresh_processes_specifics(
        ProcessesToUpdate::Some(&[pid]),
        true,
        ProcessRefreshKind::nothing().with_memory().with_cpu(),
    );
    match sistema.process(pid) {
        Some(p) => (Some(p.memory()), Some(f64::from(p.cpu_usage()))),
        None => (None, None),
    }
}

/// Uma coleta: só com o servidor Online e iniciado pelo painel. O `spark tps` vai em modo
/// silencioso, então a coleta não aparece no console.
pub fn coletar(gerenciador: &Gerenciador, sistema: &mut System) -> Option<Ponto> {
    if gerenciador.estado() != Estado::Online {
        return None;
    }
    let pid = gerenciador.pid()?;
    let (tps, mspt) = Comando::livre("spark tps")
        .and_then(|c| {
            gerenciador.enviar(
                &c,
                ESPERA_SPARK,
                SILENCIO_SPARK,
                Some(crate::servidor::metricas::eh_linha_do_spark),
            )
        })
        .map(|linhas| ler_spark_tps(&linhas))
        .unwrap_or((None, None));
    let (memoria_bytes, cpu) = ler_processo(sistema, pid);
    Some(Ponto {
        instante: agora(),
        tps,
        mspt,
        memoria_bytes,
        cpu,
    })
}

/// Thread da coleta, a cada 5 s.
pub fn iniciar_coleta(metricas: Arc<Metricas>, gerenciador: Arc<Gerenciador>) {
    thread::spawn(move || {
        let mut sistema = System::new();
        loop {
            if let Some(ponto) = coletar(&gerenciador, &mut sistema) {
                metricas.historico().adicionar(ponto);
            }
            thread::sleep(Duration::from_secs(INTERVALO_S));
        }
    });
}

/// Última coleta (ou nada, se o servidor não estiver Online pelo painel).
#[tauri::command]
pub fn metricas_atuais(metricas: State<'_, Arc<Metricas>>) -> Result<Option<Ponto>, String> {
    nivel::exigir("metricas_atuais")?;
    Ok(metricas.historico().atual())
}

/// Série do período (`1h`, `6h` ou `24h`) com os marcadores.
#[tauri::command]
pub fn serie_metricas(
    metricas: State<'_, Arc<Metricas>>,
    periodo: String,
) -> Result<Serie, String> {
    nivel::exigir("serie_metricas")?;
    let periodo = Periodo::de_texto(&periodo)?;
    Ok(metricas.historico().serie(periodo, agora()))
}

#[cfg(test)]
mod testes {
    use super::*;
    use crate::servidor::metricas::TipoMarcador;
    use crate::servidor::processo::Ouvinte;

    struct Mudo;
    impl Ouvinte for Mudo {
        fn estado(&self, _: Estado) {}
    }

    #[test]
    fn sem_servidor_online_nao_coleta() {
        let g = Gerenciador::novo(Box::new(Mudo));
        assert_eq!(coletar(&g, &mut System::new()), None);
    }

    #[test]
    fn le_memoria_e_cpu_do_proprio_processo() {
        let mut sistema = System::new();
        let (memoria, cpu) = ler_processo(&mut sistema, std::process::id());
        assert!(memoria.is_some_and(|m| m > 0));
        assert!(cpu.is_some_and(|c| c >= 0.0));
        assert_eq!(ler_processo(&mut sistema, u32::MAX), (None, None));
    }

    #[test]
    fn marca_eventos_vindos_do_log() {
        let m = Metricas::default();
        m.ver_linha("[20:15:01] [Server thread/INFO]: Fulano1 joined the game");
        m.ver_linha("[20:15:02] [Server thread/INFO]: <Fulano1> oi");
        let serie = m.historico().serie(Periodo::UmaHora, agora());
        assert_eq!(serie.marcadores.len(), 1);
        assert_eq!(serie.marcadores[0].tipo, TipoMarcador::Entrada);
    }

    #[cfg(unix)]
    #[test]
    fn coleta_com_servidor_falso_sem_poluir_o_console() {
        use std::fs;
        use std::os::unix::fs::PermissionsExt;
        use std::path::Path;
        use std::process::{Command, Stdio};

        struct Gravador(Mutex<Vec<String>>);
        impl Ouvinte for Arc<Gravador> {
            fn estado(&self, _: Estado) {}
            fn linha(&self, l: &str) {
                self.0.lock().unwrap().push(l.to_string());
            }
        }

        let pasta = std::env::temp_dir().join(format!("painel-coleta-{}", std::process::id()));
        let _ = fs::remove_dir_all(&pasta);
        fs::create_dir_all(&pasta).unwrap();
        let script = pasta.join("java-falso");
        fs::write(
            &script,
            "#!/bin/sh\necho '[20:10:00] [Server thread/INFO]: Done (1s)! For help, type \"help\"'\nwhile read l; do\n  [ \"$l\" = stop ] && exit 0\n  echo '[20:12:00] [Server thread/INFO]: TPS from last 5s, 10s, 1m, 5m, 15m:'\n  echo '[20:12:00] [Server thread/INFO]:  19.5, 19.8, 19.9, 20.0, 20.0'\n  echo '[20:12:00] [Server thread/INFO]: Tick durations (min/med/95%ile/max ms) from last 10s, 1m:'\n  echo '[20:12:00] [Server thread/INFO]:  12.4/44.0/48.2/120.7;  10.1/30.2/52.3/350.1'\ndone\n",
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
        let gravador = Arc::new(Gravador(Mutex::new(Vec::new())));
        let g = Gerenciador::novo(Box::new(Arc::clone(&gravador)));
        g.iniciar(&script, &[], &pasta, false).unwrap();
        assert!(g.aguardar_fora_de(Estado::Iniciando, Duration::from_secs(5)));
        let ponto = coletar(&g, &mut System::new()).unwrap();
        assert_eq!((ponto.tps, ponto.mspt), (Some(19.5), Some(44.0)));
        assert!(ponto.memoria_bytes.is_some());
        let console = gravador.0.lock().unwrap().join("\n");
        assert!(
            !console.contains("TPS from last"),
            "a coleta apareceu no console"
        );
        assert_eq!(g.parar(Duration::from_secs(5)), Ok(true));
        fs::remove_dir_all(Path::new(&pasta)).unwrap();
    }
}
