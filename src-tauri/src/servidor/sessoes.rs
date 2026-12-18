//! Histórico de sessões dos jogadores (#42): entradas e saídas vistas pelo rastreio da #32,
//! gravadas em `sessoes.json` na pasta de dados do painel, mais o passado importado dos logs
//! antigos (`logs/*.log.gz`). Daqui saem os minutos da semana por jogador e as sessões de um
//! jogador na semana.
//!
//! Horários em segundos desde 1970 (UTC); semana e dia seguem o fuso local, recebido de fora
//! para os testes não dependerem do relógio da máquina.

use std::collections::{BTreeMap, BTreeSet};
use std::fs;
use std::io::{self, BufRead, BufReader, Read};
use std::path::{Path, PathBuf};

use chrono::{
    DateTime, Datelike, Days, FixedOffset, NaiveDate, NaiveDateTime, NaiveTime, TimeZone,
};
use flate2::read::GzDecoder;
use serde::{Deserialize, Serialize};

use crate::servidor::copia::gravar_atomico;
use crate::servidor::log::{Evento, interpretar};
use crate::servidor::validacao::NomeJogador;

pub const ARQUIVO: &str = "sessoes.json";
/// Registros mais velhos que isso saem do arquivo: a tela só mostra a semana.
pub const DIAS_GUARDADOS: u64 = 35;
const SEGUNDOS_DIA: u64 = 24 * 60 * 60;
/// Teto do `sessoes.json`: maior que isso, é tratado como corrompido.
const TAMANHO_MAXIMO_ARQUIVO: u64 = 8 * 1024 * 1024;
/// Tetos de um `.log.gz`: compactado e descompactado (zip bomb), e de uma linha.
pub const GZ_MAXIMO: u64 = 64 * 1024 * 1024;
pub const DESCOMPACTADO_MAXIMO: u64 = 512 * 1024 * 1024;
const LINHA_MAXIMA: usize = 16 * 1024;

/// Uma mudança na lista de quem está online.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(tag = "e", rename_all = "camelCase")]
pub enum Registro {
    Entrou {
        t: u64,
        n: String,
    },
    Saiu {
        t: u64,
        n: String,
    },
    /// Servidor parou, travou ou o painel ficou fechado: fecha todas as sessões abertas.
    Zerou {
        t: u64,
    },
}

impl Registro {
    fn tempo(&self) -> u64 {
        match self {
            Self::Entrou { t, .. } | Self::Saiu { t, .. } | Self::Zerou { t } => *t,
        }
    }
}

/// Uma sessão: `fim` vazio enquanto o jogador está online.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct Sessao {
    pub nome: String,
    pub inicio: u64,
    pub fim: Option<u64>,
}

/// Minutos da semana de um jogador (`ResumoSessoes` na tela Jogadores).
#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ResumoSessoes {
    pub nome: String,
    pub minutos_semana: u64,
}

/// Uma sessão de um jogador na semana, para o modal "Ver sessões".
#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct SessaoDoDia {
    /// Dia local da entrada (`AAAA-MM-DD`); uma sessão que começou antes da semana conta a
    /// partir da segunda-feira.
    pub dia: String,
    pub entrada: u64,
    /// Vazio: ainda online.
    pub saida: Option<u64>,
    pub minutos: u64,
}

fn chave(nome: &str) -> String {
    nome.to_ascii_lowercase()
}

/// O que fica em `sessoes.json`.
#[derive(Debug, Clone, PartialEq, Eq, Default, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Historico {
    /// Quando o registro ao vivo começou: dos logs antigos, só entra o que veio antes.
    pub corte: u64,
    /// Última vez que o painel viu a lista: fecha as sessões deixadas abertas com o painel
    /// fechado.
    pub visto: u64,
    #[serde(default)]
    pub importados: BTreeSet<String>,
    #[serde(default)]
    pub registros: Vec<Registro>,
}

impl Historico {
    pub fn novo(agora: u64) -> Self {
        Self {
            corte: agora,
            visto: agora,
            ..Self::default()
        }
    }

