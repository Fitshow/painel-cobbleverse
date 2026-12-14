//! Métricas do servidor a cada 5 s (T4-01, T4-02, T4-05, RNF-02): TPS e MSPT pelo `spark tps`,
//! memória e CPU do processo Java, 24 h guardadas em memória com redução de pontos para 6 h
//! e 24 h, e marcadores de eventos (reinício, backup, entrada de jogador).

use std::collections::VecDeque;

use serde::Serialize;

use super::log::limpar;
use super::spark::sem_marca;

/// Intervalo entre coletas, em segundos.
pub const INTERVALO_S: u64 = 5;
/// Pontos guardados: 24 h a cada 5 s.
pub const PONTOS_24H: usize = (24 * 60 * 60 / INTERVALO_S) as usize;
/// Pontos devolvidos por série (1 h a cada 5 s, 6 h a cada 30 s, 24 h a cada 2 min).
pub const PONTOS_POR_SERIE: usize = 720;
/// Marcadores guardados.
const MARCADORES_MAXIMOS: usize = 2000;

/// Uma coleta. Campos que não puderam ser lidos ficam `None`.
#[derive(Debug, Clone, Copy, PartialEq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Ponto {
    /// Segundos desde 1970 (UTC).
    pub instante: u64,
    pub tps: Option<f64>,
    pub mspt: Option<f64>,
    pub memoria_bytes: Option<u64>,
    /// Uso de CPU do processo, em % de um núcleo somado (pode passar de 100).
    pub cpu: Option<f64>,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize)]
#[serde(rename_all = "lowercase")]
pub enum TipoMarcador {
    Reinicio,
    Backup,
    Entrada,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
pub struct Marcador {
    pub instante: u64,
    pub tipo: TipoMarcador,
    /// Ex.: nome do jogador que entrou.
    pub detalhe: Option<String>,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum Periodo {
    UmaHora,
    SeisHoras,
    VinteQuatroHoras,
}

impl Periodo {
    pub fn de_texto(texto: &str) -> Result<Self, String> {
        match texto {
            "1h" => Ok(Self::UmaHora),
            "6h" => Ok(Self::SeisHoras),
            "24h" => Ok(Self::VinteQuatroHoras),
            _ => Err("Período inválido: use 1h, 6h ou 24h.".into()),
        }
    }

    fn segundos(self) -> u64 {
        match self {
            Self::UmaHora => 3600,
            Self::SeisHoras => 6 * 3600,
            Self::VinteQuatroHoras => 24 * 3600,
        }
    }
}

#[derive(Debug, Clone, PartialEq, Serialize)]
pub struct Serie {
    pub pontos: Vec<Ponto>,
    pub marcadores: Vec<Marcador>,
}

/// As últimas 24 h de pontos e os marcadores.
#[derive(Default)]
pub struct Historico {
    pontos: VecDeque<Ponto>,
    marcadores: VecDeque<Marcador>,
}

impl Historico {
    pub fn adicionar(&mut self, ponto: Ponto) {
        if self.pontos.len() == PONTOS_24H {
            self.pontos.pop_front();
        }
        self.pontos.push_back(ponto);
    }

    pub fn marcar(&mut self, marcador: Marcador) {
        if self.marcadores.len() == MARCADORES_MAXIMOS {
            self.marcadores.pop_front();
        }
        self.marcadores.push_back(marcador);
    }

    pub fn atual(&self) -> Option<Ponto> {
        self.pontos.back().copied()
    }

