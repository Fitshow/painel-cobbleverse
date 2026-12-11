//! Log ao vivo: acompanhar o `logs/latest.log` (quando o servidor não foi iniciado pelo
//! painel), guardar as últimas 5 mil linhas e enviar ao front em lotes.

use std::collections::VecDeque;
use std::fs::{File, Metadata};
use std::io::{Read, Seek, SeekFrom};
use std::path::PathBuf;
use std::sync::mpsc::{Receiver, RecvTimeoutError};
use std::time::{Duration, Instant};

use super::log::{LinhaLog, TAMANHO_MAXIMO_LINHA};

/// Quantas linhas ficam guardadas para quem abre o console depois.
pub const LINHAS_GUARDADAS: usize = 5000;
/// De quanto em quanto tempo o lote vai para o front (bem abaixo de 1 s).
pub const INTERVALO_LOTE: Duration = Duration::from_millis(200);
/// Tamanho máximo de um lote.
pub const LOTE_MAXIMO: usize = 500;
/// Máximo de bytes lidos de uma vez do `latest.log`.
const LEITURA_MAXIMA: u64 = 4 * 1024 * 1024;

/// As últimas [`LINHAS_GUARDADAS`] linhas.
#[derive(Default)]
pub struct Buffer {
    linhas: VecDeque<LinhaLog>,
}

impl Buffer {
    pub fn adicionar(&mut self, linhas: &[LinhaLog]) {
        for linha in linhas {
            if self.linhas.len() == LINHAS_GUARDADAS {
                self.linhas.pop_front();
            }
            self.linhas.push_back(linha.clone());
        }
    }

    /// As `limite` linhas mais recentes, da mais antiga para a mais nova.
    pub fn recentes(&self, limite: usize) -> Vec<LinhaLog> {
        let inicio = self.linhas.len().saturating_sub(limite);
        self.linhas.range(inicio..).cloned().collect()
    }
}

/// Identidade do arquivo, para perceber quando o `latest.log` é recriado.
#[cfg(unix)]
fn identidade(meta: &Metadata) -> Option<u128> {
    use std::os::unix::fs::MetadataExt;
    Some(u128::from(meta.ino()))
}

#[cfg(not(unix))]
fn identidade(meta: &Metadata) -> Option<u128> {
    meta.created()
        .ok()
        .and_then(|t| t.duration_since(std::time::UNIX_EPOCH).ok())
        .map(|d| d.as_nanos())
}

/// Lê as linhas novas de um arquivo de log a cada chamada, como um `tail -f`.
///
/// Se o arquivo for recriado (outra identidade) ou ficar menor, volta ao começo, para não
/// perder linhas. Bytes inválidos em UTF-8 viram `�` em vez de derrubar a leitura.
pub struct Acompanhador {
    caminho: PathBuf,
    posicao: u64,
    id: Option<u128>,
    resto: Vec<u8>,
}

impl Acompanhador {
    /// Começa do fim do arquivo atual (só interessa o que for escrito daqui para frente).
    pub fn do_fim(caminho: PathBuf) -> Self {
        let meta = std::fs::metadata(&caminho).ok();
        Self {
            posicao: meta.as_ref().map_or(0, Metadata::len),
            id: meta.as_ref().and_then(identidade),
            caminho,
            resto: Vec::new(),
        }
    }

    pub fn ler_novas(&mut self) -> Vec<String> {
        let Ok(mut arquivo) = File::open(&self.caminho) else {
            return Vec::new();
        };
        let Ok(meta) = arquivo.metadata() else {
            return Vec::new();
        };
        let id = identidade(&meta);
        if id != self.id || meta.len() < self.posicao {
            self.id = id;
            self.posicao = 0;
            self.resto.clear();
        }
        if arquivo.seek(SeekFrom::Start(self.posicao)).is_err() {
            return Vec::new();
        }
        let mut lido = Vec::new();
        let Ok(n) = arquivo.by_ref().take(LEITURA_MAXIMA).read_to_end(&mut lido) else {
            return Vec::new();
        };
        self.posicao += n as u64;
        self.resto.extend_from_slice(&lido);

        let mut linhas = Vec::new();
        while let Some(fim) = self.resto.iter().position(|&b| b == b'\n') {
            let bruta: Vec<u8> = self.resto.drain(..=fim).collect();
            linhas.push(decodificar(&bruta[..bruta.len() - 1]));
        }
        // Linha sem fim gigante: entrega cortada em vez de crescer sem limite.
        if self.resto.len() > TAMANHO_MAXIMO_LINHA * 4 {
            linhas.push(decodificar(&self.resto));
            self.resto.clear();
        }
        linhas
    }
}