    /// Lê o arquivo; ausente, grande demais ou inválido começa um histórico novo.
    pub fn ler(pasta_dados: &Path, agora: u64) -> Self {
        let caminho = pasta_dados.join(ARQUIVO);
        let valido = fs::symlink_metadata(&caminho)
            .is_ok_and(|i| i.is_file() && i.len() <= TAMANHO_MAXIMO_ARQUIVO);
        let lido = valido
            .then(|| fs::read_to_string(&caminho).ok())
            .flatten()
            .and_then(|t| serde_json::from_str::<Self>(&t).ok());
        let Some(mut h) = lido else {
            return Self::novo(agora);
        };
        // Nome que não passa na regra do Minecraft (arquivo editado à mão) é descartado.
        h.registros.retain(|r| match r {
            Registro::Entrou { n, .. } | Registro::Saiu { n, .. } => NomeJogador::novo(n).is_ok(),
            Registro::Zerou { .. } => true,
        });
        h.registros.sort_by_key(Registro::tempo);
        h
    }

    pub fn gravar(&self, pasta_dados: &Path) -> Result<(), String> {
        let json = serde_json::to_vec(self)
            .map_err(|_| String::from("Não foi possível guardar as sessões."))?;
        gravar_atomico(pasta_dados, ARQUIVO, &json)
    }

    /// Painel abrindo: sessões que ficaram abertas terminam na última vez que a lista foi vista.
    pub fn abrir(&mut self, agora: u64) {
        if !self.abertos().is_empty() {
            let t = self.visto.max(self.ultimo_tempo());
            self.registros.push(Registro::Zerou { t });
        }
        self.visto = agora;
    }

    fn ultimo_tempo(&self) -> u64 {
        self.registros.last().map_or(0, Registro::tempo)
    }

    /// Compara a lista de agora com a anterior e registra quem entrou e quem saiu. Devolve
    /// `true` se algo mudou.
    pub fn observar(&mut self, online: &[String], agora: u64) -> bool {
        let antes = self.abertos();
        let agora_online: BTreeMap<String, &String> =
            online.iter().map(|n| (chave(n), n)).collect();
        let mut mudou = false;
        for (c, nome) in &antes {
            if !agora_online.contains_key(c) {
                self.registros.push(Registro::Saiu {
                    t: agora,
                    n: nome.clone(),
                });
                mudou = true;
            }
        }
        for (c, nome) in &agora_online {
            if !antes.contains_key(c) && NomeJogador::novo(nome).is_ok() {
                self.registros.push(Registro::Entrou {
                    t: agora,
                    n: (*nome).clone(),
                });
                mudou = true;
            }
        }
        self.visto = self.visto.max(agora);
        mudou
    }

    /// Quem tem sessão aberta no fim dos registros (chave em minúsculas).
    fn abertos(&self) -> BTreeMap<String, String> {
        let mut abertos = BTreeMap::new();
        for r in &self.registros {
            match r {
                Registro::Entrou { n, .. } => {
                    abertos.entry(chave(n)).or_insert_with(|| n.clone());
                }
                Registro::Saiu { n, .. } => {
                    abertos.remove(&chave(n));
                }
                Registro::Zerou { .. } => abertos.clear(),
            }
        }
        abertos
    }

    /// Tira os registros mais velhos que `DIAS_GUARDADOS`.
    pub fn podar(&mut self, agora: u64) {
        let limite = agora.saturating_sub(DIAS_GUARDADOS * SEGUNDOS_DIA);
        self.registros.retain(|r| r.tempo() >= limite);
    }

    /// Junta os registros de um log antigo, só os de antes do corte.
    pub fn importar(&mut self, chave_arquivo: String, registros: Vec<Registro>) {
        if !self.importados.insert(chave_arquivo) {
            return;
        }
        let corte = self.corte;
        self.registros
            .extend(registros.into_iter().filter(|r| r.tempo() < corte));
        // Ordenação estável: no mesmo segundo, a ordem do log continua valendo.
        self.registros.sort_by_key(Registro::tempo);
    }