    /// Pontos e marcadores do período até `agora`, reduzidos a no máximo 720 pontos (média de
    /// cada grupo; campos sem valor no grupo inteiro ficam `None`).
    pub fn serie(&self, periodo: Periodo, agora: u64) -> Serie {
        let desde = agora.saturating_sub(periodo.segundos());
        let dentro: Vec<Ponto> = self
            .pontos
            .iter()
            .filter(|p| p.instante > desde && p.instante <= agora)
            .copied()
            .collect();
        let grupo = dentro.len().div_ceil(PONTOS_POR_SERIE).max(1);
        let pontos = dentro.chunks(grupo).map(media).collect();
        let marcadores = self
            .marcadores
            .iter()
            .filter(|m| m.instante > desde && m.instante <= agora)
            .cloned()
            .collect();
        Serie { pontos, marcadores }
    }
}

fn media(grupo: &[Ponto]) -> Ponto {
    fn med(valores: impl Iterator<Item = Option<f64>>) -> Option<f64> {
        let (soma, n) = valores
            .flatten()
            .fold((0.0, 0u32), |(s, n), v| (s + v, n + 1));
        (n > 0).then(|| soma / f64::from(n))
    }
    Ponto {
        instante: grupo.last().map_or(0, |p| p.instante),
        tps: med(grupo.iter().map(|p| p.tps)),
        mspt: med(grupo.iter().map(|p| p.mspt)),
        memoria_bytes: med(grupo.iter().map(|p| p.memoria_bytes.map(|m| m as f64)))
            .map(|m| m.round() as u64),
        cpu: med(grupo.iter().map(|p| p.cpu)),
    }
}

/// Parte da mensagem depois do prefixo `[hora] [thread/NÍVEL]: `, já limpa.
fn mensagem(linha: &str) -> String {
    let limpa = limpar(linha);
    match limpa.split_once("]: ") {
        Some((_, resto)) if limpa.starts_with('[') => resto.trim().to_string(),
        _ => limpa.trim().to_string(),
    }
}

/// Mensagem da linha sem o `[⚡]` que o Spark põe na frente, e se ele estava lá.
fn mensagem_do_spark(linha: &str) -> (String, bool) {
    let m = mensagem(linha);
    match sem_marca(&m) {
        Some(resto) => (resto.to_string(), true),
        None => (m, false),
    }
}

/// Números de uma linha (`*20.0, 19.8` ou `0.4/0.9/1.6/12.7;  0.3/...`), sem o `*` do Spark.
fn numeros(texto: &str) -> Vec<f64> {
    texto
        .split(|c: char| c == ',' || c == ';' || c == '/' || c.is_whitespace())
        .map(|p| p.trim_start_matches('*').trim_end_matches('%'))
        .filter(|p| !p.is_empty())
        .filter_map(|p| p.parse::<f64>().ok())
        .filter(|n| n.is_finite())
        .collect()
}

/// Lê TPS (dos últimos 5 s) e MSPT (mediana dos últimos 10 s) da saída do `spark tps`.
/// Saída em formato inesperado dá `None` no que não foi achado, sem erro.
pub fn ler_spark_tps(linhas: &[String]) -> (Option<f64>, Option<f64>) {
    let msgs: Vec<String> = linhas.iter().map(|l| mensagem_do_spark(l).0).collect();
    // A linha de números vem logo depois do título, mas uma linha de chat pode cair no meio:
    // pega a primeira linha só de números entre as três seguintes.
    let depois_de = |titulo: &str| {
        let i = msgs.iter().position(|m| m.starts_with(titulo))?;
        msgs.iter()
            .skip(i + 1)
            .take(3)
            .find(|m| so_numeros(m))
            .map(|m| numeros(m))
    };
    let tps = depois_de("TPS from last")
        .and_then(|n| n.first().copied())
        .filter(|t| (0.0..=1000.0).contains(t));
    let mspt = depois_de("Tick durations")
        .and_then(|n| n.get(1).copied())
        .filter(|m| (0.0..=1_000_000.0).contains(m));
    (tps, mspt)
}

/// A linha é da saída do `spark tps`? (para a coleta não aparecer no console)
pub fn eh_linha_do_spark(linha: &str) -> bool {
    let (m, marcada) = mensagem_do_spark(linha);
    // O Spark separa os blocos com linhas só com a marca.
    if marcada && m.is_empty() {
        return true;
    }
    if m.starts_with("TPS from last")
        || m.starts_with("Tick durations")
        || m.starts_with("CPU usage from last")
    {
        return true;
    }
    so_numeros(&m)
}

/// Linha só de números da resposta do Spark (`*20.0, 20.0`, `7%, 5%  (system)`).
fn so_numeros(mensagem: &str) -> bool {
    let sem_rotulo = mensagem
        .trim_end_matches("(system)")
        .trim_end_matches("(process)")
        .trim();
    sem_rotulo.chars().any(|c| c.is_ascii_digit())
        && sem_rotulo
            .chars()
            .all(|c| c.is_ascii_digit() || " .,;/*%".contains(c))
}

/// Marcador que uma linha do log indica: servidor pronto (reinício), backup concluído ou
/// jogador entrando.
pub fn marcador_da_linha(linha: &str, instante: u64) -> Option<Marcador> {
    use super::log::{Evento, interpretar};
    let (tipo, detalhe) = match interpretar(linha) {
        Some(Evento::Pronto) => (TipoMarcador::Reinicio, None),
        Some(Evento::Entrou(nome)) => (TipoMarcador::Entrada, Some(nome)),
        _ => {
            let m = mensagem(linha).to_lowercase();
            let backup = m.contains("backup")
                && ["done", "complete", "finished", "concluído", "saved"]
                    .iter()
                    .any(|p| m.contains(p))
                && !m.starts_with('<');
            if !backup {
                return None;
            }
            (TipoMarcador::Backup, None)
        }
    };
    Some(Marcador {
        instante,
        tipo,
        detalhe,
    })
}

#[cfg(test)]
mod testes {
    use super::*;

