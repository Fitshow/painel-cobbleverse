//! Log ao vivo para o front: linhas do processo (quando o painel iniciou o servidor) ou do
//! `logs/latest.log` (quando ele já rodava), guardadas e enviadas em lotes (`log://linhas`).

use std::path::PathBuf;
use std::sync::mpsc::{self, Sender};
use std::sync::{Arc, Mutex};
use std::thread;
use std::time::Duration;

use tauri::{AppHandle, Emitter, State};

use crate::comandos::config::{arquivo, obter_em};
use crate::seguranca::nivel;
use crate::servidor::log::{LinhaLog, classificar};
use crate::servidor::log_vivo::{Acompanhador, Buffer, LINHAS_GUARDADAS, agrupar};
use crate::servidor::processo::Gerenciador;

/// De quanto em quanto tempo o `latest.log` é lido.
const INTERVALO_LEITURA: Duration = Duration::from_millis(250);
/// A cada quantas leituras a pasta do servidor é relida da configuração.
const LEITURAS_POR_CONFIG: u32 = 20;

/// Quem mais recebe cada linha crua.
type OuvinteLinha = Box<dyn Fn(&str) + Send>;

/// Linhas guardadas e canal para o agrupador de lotes.
pub struct LogVivo {
    buffer: Mutex<Buffer>,
    saida: Mutex<Sender<LinhaLog>>,
    /// Quem mais quer ver cada linha crua (marcadores das métricas, relatório do Spark).
    ouvintes: Mutex<Vec<OuvinteLinha>>,
}

impl LogVivo {
    /// Cria o log ao vivo; `enviar` recebe cada lote (no app, emite `log://linhas`).
    pub fn novo(enviar: impl FnMut(Vec<LinhaLog>) + Send + 'static) -> Arc<Self> {
        let (saida, entrada) = mpsc::channel();
        thread::spawn(move || agrupar(entrada, enviar));
        Arc::new(Self {
            buffer: Mutex::new(Buffer::default()),
            saida: Mutex::new(saida),
            ouvintes: Mutex::new(Vec::new()),
        })
    }

    /// Registra mais alguém que recebe cada linha crua (no `setup`).
    pub fn ao_receber(&self, ouvinte: impl Fn(&str) + Send + 'static) {
        self.ouvintes
            .lock()
            .unwrap_or_else(|e| e.into_inner())
            .push(Box::new(ouvinte));
    }

    /// Limpa, classifica, guarda e manda para o próximo lote.
    pub fn receber(&self, linha: &str) {
        for ouvinte in self
            .ouvintes
            .lock()
            .unwrap_or_else(|e| e.into_inner())
            .iter()
        {
            ouvinte(linha);
        }
        let linha = classificar(linha);
        self.buffer
            .lock()
            .unwrap_or_else(|e| e.into_inner())
            .adicionar(std::slice::from_ref(&linha));
        let _ = self
            .saida
            .lock()
            .unwrap_or_else(|e| e.into_inner())
            .send(linha);
    }

    pub fn recentes(&self, limite: usize) -> Vec<LinhaLog> {
        self.buffer
            .lock()
            .unwrap_or_else(|e| e.into_inner())
            .recentes(limite)
    }
}

/// Cria o log ao vivo do app, que emite `log://linhas`.
pub fn criar(app: &AppHandle) -> Arc<LogVivo> {
    let app = app.clone();
    LogVivo::novo(move |lote| {
        let _ = app.emit("log://linhas", lote);
    })
}

/// Um passo do acompanhamento do `latest.log`: relê a pasta de vez em quando, lê as linhas
/// novas e só as devolve se o servidor não foi iniciado pelo painel (aí elas já vêm da saída
/// do processo, e ler o arquivo só serve para não acumular atraso).
#[derive(Default)]
pub struct Seguidor {
    pasta: Option<PathBuf>,
    acompanhador: Option<Acompanhador>,
    leituras: u32,
}

impl Seguidor {
    pub fn passo(
        &mut self,
        pasta_atual: impl FnOnce() -> Option<PathBuf>,
        tem_processo: bool,
    ) -> Vec<String> {
        if self.leituras.is_multiple_of(LEITURAS_POR_CONFIG) {
            let atual = pasta_atual();
            if atual != self.pasta {
                self.acompanhador = atual
                    .as_ref()
                    .map(|p| Acompanhador::do_fim(p.join("logs").join("latest.log")));
                self.pasta = atual;
            }
        }
        self.leituras = self.leituras.wrapping_add(1);
        let novas = self
            .acompanhador
            .as_mut()
            .map(Acompanhador::ler_novas)
            .unwrap_or_default();
        if tem_processo { Vec::new() } else { novas }
    }
}