    /// Sessões a partir dos registros. Uma sessão que ficou aberta só continua se o jogador
    /// está online agora (`online` em minúsculas); senão termina no último registro.
    pub fn sessoes(&self, online: &BTreeSet<String>, agora: u64) -> Vec<Sessao> {
        let mut abertas: BTreeMap<String, Sessao> = BTreeMap::new();
        let mut prontas = Vec::new();
        for r in &self.registros {
            match r {
                Registro::Entrou { t, n } => {
                    abertas.entry(chave(n)).or_insert_with(|| Sessao {
                        nome: n.clone(),
                        inicio: *t,
                        fim: None,
                    });
                }
                Registro::Saiu { t, n } => {
                    if let Some(mut s) = abertas.remove(&chave(n)) {
                        s.fim = Some(*t);
                        prontas.push(s);
                    }
                }
                Registro::Zerou { t } => {
                    for (_, mut s) in std::mem::take(&mut abertas) {
                        s.fim = Some(*t);
                        prontas.push(s);
                    }
                }
            }
        }
        let ultimo = self.ultimo_tempo().min(agora);
        for (c, mut s) in abertas {
            if !online.contains(&c) {
                s.fim = Some(ultimo.max(s.inicio));
            }
            prontas.push(s);
        }
        prontas.sort_by_key(|s| s.inicio);
        prontas
    }
}

fn data_local(t: u64, fuso: FixedOffset) -> NaiveDate {
    DateTime::from_timestamp(i64::try_from(t).unwrap_or(i64::MAX), 0)
        .unwrap_or_default()
        .with_timezone(&fuso)
        .date_naive()
}

fn para_segundos(data: NaiveDateTime, fuso: FixedOffset) -> u64 {
    fuso.from_local_datetime(&data)
        .single()
        .map_or(0, |d| u64::try_from(d.timestamp()).unwrap_or(0))
}

/// Segunda-feira 00:00 (no fuso local) da semana de `agora`.
pub fn inicio_da_semana(agora: u64, fuso: FixedOffset) -> u64 {
    let hoje = data_local(agora, fuso);
    let segunda = hoje
        .checked_sub_days(Days::new(u64::from(hoje.weekday().num_days_from_monday())))
        .unwrap_or(hoje);
    para_segundos(segunda.and_time(NaiveTime::MIN), fuso)
}

/// Parte da sessão dentro da semana, em segundos: (início, fim).
fn na_semana(s: &Sessao, semana: u64, agora: u64) -> Option<(u64, u64)> {
    let fim = s.fim.unwrap_or(agora).min(agora);
    let inicio = s.inicio.max(semana);
    // Sessão de zero minuto só aparece se o jogador ainda está online.
    (fim > inicio || (fim == inicio && s.fim.is_none())).then_some((inicio, fim))
}

/// Minutos da semana por jogador, do maior para o menor.
pub fn minutos_da_semana(sessoes: &[Sessao], agora: u64, fuso: FixedOffset) -> Vec<ResumoSessoes> {
    let semana = inicio_da_semana(agora, fuso);
    let mut por_jogador: BTreeMap<String, (String, u64)> = BTreeMap::new();
    for s in sessoes {
        if let Some((inicio, fim)) = na_semana(s, semana, agora) {
            let item = por_jogador
                .entry(chave(&s.nome))
                .or_insert_with(|| (s.nome.clone(), 0));
            // O nome mais recente vale (o jogador pode ter mudado as maiúsculas).
            item.0.clone_from(&s.nome);
            item.1 += fim - inicio;
        }
    }
    let mut resumo: Vec<ResumoSessoes> = por_jogador
        .into_values()
        .map(|(nome, segundos)| ResumoSessoes {
            nome,
            minutos_semana: segundos / 60,
        })
        .collect();
    resumo.sort_by(|a, b| {
        b.minutos_semana.cmp(&a.minutos_semana).then_with(|| {
            a.nome
                .to_ascii_lowercase()
                .cmp(&b.nome.to_ascii_lowercase())
        })
    });
    resumo
}

/// Sessões de um jogador na semana, da mais antiga para a mais nova.
pub fn sessoes_do_jogador(
    sessoes: &[Sessao],
    nome: &NomeJogador,
    agora: u64,
    fuso: FixedOffset,
) -> Vec<SessaoDoDia> {
    let semana = inicio_da_semana(agora, fuso);
    let c = chave(nome.as_str());
    sessoes
        .iter()
        .filter(|s| chave(&s.nome) == c)
        .filter_map(|s| {
            let (inicio, fim) = na_semana(s, semana, agora)?;
            Some(SessaoDoDia {
                dia: data_local(inicio, fuso).format("%Y-%m-%d").to_string(),
                entrada: inicio,
                saida: s.fim.map(|f| f.min(agora)),
                minutos: (fim - inicio) / 60,
            })
        })
        .collect()
}