    fn linhas(texto: &str) -> Vec<String> {
        texto.lines().map(String::from).collect()
    }

    const SPARK: &str = "[20:00:00] [Server thread/INFO]: TPS from last 5s, 10s, 1m, 5m, 15m:
[20:00:00] [Server thread/INFO]:  *20.0, 19.8, 19.9, 20.0, 20.0
[20:00:00] [Server thread/INFO]:
[20:00:00] [Server thread/INFO]: Tick durations (min/med/95%ile/max ms) from last 10s, 1m:
[20:00:00] [Server thread/INFO]:  12.4/31.0/48.2/120.7;  10.1/30.2/52.3/350.1
[20:00:00] [Server thread/INFO]:
[20:00:00] [Server thread/INFO]: CPU usage from last 10s, 1m, 15m:
[20:00:00] [Server thread/INFO]:  7%, 5%, 4%  (system)
[20:00:00] [Server thread/INFO]:  3%, 2%, 2%  (process)";

    /// Saída do Spark 1.10.109 no servidor, com a marca em toda linha.
    const SPARK_COM_MARCA: &str = "[13:06:51] [spark-worker-pool-1-thread-2/INFO]: [⚡] TPS from last 5s, 10s, 1m, 5m, 15m:
[13:06:51] [spark-worker-pool-1-thread-2/INFO]: [⚡]  19.94, 19.97, *20.0, *20.0, *20.0
[13:06:51] [spark-worker-pool-1-thread-2/INFO]: [⚡]
[13:06:51] [spark-worker-pool-1-thread-2/INFO]: [⚡] Tick durations (min/med/95%ile/max ms) from last 10s, 1m:
[13:06:51] [spark-worker-pool-1-thread-2/INFO]: [⚡]  2.0/3.3/8.9/16.9;  1.3/4.5/16.9/293.9
[13:06:51] [spark-worker-pool-1-thread-2/INFO]: [⚡]
[13:06:51] [spark-worker-pool-1-thread-2/INFO]: [⚡] CPU usage from last 10s, 1m, 15m:
[13:06:51] [spark-worker-pool-1-thread-2/INFO]: [⚡]  8%, 17%, 17%  (system)
[13:06:51] [spark-worker-pool-1-thread-2/INFO]: [⚡]  3%, 11%, 11%  (process)";