/// Acompanha o `logs/latest.log` da pasta configurada, numa thread à parte.
pub fn acompanhar_latest_log(app: AppHandle, log: Arc<LogVivo>, gerenciador: Arc<Gerenciador>) {
    thread::spawn(move || {
        let mut seguidor = Seguidor::default();
        loop {
            let pasta = || {
                arquivo(&app)
                    .ok()
                    .map(|a| obter_em(&a).pasta_servidor)
                    .filter(|p| !p.is_empty())
                    .map(PathBuf::from)
            };
            for linha in seguidor.passo(pasta, gerenciador.tem_processo()) {
                log.receber(&linha);
            }
            thread::sleep(INTERVALO_LEITURA);
        }
    });
}

/// As últimas linhas do console (até 5 mil), para quem abre a tela depois.
#[tauri::command]
pub fn linhas_recentes(log: State<'_, Arc<LogVivo>>, limite: u32) -> Result<Vec<LinhaLog>, String> {
    nivel::exigir("linhas_recentes")?;
    Ok(log.recentes(limite_valido(limite)))
}

fn limite_valido(limite: u32) -> usize {
    (limite as usize).clamp(1, LINHAS_GUARDADAS)
}

#[cfg(test)]
mod testes {
    use super::*;
    use crate::servidor::log::TipoLinha;
    use std::time::Instant;

    #[test]
    fn recebe_classifica_guarda_e_envia_em_lote() {
        let (tx, rx) = mpsc::channel();
        let log = LogVivo::novo(move |lote| {
            let _ = tx.send(lote);
        });
        let inicio = Instant::now();
        log.receber("[20:15:01] [Server thread/INFO]: §aFitshow joined the game");
        log.receber("[20:15:02] [Server thread/INFO]: <Fitshow> <b>oi</b>");
        let mut recebidas = Vec::new();
        while recebidas.len() < 2 {
            recebidas.extend(rx.recv_timeout(Duration::from_secs(1)).unwrap());
        }
        assert!(inicio.elapsed() < Duration::from_secs(1));
        assert_eq!(recebidas[0].tipo, TipoLinha::Entrada);
        assert_eq!(recebidas[0].texto, "Fitshow joined the game");
        assert_eq!(recebidas[1].texto, "<Fitshow> <b>oi</b>");
        assert_eq!(log.recentes(10), recebidas);
        assert_eq!(log.recentes(1).len(), 1);
    }

    #[test]
    fn seguidor_le_o_latest_log_so_sem_processo_do_painel() {
        use std::fs;
        use std::io::Write;
        let pasta = std::env::temp_dir().join(format!("painel-seguidor-{}", std::process::id()));
        let _ = fs::remove_dir_all(&pasta);
        fs::create_dir_all(pasta.join("logs")).unwrap();
        let log = pasta.join("logs/latest.log");
        fs::write(&log, "antiga\n").unwrap();
        let escrever = |texto: &str| {
            let mut a = fs::OpenOptions::new().append(true).open(&log).unwrap();
            a.write_all(texto.as_bytes()).unwrap();
        };

        let mut seguidor = Seguidor::default();
        assert!(
            seguidor.passo(|| None, false).is_empty(),
            "sem pasta configurada"
        );
        for _ in 1..LEITURAS_POR_CONFIG {
            seguidor.passo(
                || unreachable!("só relê a configuração de tempos em tempos"),
                false,
            );
        }
        assert!(
            seguidor.passo(|| Some(pasta.clone()), false).is_empty(),
            "começa do fim"
        );
        escrever("nova\n");
        assert_eq!(seguidor.passo(|| None, false), ["nova"]);
        escrever("do processo\n");
        assert!(
            seguidor.passo(|| None, true).is_empty(),
            "com processo do painel, não repete"
        );
        escrever("depois\n");
        assert_eq!(seguidor.passo(|| None, false), ["depois"]);
        fs::remove_dir_all(pasta).unwrap();
    }

    #[test]
    fn ouvintes_extras_recebem_a_linha_crua() {
        let log = LogVivo::novo(|_| {});
        let (tx, rx) = mpsc::channel();
        for nome in ["métricas", "spark"] {
            let tx = tx.clone();
            log.ao_receber(move |l| {
                let _ = tx.send(format!("{nome}: {l}"));
            });
        }
        log.receber("§aFitshow joined the game");
        assert_eq!(rx.recv().unwrap(), "métricas: §aFitshow joined the game");
        assert_eq!(rx.recv().unwrap(), "spark: §aFitshow joined the game");
    }

    #[test]
    fn limite_fica_entre_1_e_5_mil() {
        assert_eq!(limite_valido(0), 1);
        assert_eq!(limite_valido(200), 200);
        assert_eq!(limite_valido(u32::MAX), LINHAS_GUARDADAS);
    }
}