/// Data do começo de um log antigo pelo nome (`AAAA-MM-DD-N.log.gz`), que é o dia em que ele
/// começou a ser escrito.
pub fn data_do_log(nome: &str) -> Option<NaiveDate> {
    let resto = nome.strip_suffix(".log.gz")?;
    let (data, numero) = resto.rsplit_once('-')?;
    if numero.is_empty() || numero.len() > 4 || !numero.bytes().all(|b| b.is_ascii_digit()) {
        return None;
    }
    if data.len() != 10 || !data.bytes().all(|b| b.is_ascii_digit() || b == b'-') {
        return None;
    }
    NaiveDate::parse_from_str(data, "%Y-%m-%d").ok()
}

/// `[HH:MM:SS]` do começo da linha.
fn hora_da_linha(linha: &str) -> Option<NaiveTime> {
    let hora = linha.strip_prefix('[')?.get(..8)?;
    linha.get(9..10).filter(|c| *c == "]")?;
    NaiveTime::parse_from_str(hora, "%H:%M:%S").ok()
}

/// Próxima linha, com no máximo `LINHA_MAXIMA` bytes guardados (o resto da linha é
/// descartado sem ir para a memória). `false` no fim do arquivo.
fn proxima_linha(leitor: &mut impl BufRead, linha: &mut Vec<u8>) -> io::Result<bool> {
    linha.clear();
    let mut leu = false;
    loop {
        let buffer = leitor.fill_buf()?;
        if buffer.is_empty() {
            return Ok(leu);
        }
        leu = true;
        let (parte, achou_fim) = match buffer.iter().position(|b| *b == b'\n') {
            Some(i) => (&buffer[..i], true),
            None => (buffer, false),
        };
        let cabe = LINHA_MAXIMA.saturating_sub(linha.len()).min(parte.len());
        linha.extend_from_slice(&parte[..cabe]);
        let consumido = parte.len() + usize::from(achou_fim);
        leitor.consume(consumido);
        if achou_fim {
            return Ok(true);
        }
    }
}

/// Entradas e saídas de um log antigo. O dia começa no do nome do arquivo e avança quando a
/// hora volta para trás (meia-noite). Servidor pronto, parando ou o fim do arquivo (servidor
/// desligado ou travado) fecham as sessões.
pub fn registros_do_log(
    leitor: impl Read,
    inicio: NaiveDate,
    fuso: FixedOffset,
) -> io::Result<Vec<Registro>> {
    let mut leitor = BufReader::new(leitor);
    let mut linha = Vec::new();
    let mut dia = inicio;
    let mut hora_anterior: Option<NaiveTime> = None;
    let mut ultimo = None;
    let mut registros = Vec::new();
    while proxima_linha(&mut leitor, &mut linha)? {
        let texto = String::from_utf8_lossy(&linha);
        let texto = texto.trim_end_matches('\r');
        let Some(hora) = hora_da_linha(texto) else {
            continue;
        };
        if hora_anterior.is_some_and(|h| hora < h) {
            dia = dia.checked_add_days(Days::new(1)).unwrap_or(dia);
        }
        hora_anterior = Some(hora);
        let t = para_segundos(dia.and_time(hora), fuso);
        ultimo = Some(t);
        let registro = match interpretar(texto) {
            Some(Evento::Entrou(n)) => NomeJogador::novo(&n).ok().map(|n| Registro::Entrou {
                t,
                n: n.as_str().to_string(),
            }),
            Some(Evento::Saiu(n)) => NomeJogador::novo(&n).ok().map(|n| Registro::Saiu {
                t,
                n: n.as_str().to_string(),
            }),
            Some(Evento::Pronto | Evento::Parando) => Some(Registro::Zerou { t }),
            None => None,
        };
        registros.extend(registro);
    }
    registros.extend(ultimo.map(|t| Registro::Zerou { t }));
    Ok(registros)
}