    #[test]
    fn le_e_silencia_a_saida_com_a_marca_do_spark() {
        for marca in ["[⚡]", "[?]"] {
            let saida = linhas(&SPARK_COM_MARCA.replace("[⚡]", marca));
            assert_eq!(ler_spark_tps(&saida), (Some(19.94), Some(3.3)), "{marca}");
            for linha in &saida {
                assert!(eh_linha_do_spark(linha), "{linha}");
            }
        }
        assert!(!eh_linha_do_spark(
            "[1] [Server thread/INFO]: [⚡] Profiler is now running!"
        ));
        // Chat com a mesma marca não vira TPS nem some do console.
        let chat = "[1] [Server thread/INFO]: <Fulano1> [⚡] TPS from last 5s:";
        assert!(!eh_linha_do_spark(chat));
        assert_eq!(
            ler_spark_tps(&linhas(&format!("{chat}\n[1] [x/INFO]: <Fulano1> 1.0"))),
            (None, None)
        );
    }

    #[test]
    fn le_tps_e_mspt_do_spark() {
        assert_eq!(ler_spark_tps(&linhas(SPARK)), (Some(20.0), Some(31.0)));
        let colorido = "§6TPS from last 5s, 10s, 1m, 5m, 15m:\n§a17.5§7, §a18.0\nTick durations (min/med/95%ile/max ms) from last 10s, 1m:\n\u{1b}[32m40.1/57.3/80.0/99.0";
        assert_eq!(ler_spark_tps(&linhas(colorido)), (Some(17.5), Some(57.3)));
    }

    #[test]
    fn saida_inesperada_nao_derruba() {
        for texto in [
            "",
            "Unknown or incomplete command, see below for error",
            "TPS from last 5s:\nNaN, abc",
            "TPS from last 5s:",
            "Tick durations (min/med/95%ile/max ms) from last 10s:\n12.4",
            "TPS from last 5s:\n-5.0\nTick durations:\n1;abc",
        ] {
            let (tps, mspt) = ler_spark_tps(&linhas(texto));
            assert_eq!((tps, mspt), (None, None), "{texto:?}");
        }
        let gigante = "TPS from last 5s:\n".to_string() + &"9".repeat(1024 * 1024);
        assert_eq!(ler_spark_tps(&linhas(&gigante)).0, None);
    }

    #[test]
    fn reconhece_as_linhas_do_spark() {
        // As linhas em branco do meio da resposta não contam.
        for l in linhas(SPARK)
            .iter()
            .filter(|l| !l.trim_end().ends_with(':') || l.contains("from last"))
        {
            assert!(eh_linha_do_spark(l), "{l:?}");
        }
        for l in [
            "[20:00:01] [Server thread/INFO]: <Fulano1> 20, 20",
            "[20:00:01] [Server thread/INFO]: Fulano1 joined the game",
            "[20:00:01] [Server thread/INFO]: <Fulano1> TPS from last 5s",
            "",
        ] {
            assert!(!eh_linha_do_spark(l), "{l:?}");
        }
    }

    fn ponto(instante: u64, tps: f64) -> Ponto {
        Ponto {
            instante,
            tps: Some(tps),
            mspt: None,
            memoria_bytes: Some(1000),
            cpu: Some(50.0),
        }
    }

    #[test]
    fn guarda_so_24_h() {
        let mut h = Historico::default();
        for i in 0..(PONTOS_24H as u64 + 10) {
            h.adicionar(ponto(i * INTERVALO_S, 20.0));
        }
        assert_eq!(h.pontos.len(), PONTOS_24H);
        assert_eq!(h.pontos.front().unwrap().instante, 10 * INTERVALO_S);
        assert_eq!(
            h.atual().unwrap().instante,
            (PONTOS_24H as u64 + 9) * INTERVALO_S
        );
    }

    #[test]
    fn reduz_os_pontos_por_periodo() {
        let mut h = Historico::default();
        let agora = 24 * 3600;
        for i in 1..=PONTOS_24H as u64 {
            h.adicionar(ponto(i * INTERVALO_S, if i % 2 == 0 { 20.0 } else { 18.0 }));
        }
        let uma = h.serie(Periodo::UmaHora, agora);
        assert_eq!(uma.pontos.len(), 720);
        let seis = h.serie(Periodo::SeisHoras, agora);
        assert_eq!(seis.pontos.len(), 720);
        assert!(
            (seis.pontos[0].tps.unwrap() - 19.0).abs() < 1e-9,
            "média de 6 pontos"
        );
        let dia = h.serie(Periodo::VinteQuatroHoras, agora);
        assert_eq!(dia.pontos.len(), 720);
        assert_eq!(dia.pontos.last().unwrap().instante, agora);
        assert_eq!(dia.pontos[0].memoria_bytes, Some(1000));
    }