fn decodificar(bytes: &[u8]) -> String {
    let bytes = bytes.strip_suffix(b"\r").unwrap_or(bytes);
    String::from_utf8_lossy(bytes).into_owned()
}

/// Junta as linhas que chegam pelo canal e chama `enviar` com um lote a cada
/// [`INTERVALO_LOTE`] (ou ao chegar em [`LOTE_MAXIMO`]). Termina quando o canal fecha.
pub fn agrupar(entrada: Receiver<LinhaLog>, mut enviar: impl FnMut(Vec<LinhaLog>)) {
    let mut lote = Vec::new();
    let mut prazo = Instant::now() + INTERVALO_LOTE;
    loop {
        let espera = prazo.saturating_duration_since(Instant::now());
        match entrada.recv_timeout(espera) {
            Ok(linha) => {
                lote.push(linha);
                if lote.len() < LOTE_MAXIMO {
                    continue;
                }
            }
            Err(RecvTimeoutError::Timeout) => {}
            Err(RecvTimeoutError::Disconnected) => {
                if !lote.is_empty() {
                    enviar(lote);
                }
                return;
            }
        }
        if !lote.is_empty() {
            enviar(std::mem::take(&mut lote));
        }
        prazo = Instant::now() + INTERVALO_LOTE;
    }
}

#[cfg(test)]
mod testes {
    use super::*;
    use crate::servidor::log::{TipoLinha, classificar};
    use std::fs;
    use std::io::Write;
    use std::sync::mpsc;
    use std::thread;

    fn linha(n: usize) -> LinhaLog {
        LinhaLog {
            hora: "20:00:00".into(),
            tipo: TipoLinha::Info,
            texto: format!("linha {n}"),
        }
    }

    fn temp(nome: &str) -> PathBuf {
        let pasta =
            std::env::temp_dir().join(format!("painel-log-vivo-{nome}-{}", std::process::id()));
        let _ = fs::remove_dir_all(&pasta);
        fs::create_dir_all(&pasta).unwrap();
        pasta
    }

    fn acrescentar(caminho: &PathBuf, texto: &[u8]) {
        let mut arquivo = fs::OpenOptions::new()
            .create(true)
            .append(true)
            .open(caminho)
            .unwrap();
        arquivo.write_all(texto).unwrap();
    }

    #[test]
    fn buffer_guarda_so_as_ultimas_5_mil() {
        let mut buffer = Buffer::default();
        let linhas: Vec<_> = (0..LINHAS_GUARDADAS + 10).map(linha).collect();
        buffer.adicionar(&linhas);
        let todas = buffer.recentes(usize::MAX);
        assert_eq!(todas.len(), LINHAS_GUARDADAS);
        assert_eq!(todas[0].texto, "linha 10");
        let tres: Vec<_> = buffer.recentes(3).into_iter().map(|l| l.texto).collect();
        assert_eq!(tres, ["linha 5007", "linha 5008", "linha 5009"]);
        assert!(buffer.recentes(0).is_empty());
    }

    #[test]
    fn acompanha_so_o_que_e_escrito_depois() {
        let pasta = temp("tail");
        let log = pasta.join("latest.log");
        acrescentar(&log, b"antiga 1\nantiga 2\n");
        let mut a = Acompanhador::do_fim(log.clone());
        assert!(a.ler_novas().is_empty());
        acrescentar(
            &log,
            b"[20:15:01] [Server thread/INFO]: Fitshow joined the game\r\nmeia ",
        );
        assert_eq!(
            a.ler_novas(),
            ["[20:15:01] [Server thread/INFO]: Fitshow joined the game"]
        );
        acrescentar(&log, b"linha\n");
        assert_eq!(a.ler_novas(), ["meia linha"]);
        assert!(a.ler_novas().is_empty());
        fs::remove_dir_all(pasta).unwrap();
    }