/// Logs antigos da pasta `logs`, dos últimos `DIAS_GUARDADOS` dias: só arquivos comuns (sem
/// atalhos) com o nome do Minecraft e dentro do tamanho máximo.
pub fn logs_antigos(pasta_logs: &Path, agora: u64, fuso: FixedOffset) -> Vec<(PathBuf, NaiveDate)> {
    let Ok(base) = fs::canonicalize(pasta_logs) else {
        return Vec::new();
    };
    let Ok(itens) = fs::read_dir(&base) else {
        return Vec::new();
    };
    let limite = data_local(agora.saturating_sub(DIAS_GUARDADOS * SEGUNDOS_DIA), fuso);
    let mut logs: Vec<(PathBuf, NaiveDate)> = itens
        .flatten()
        .filter_map(|item| {
            let nome = item.file_name().to_str()?.to_string();
            let data = data_do_log(&nome)?;
            let info = fs::symlink_metadata(item.path()).ok()?;
            (info.is_file() && info.len() <= GZ_MAXIMO && data >= limite)
                .then(|| (base.join(&nome), data))
        })
        .collect();
    logs.sort();
    logs
}

/// Lê um `.log.gz` com o teto de descompactação.
pub fn ler_log_gz(
    caminho: &Path,
    inicio: NaiveDate,
    fuso: FixedOffset,
) -> io::Result<Vec<Registro>> {
    let arquivo = fs::File::open(caminho)?;
    registros_do_log(
        GzDecoder::new(arquivo.take(GZ_MAXIMO)).take(DESCOMPACTADO_MAXIMO),
        inicio,
        fuso,
    )
}

#[cfg(test)]
mod testes {
    use super::*;
    use crate::servidor::maliciosas::maliciosas;
    use flate2::Compression;
    use flate2::write::GzEncoder;
    use std::io::Write;

    fn fuso() -> FixedOffset {
        FixedOffset::west_opt(3 * 3600).unwrap()
    }

    /// Segundos de uma data e hora locais (UTC-3).
    fn t(data: &str, hora: &str) -> u64 {
        let d =
            NaiveDateTime::parse_from_str(&format!("{data} {hora}"), "%Y-%m-%d %H:%M:%S").unwrap();
        para_segundos(d, fuso())
    }

    fn entrou(t: u64, n: &str) -> Registro {
        Registro::Entrou { t, n: n.into() }
    }

    fn saiu(t: u64, n: &str) -> Registro {
        Registro::Saiu { t, n: n.into() }
    }

    fn historico(registros: Vec<Registro>) -> Historico {
        Historico {
            registros,
            ..Historico::novo(0)
        }
    }

    fn nada() -> BTreeSet<String> {
        BTreeSet::new()
    }

    // 2026-12-14 é segunda-feira.
    const SEG: &str = "2026-12-14";
    const QUA: &str = "2026-12-16";

    #[test]
    fn semana_comeca_na_segunda_a_meia_noite_local() {
        assert_eq!(
            inicio_da_semana(t(QUA, "15:00:00"), fuso()),
            t(SEG, "00:00:00")
        );
        assert_eq!(
            inicio_da_semana(t(SEG, "00:00:00"), fuso()),
            t(SEG, "00:00:00")
        );
        // Domingo 23:59 ainda é da semana anterior.
        assert_eq!(
            inicio_da_semana(t("2026-12-13", "23:59:00"), fuso()),
            t("2026-12-07", "00:00:00")
        );
    }

    #[test]
    fn soma_minutos_por_jogador_e_por_semana() {
        let agora = t(QUA, "20:00:00");
        let h = historico(vec![
            // Semana passada: não conta.
            entrou(t("2026-12-10", "10:00:00"), "Fulano1"),
            saiu(t("2026-12-10", "12:00:00"), "Fulano1"),
            // Domingo 23:00 até segunda 01:00: só a hora de segunda conta.
            entrou(t("2026-12-13", "23:00:00"), "Fulano1"),
            saiu(t(SEG, "01:00:00"), "Fulano1"),
            entrou(t(SEG, "10:00:00"), "Visitante"),
            saiu(t(SEG, "10:30:59"), "Visitante"),
            // Mesmo jogador com outras maiúsculas: soma junto, com o nome mais recente.
            entrou(t(QUA, "18:00:00"), "fulano1"),
            saiu(t(QUA, "19:30:00"), "fulano1"),
        ]);
        let resumo = minutos_da_semana(&h.sessoes(&nada(), agora), agora, fuso());
        assert_eq!(
            resumo,
            [
                ResumoSessoes {
                    nome: "fulano1".into(),
                    minutos_semana: 150
                },
                ResumoSessoes {
                    nome: "Visitante".into(),
                    minutos_semana: 30
                },
            ]
        );
    }