    #[test]
    fn grupo_sem_valor_fica_sem_valor_e_serie_vazia_nao_quebra() {
        let mut h = Historico::default();
        assert!(h.serie(Periodo::UmaHora, 100).pontos.is_empty());
        h.adicionar(Ponto {
            instante: 50,
            tps: None,
            mspt: None,
            memoria_bytes: None,
            cpu: None,
        });
        let serie = h.serie(Periodo::UmaHora, 100);
        assert_eq!(serie.pontos[0].tps, None);
        assert_eq!(serie.pontos[0].memoria_bytes, None);
    }

    #[test]
    fn marcadores_no_periodo() {
        let mut h = Historico::default();
        for (instante, tipo) in [
            (10, TipoMarcador::Reinicio),
            (5000, TipoMarcador::Backup),
            (7000, TipoMarcador::Entrada),
        ] {
            h.marcar(Marcador {
                instante,
                tipo,
                detalhe: None,
            });
        }
        let serie = h.serie(Periodo::UmaHora, 7200);
        let tipos: Vec<_> = serie.marcadores.iter().map(|m| m.tipo).collect();
        assert_eq!(tipos, [TipoMarcador::Backup, TipoMarcador::Entrada]);
        for i in 0..(MARCADORES_MAXIMOS as u64 + 5) {
            h.marcar(Marcador {
                instante: i,
                tipo: TipoMarcador::Entrada,
                detalhe: Some("Fulano1".into()),
            });
        }
        assert_eq!(h.marcadores.len(), MARCADORES_MAXIMOS);
    }

    #[test]
    fn marcadores_vindos_do_log() {
        let m = |l: &str| marcador_da_linha(l, 9).map(|m| (m.tipo, m.detalhe));
        assert_eq!(
            m("[20:10:00] [Server thread/INFO]: Done (41.512s)! For help, type \"help\""),
            Some((TipoMarcador::Reinicio, None))
        );
        assert_eq!(
            m("[20:15:01] [Server thread/INFO]: Fulano1 joined the game"),
            Some((TipoMarcador::Entrada, Some("Fulano1".into())))
        );
        assert_eq!(
            m(
                "[21:00:05] [Backup Thread/INFO] (textile_backup): Done!  Backup created successfully"
            ),
            Some((TipoMarcador::Backup, None))
        );
        assert_eq!(
            m("[21:00:05] [Server thread/INFO]: [Textile Backup] Backup done! (1.6 GB)"),
            Some((TipoMarcador::Backup, None))
        );
        assert_eq!(
            m("[21:00:06] [Server thread/INFO]: <Fulano1> backup done?"),
            None
        );
        assert_eq!(m("[21:00:06] [Server thread/INFO]: Starting backup"), None);
    }

    #[test]
    fn periodo_vem_de_texto_validado() {
        assert_eq!(Periodo::de_texto("6h"), Ok(Periodo::SeisHoras));
        for ruim in ["", "1H", "7d", "24h\n"] {
            assert!(Periodo::de_texto(ruim).is_err());
        }
    }

    #[test]
    fn serializa_para_o_front() {
        let json = serde_json::to_value(ponto(1, 19.5)).unwrap();
        assert_eq!(json["tps"], 19.5);
        assert!(json["mspt"].is_null());
        assert_eq!(json["memoriaBytes"], 1000);
        let m = serde_json::to_value(Marcador {
            instante: 1,
            tipo: TipoMarcador::Reinicio,
            detalhe: None,
        })
        .unwrap();
        assert_eq!(m["tipo"], "reinicio");
    }
}