    #[test]
    fn recriacao_do_latest_log_nao_perde_linhas() {
        let pasta = temp("recriar");
        let log = pasta.join("latest.log");
        acrescentar(
            &log,
            b"sessao antiga com bastante texto para ficar grande\n",
        );
        let mut a = Acompanhador::do_fim(log.clone());
        // O servidor reinicia: o latest.log antigo vira .gz e um novo é criado.
        fs::rename(&log, pasta.join("2026-12-10-1.log")).unwrap();
        acrescentar(&log, b"nova 1\n");
        assert_eq!(a.ler_novas(), ["nova 1"]);
        // Arquivo truncado e reescrito maior que a posição antiga também volta ao começo.
        fs::write(&log, b"").unwrap();
        a.ler_novas();
        fs::write(&log, b"x1\nx2\n").unwrap();
        assert_eq!(a.ler_novas(), ["x1", "x2"]);
        fs::remove_dir_all(pasta).unwrap();
    }

    #[test]
    fn arquivo_que_nao_existe_nao_quebra() {
        let pasta = temp("sumiu");
        let log = pasta.join("logs/latest.log");
        let mut a = Acompanhador::do_fim(log.clone());
        assert!(a.ler_novas().is_empty());
        fs::create_dir_all(log.parent().unwrap()).unwrap();
        acrescentar(&log, b"primeira\n");
        assert_eq!(a.ler_novas(), ["primeira"]);
        fs::remove_dir_all(pasta).unwrap();
    }

    #[test]
    fn bytes_invalidos_e_linha_gigante_nao_derrubam_a_leitura() {
        let pasta = temp("bytes");
        let log = pasta.join("latest.log");
        fs::write(&log, b"").unwrap();
        let mut a = Acompanhador::do_fim(log.clone());
        acrescentar(&log, b"ok \xff\xfe fim\n");
        assert_eq!(a.ler_novas(), ["ok \u{fffd}\u{fffd} fim"]);
        acrescentar(&log, &vec![b'a'; 1024 * 1024]);
        let lidas = a.ler_novas();
        assert_eq!(lidas.len(), 1);
        assert_eq!(
            classificar(&lidas[0]).texto.chars().count(),
            TAMANHO_MAXIMO_LINHA + 1
        );
        acrescentar(&log, b"depois\n");
        assert_eq!(a.ler_novas(), ["depois"]);
        fs::remove_dir_all(pasta).unwrap();
    }

    #[test]
    fn agrupa_em_lotes_rapidos() {
        let (tx, rx) = mpsc::channel();
        let lotes = std::sync::Arc::new(std::sync::Mutex::new(Vec::<(Instant, usize)>::new()));
        let copia = std::sync::Arc::clone(&lotes);
        let agrupador = thread::spawn(move || {
            agrupar(rx, |lote| {
                copia.lock().unwrap().push((Instant::now(), lote.len()))
            });
        });
        let inicio = Instant::now();
        for n in 0..3 {
            tx.send(linha(n)).unwrap();
        }
        thread::sleep(INTERVALO_LOTE * 2);
        {
            let lotes = lotes.lock().unwrap();
            assert_eq!(lotes.iter().map(|l| l.1).sum::<usize>(), 3);
            assert!(
                lotes[0].0 - inicio < Duration::from_secs(1),
                "linha chega em menos de 1 s"
            );
        }
        for n in 0..LOTE_MAXIMO + 1 {
            tx.send(linha(n)).unwrap();
        }
        drop(tx);
        agrupador.join().unwrap();
        let lotes = lotes.lock().unwrap();
        assert_eq!(
            lotes.iter().map(|l| l.1).sum::<usize>(),
            3 + LOTE_MAXIMO + 1
        );
        assert!(lotes.iter().all(|l| l.1 <= LOTE_MAXIMO));
    }
}