    #[test]
    fn sessao_aberta_de_quem_esta_online_conta_ate_agora() {
        let agora = t(QUA, "20:00:00");
        let h = historico(vec![entrou(t(QUA, "19:00:00"), "Fulano1")]);
        let online = BTreeSet::from(["fulano1".to_string()]);
        let sessoes = h.sessoes(&online, agora);
        assert_eq!(sessoes[0].fim, None);
        assert_eq!(
            minutos_da_semana(&sessoes, agora, fuso())[0].minutos_semana,
            60
        );
        let nome = NomeJogador::novo("FULANO1").unwrap();
        let dia = sessoes_do_jogador(&sessoes, &nome, agora, fuso());
        assert_eq!(
            dia,
            [SessaoDoDia {
                dia: QUA.into(),
                entrada: t(QUA, "19:00:00"),
                saida: None,
                minutos: 60,
            }]
        );
    }

    #[test]
    fn sessao_aberta_quando_o_servidor_reinicia() {
        let agora = t(QUA, "20:00:00");
        let h = historico(vec![
            entrou(t(QUA, "10:00:00"), "Fulano1"),
            entrou(t(QUA, "10:10:00"), "Visitante"),
            // Servidor parou ou travou: as duas sessões terminam aqui.
            Registro::Zerou {
                t: t(QUA, "11:00:00"),
            },
            entrou(t(QUA, "11:05:00"), "Fulano1"),
            saiu(t(QUA, "11:35:00"), "Fulano1"),
        ]);
        let resumo = minutos_da_semana(&h.sessoes(&nada(), agora), agora, fuso());
        assert_eq!(resumo[0].nome, "Fulano1");
        assert_eq!(resumo[0].minutos_semana, 90);
        assert_eq!(resumo[1].minutos_semana, 50);
        // Um "saiu" sem "entrou" (registro podado) é ignorado.
        let sozinho = historico(vec![saiu(t(QUA, "09:00:00"), "Outro1")]);
        assert!(sozinho.sessoes(&nada(), agora).is_empty());
    }

    #[test]
    fn painel_fechado_fecha_as_sessoes_no_ultimo_visto() {
        let mut h = Historico::novo(t(QUA, "10:00:00"));
        assert!(h.observar(&["Fulano1".into()], t(QUA, "10:00:00")));
        assert!(!h.observar(&["Fulano1".into()], t(QUA, "10:30:00")));
        assert_eq!(h.visto, t(QUA, "10:30:00"));
        // O painel fechou e abriu horas depois: a sessão termina às 10:30.
        let agora = t(QUA, "18:00:00");
        h.abrir(agora);
        assert_eq!(h.visto, agora);
        let sessoes = h.sessoes(&nada(), agora);
        assert_eq!(sessoes[0].fim, Some(t(QUA, "10:30:00")));
        // Abrir de novo sem sessão aberta não registra nada.
        let total = h.registros.len();
        h.abrir(agora + 10);
        assert_eq!(h.registros.len(), total);
        // Ele continua online: o `list` do painel abre outra sessão.
        assert!(h.observar(&["Fulano1".into()], agora + 20));
        assert_eq!(
            h.sessoes(&BTreeSet::from(["fulano1".into()]), agora + 80)
                .len(),
            2
        );
    }

    #[test]
    fn observar_registra_entradas_e_saidas() {
        let mut h = Historico::novo(0);
        assert!(h.observar(&["Fulano1".into(), "Visitante".into()], 100));
        assert!(h.observar(&["Visitante".into()], 200));
        assert!(h.observar(&[], 300));
        assert!(!h.observar(&[], 400));
        assert_eq!(
            h.registros,
            [
                entrou(100, "Fulano1"),
                entrou(100, "Visitante"),
                saiu(200, "Fulano1"),
                saiu(300, "Visitante"),
            ]
        );
    }

    #[test]
    fn importa_so_o_que_veio_antes_do_corte_e_uma_vez() {
        let mut h = Historico::novo(1000);
        h.observar(&["Fulano1".into()], 1000);
        h.importar(
            "a.log.gz".into(),
            vec![
                entrou(500, "Visitante"),
                saiu(600, "Visitante"),
                entrou(1500, "Outro1"),
            ],
        );
        h.importar("a.log.gz".into(), vec![entrou(10, "Outro1")]);
        assert_eq!(
            h.registros,
            [
                entrou(500, "Visitante"),
                saiu(600, "Visitante"),
                entrou(1000, "Fulano1")
            ]
        );
    }

    #[test]
    fn poda_o_que_passou_dos_dias_guardados() {
        let agora = 100 * SEGUNDOS_DIA;
        let mut h = historico(vec![
            entrou(agora - 40 * SEGUNDOS_DIA, "Fulano1"),
            entrou(agora - 2 * SEGUNDOS_DIA, "Visitante"),
        ]);
        h.podar(agora);
        assert_eq!(h.registros, [entrou(agora - 2 * SEGUNDOS_DIA, "Visitante")]);
    }

    fn log_exemplo() -> String {
        [
            "[23:50:00] [Server thread/INFO]: Done (12.3s)! For help, type \"help\"",
            "[23:55:00] [Server thread/INFO]: Fulano1 joined the game",
            "[23:56:00] [Server thread/INFO]: <Fulano1> Visitante joined the game",
            "[23:58:00] [Server thread/INFO]: Visitante joined the game",
            "linha sem hora no meio",
            "[00:10:00] [Server thread/INFO]: Fulano1 left the game",
            "[00:40:00] [Server thread/INFO]: Stopping server",
        ]
        .join("\r\n")
    }

    #[test]
    fn le_entradas_e_saidas_de_um_log_e_vira_a_meia_noite() {
        let data = NaiveDate::from_ymd_opt(2026, 12, 15).unwrap();
        let r = registros_do_log(log_exemplo().as_bytes(), data, fuso()).unwrap();
        assert_eq!(
            r,
            [
                Registro::Zerou {
                    t: t("2026-12-15", "23:50:00")
                },
                entrou(t("2026-12-15", "23:55:00"), "Fulano1"),
                entrou(t("2026-12-15", "23:58:00"), "Visitante"),
                saiu(t(QUA, "00:10:00"), "Fulano1"),
                Registro::Zerou {
                    t: t(QUA, "00:40:00")
                },
                Registro::Zerou {
                    t: t(QUA, "00:40:00")
                },
            ]
        );
    }

    #[test]
    fn log_que_termina_sem_parar_fecha_as_sessoes_na_ultima_linha() {
        let data = NaiveDate::from_ymd_opt(2026, 12, 16).unwrap();
        let log = "[10:00:00] [Server thread/INFO]: Fulano1 joined the game\n[10:20:00] [Server thread/WARN]: Can't keep up!";
        let r = registros_do_log(log.as_bytes(), data, fuso()).unwrap();
        let h = historico(r);
        let s = h.sessoes(&nada(), t(QUA, "20:00:00"));
        assert_eq!(s[0].fim, Some(t(QUA, "10:20:00")));
    }

    fn gz(texto: &[u8]) -> Vec<u8> {
        let mut e = GzEncoder::new(Vec::new(), Compression::default());
        e.write_all(texto).unwrap();
        e.finish().unwrap()
    }

    fn pasta(nome: &str) -> PathBuf {
        let p = std::env::temp_dir().join(format!("painel-sessoes-{nome}-{}", std::process::id()));
        let _ = fs::remove_dir_all(&p);
        fs::create_dir_all(&p).unwrap();
        p
    }

    #[test]
    fn importa_log_gz() {
        let p = pasta("gz");
        fs::write(p.join("2026-12-15-1.log.gz"), gz(log_exemplo().as_bytes())).unwrap();
        let agora = t(QUA, "20:00:00");
        let logs = logs_antigos(&p, agora, fuso());
        assert_eq!(logs.len(), 1);
        let r = ler_log_gz(&logs[0].0, logs[0].1, fuso()).unwrap();
        assert_eq!(r[1], entrou(t("2026-12-15", "23:55:00"), "Fulano1"));
        fs::remove_dir_all(p).unwrap();
    }

    #[test]
    fn nome_do_log_antigo() {
        assert_eq!(
            data_do_log("2026-12-15-3.log.gz"),
            NaiveDate::from_ymd_opt(2026, 12, 15)
        );
        for ruim in [
            "latest.log",
            "2026-12-15-3.log",
            "2026-12-15.log.gz",
            "2026-13-40-1.log.gz",
            "../2026-12-15-1.log.gz",
            "2026-12-15-x.log.gz",
            "x2026-12-15-1.log.gz",
            "2026-12-15--1.log.gz",
        ] {
            assert_eq!(data_do_log(ruim), None, "{ruim}");
        }
    }

    #[test]
    fn seguranca_so_logs_da_pasta_logs_e_recentes() {
        let p = pasta("pasta");
        let agora = t(QUA, "20:00:00");
        fs::write(p.join("2026-12-15-1.log.gz"), gz(b"")).unwrap();
        // Velho demais, nome fora do padrão e pasta com nome de log: ficam de fora.
        fs::write(p.join("2026-01-01-1.log.gz"), gz(b"")).unwrap();
        fs::write(p.join("debug.log.gz"), gz(b"")).unwrap();
        fs::create_dir(p.join("2026-12-14-1.log.gz")).unwrap();
        let logs = logs_antigos(&p, agora, fuso());
        assert_eq!(logs.len(), 1);
        assert!(logs[0].0.starts_with(fs::canonicalize(&p).unwrap()));
        assert!(logs_antigos(&p.join("nao-existe"), agora, fuso()).is_empty());
        fs::remove_dir_all(p).unwrap();
    }

    #[test]
    fn seguranca_descompactacao_com_limite() {
        // Muitos MB de zeros comprimem para quase nada: a leitura para no teto.
        let mut e = GzEncoder::new(Vec::new(), Compression::best());
        let bloco = vec![b'a'; 1024 * 1024];
        for _ in 0..8 {
            e.write_all(&bloco).unwrap();
        }
        let bomba = e.finish().unwrap();
        assert!(bomba.len() < 64 * 1024);
        let limitado = GzDecoder::new(bomba.as_slice()).take(1024 * 1024);
        let r = registros_do_log(
            limitado,
            NaiveDate::from_ymd_opt(2026, 12, 15).unwrap(),
            fuso(),
        );
        assert!(r.unwrap().is_empty());
        // Uma linha enorme não vai inteira para a memória.
        let longa = bomba_de_linha();
        let mut leitor = BufReader::new(longa.as_slice());
        let mut linha = Vec::new();
        assert!(proxima_linha(&mut leitor, &mut linha).unwrap());
        assert_eq!(linha.len(), LINHA_MAXIMA);
        assert!(proxima_linha(&mut leitor, &mut linha).unwrap());
        assert_eq!(linha, b"[10:00:00] fim");
    }

    fn bomba_de_linha() -> Vec<u8> {
        let mut v = vec![b'x'; LINHA_MAXIMA * 4];
        v.extend_from_slice(b"\n[10:00:00] fim");
        v
    }

    #[test]
    fn seguranca_nomes_maliciosos_nao_viram_registro() {
        let data = NaiveDate::from_ymd_opt(2026, 12, 15).unwrap();
        let mut h = Historico::novo(0);
        for nome in maliciosas("nomesJogador") {
            let nome = nome.as_str();
            // " Fulano1" vira um nome válido depois de tirar os espaços do log.
            if NomeJogador::novo(nome.trim()).is_ok() {
                continue;
            }
            let log = format!("[10:00:00] [Server thread/INFO]: {nome} joined the game");
            let r = registros_do_log(log.as_bytes(), data, fuso()).unwrap();
            assert!(
                r.iter().all(|r| matches!(r, Registro::Zerou { .. })),
                "{nome:?}"
            );
            assert!(!h.observar(&[nome.to_string()], 10));
        }
        assert!(h.registros.is_empty());
    }

    #[test]
    fn grava_e_le_o_arquivo_e_descarta_nome_invalido() {
        let p = pasta("arquivo");
        let mut h = Historico::novo(50);
        h.observar(&["Fulano1".into()], 100);
        h.gravar(&p).unwrap();
        assert_eq!(Historico::ler(&p, 999), h);
        // Editado à mão com um nome que não é de jogador: sai na leitura.
        let editado = r#"{"corte":1,"visto":2,"registros":[{"e":"entrou","t":5,"n":"<b>x</b>"},{"e":"zerou","t":6}]}"#;
        fs::write(p.join(ARQUIVO), editado).unwrap();
        assert_eq!(
            Historico::ler(&p, 999).registros,
            [Registro::Zerou { t: 6 }]
        );
        // Inválido: começa de novo, com o corte de agora.
        fs::write(p.join(ARQUIVO), "{lixo").unwrap();
        assert_eq!(Historico::ler(&p, 999), Historico::novo(999));
        fs::remove_dir_all(p).unwrap();
    }
}
