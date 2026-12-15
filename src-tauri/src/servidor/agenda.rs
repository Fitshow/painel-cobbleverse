//! Regras do agendador, sem Tauri: tarefas salvas (reiniciar, backup, mensagem, comando) com
//! dias e horário, a próxima execução, os avisos 5 e 1 min antes, a regra de pular e o
//! histórico de execuções.
//!
//! Tudo é calculado no horário de parede do PC (`NaiveDateTime` local). Uma tarefa roda
//! quando o relógio local passa do horário dela, então uma mudança de fuso ou de horário de
//! verão nunca a faz rodar duas vezes: depois de rodar, a próxima é contada a partir do
//! horário em que rodou.

use std::fs;
use std::io::{BufRead, BufReader, Write};
use std::path::Path;

use chrono::{Datelike, Duration, NaiveDateTime, NaiveTime, Weekday};
use serde::{Deserialize, Serialize};

use crate::servidor::comando::Comando;
use crate::servidor::copia::gravar_atomico;
use crate::servidor::validacao::TextoLivre;

/// Tarefas, em `painel/`.
pub const ARQUIVO_TAREFAS: &str = "agenda.json";
/// Execuções, uma linha JSON por execução, em `painel/`.
pub const ARQUIVO_EXECUCOES: &str = "agenda-execucoes.jsonl";
/// Máximo de tarefas guardadas.
pub const MAXIMO_TAREFAS: usize = 50;
/// Tamanho máximo do nome e da mensagem.
pub const MAXIMO_NOME: usize = 40;
pub const MAXIMO_MENSAGEM: usize = 200;
/// Execuções guardadas no arquivo (as mais antigas saem quando passa do dobro).
pub const MAXIMO_EXECUCOES: usize = 500;
/// Arquivos maiores que isso são tratados como corrompidos.
const LIMITE_ARQUIVO: u64 = 2 * 1024 * 1024;
/// Avisos no chat antes de reiniciar, backup ou comando (minutos).
pub const AVISOS_MINUTOS: [i64; 2] = [5, 1];

/// O que a tarefa faz.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(tag = "tipo", rename_all = "camelCase")]
pub enum TipoTarefa {
    Reiniciar,
    Backup,
    Mensagem { texto: String },
    Comando { comando: String },
}

/// Em que dias a tarefa roda.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(tag = "modo", rename_all = "camelCase")]
pub enum Dias {
    Todos,
    Uteis,
    FimDeSemana,
    /// 0 = domingo … 6 = sábado.
    Escolhidos {
        dias: Vec<u8>,
    },
}

impl Dias {
    pub fn inclui(&self, dia: Weekday) -> bool {
        match self {
            Self::Todos => true,
            Self::Uteis => !matches!(dia, Weekday::Sat | Weekday::Sun),
            Self::FimDeSemana => matches!(dia, Weekday::Sat | Weekday::Sun),
            Self::Escolhidos { dias } => {
                let numero = u8::try_from(dia.num_days_from_sunday()).unwrap_or(u8::MAX);
                dias.contains(&numero)
            }
        }
    }
}

/// Uma tarefa salva.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Tarefa {
    /// 0 numa tarefa nova: o backend escolhe o id ao salvar.
    pub id: u32,
    pub nome: String,
    #[serde(flatten)]
    pub tipo: TipoTarefa,
    pub hora: u8,
    pub minuto: u8,
    pub dias: Dias,
    /// Avisa no chat 5 e 1 min antes.
    pub avisar: bool,
    /// Pula se houver jogadores online.
    pub pular_com_jogadores: bool,
    pub ativa: bool,
}

/// Arquivo de tarefas.
#[derive(Debug, Clone, Default, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Agenda {
    #[serde(default)]
    pub tarefas: Vec<Tarefa>,
}

/// Valida tudo o que vem do front e devolve a tarefa normalizada (textos sem espaços nas
/// pontas, comando normalizado, dias escolhidos em ordem e sem repetição).
pub fn validar(tarefa: &Tarefa) -> Result<Tarefa, String> {
    let nome = TextoLivre::novo(&tarefa.nome, MAXIMO_NOME)
        .map_err(|e| format!("Nome da tarefa: {e}"))?
        .as_str()
        .to_string();
    if tarefa.hora > 23 || tarefa.minuto > 59 {
        return Err("O horário precisa ficar entre 00:00 e 23:59.".into());
    }
    let tipo = match &tarefa.tipo {
        TipoTarefa::Reiniciar => TipoTarefa::Reiniciar,
        TipoTarefa::Backup => TipoTarefa::Backup,
        TipoTarefa::Mensagem { texto } => TipoTarefa::Mensagem {
            texto: TextoLivre::novo(texto, MAXIMO_MENSAGEM)
                .map_err(|e| format!("Mensagem: {e}"))?
                .as_str()
                .to_string(),
        },
        TipoTarefa::Comando { comando } => TipoTarefa::Comando {
            comando: Comando::livre(comando)?.as_str().to_string(),
        },
    };
    let dias = match &tarefa.dias {
        Dias::Escolhidos { dias } => {
            if dias.is_empty() || dias.iter().any(|d| *d > 6) {
                return Err("Escolha pelo menos um dia da semana.".into());
            }
            let mut dias = dias.clone();
            dias.sort_unstable();
            dias.dedup();
            Dias::Escolhidos { dias }
        }
        outro => outro.clone(),
    };
    Ok(Tarefa {
        id: tarefa.id,
        nome,
        tipo,
        hora: tarefa.hora,
        minuto: tarefa.minuto,
        dias,
        avisar: tarefa.avisar,
        pular_com_jogadores: tarefa.pular_com_jogadores,
        ativa: tarefa.ativa,
    })
}

/// Próxima execução estritamente depois de `depois`, no horário local. `None` só se os dias
/// não incluírem nenhum dia da semana (a validação impede isso).
pub fn proxima(tarefa: &Tarefa, depois: NaiveDateTime) -> Option<NaiveDateTime> {
    let horario = NaiveTime::from_hms_opt(u32::from(tarefa.hora), u32::from(tarefa.minuto), 0)?;
    (0..=7).find_map(|dias| {
        let data = depois.date().checked_add_signed(Duration::days(dias))?;
        let quando = data.and_time(horario);
        (quando > depois && tarefa.dias.inclui(data.weekday())).then_some(quando)
    })
}

/// O que o agendador faz com uma tarefa agora.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum Passo {
    Esperar,
    /// Avisar no chat que faltam N minutos.
    Avisar(i64),
    Rodar,
}

/// Estado de uma tarefa no agendador (em memória).
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub struct Andamento {
    pub proxima: Option<NaiveDateTime>,
    /// Avisos já dados para a próxima execução (índices de `AVISOS_MINUTOS`).
    pub avisados: [bool; 2],
}

impl Andamento {
    pub fn novo(tarefa: &Tarefa, agora: NaiveDateTime) -> Self {
        Self {
            proxima: proxima(tarefa, agora),
            avisados: [false; 2],
        }
    }

    /// Decide o passo e já marca o aviso como dado. Um aviso perdido (o painel estava
    /// fechado) não é dado atrasado: só o mais próximo que ainda faz sentido.
    pub fn passo(&mut self, tarefa: &Tarefa, agora: NaiveDateTime) -> Passo {
        let Some(proxima) = self.proxima else {
            return Passo::Esperar;
        };
        if !tarefa.ativa {
            return Passo::Esperar;
        }
        if agora >= proxima {
            return Passo::Rodar;
        }
        if !tarefa.avisar || matches!(tarefa.tipo, TipoTarefa::Mensagem { .. }) {
            return Passo::Esperar;
        }
        let faltam = proxima - agora;
        let mut aviso = None;
        for (i, minutos) in AVISOS_MINUTOS.iter().enumerate() {
            if faltam <= Duration::minutes(*minutos) && !self.avisados[i] {
                self.avisados[i] = true;
                aviso = Some(*minutos);
            }
        }
        aviso.map_or(Passo::Esperar, Passo::Avisar)
    }

    /// Depois de rodar (ou pular), conta a próxima a partir de quando rodou.
    pub fn depois_de_rodar(&mut self, tarefa: &Tarefa, agora: NaiveDateTime) {
        let base = self.proxima.map_or(agora, |p| p.max(agora));
        self.proxima = proxima(tarefa, base);
        self.avisados = [false; 2];
    }
}

/// Texto do aviso no chat.
pub fn texto_aviso(tarefa: &Tarefa, minutos: i64) -> String {
    let quando = if minutos == 1 {
        "1 minuto".to_string()
    } else {
        format!("{minutos} minutos")
    };
    match tarefa.tipo {
        TipoTarefa::Reiniciar => format!("O servidor reinicia em {quando}."),
        TipoTarefa::Backup => format!("Backup do servidor em {quando}."),
        _ => format!("{} em {quando}.", tarefa.nome),
    }
}

/// Por que uma tarefa foi pulada, se for o caso.
pub fn motivo_para_pular(
    tarefa: &Tarefa,
    servidor_ligado: bool,
    jogadores_online: Option<u32>,
) -> Option<&'static str> {
    if !servidor_ligado {
        return Some("servidor desligado");
    }
    if tarefa.pular_com_jogadores {
        return match jogadores_online {
            Some(0) => None,
            Some(_) => Some("jogadores online"),
            None => Some("não deu para contar os jogadores"),
        };
    }
    None
}

/// Lê o número de jogadores da resposta do `list`
/// ("There are 2 of a max of 20 players online: …").
pub fn jogadores_da_resposta(resposta: &str) -> Option<u32> {
    resposta.lines().find_map(|linha| {
        let resto = linha.split("There are ").nth(1)?;
        let numero: String = resto.chars().take_while(char::is_ascii_digit).collect();
        if numero.is_empty() || !resto[numero.len()..].starts_with(" of a max") {
            return None;
        }
        numero.parse().ok()
    })
}

/// Resultado de uma execução.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub enum ResultadoExecucao {
    Concluida,
    Pulada,
    Erro,
}

/// Uma linha do histórico de execuções.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Execucao {
    /// Horário local, `AAAA-MM-DDTHH:MM`.
    pub quando: String,
    pub tarefa: u32,
    pub nome: String,
    pub resultado: ResultadoExecucao,
    pub detalhe: String,
}

/// `AAAA-MM-DDTHH:MM`.
pub fn formatar(quando: NaiveDateTime) -> String {
    quando.format("%Y-%m-%dT%H:%M").to_string()
}

fn ler_texto(caminho: &Path) -> Option<String> {
    let info = fs::symlink_metadata(caminho).ok()?;
    if !info.is_file() || info.len() > LIMITE_ARQUIVO {
        return None;
    }
    fs::read_to_string(caminho).ok()
}

/// Lê as tarefas. Arquivo ausente é agenda vazia; corrompido é erro, para nunca apagar as
/// tarefas gravando uma lista vazia por cima. Tarefas que não passam na validação são puladas.
pub fn ler(pasta_dados: &Path) -> Result<Agenda, String> {
    let caminho = pasta_dados.join(ARQUIVO_TAREFAS);
    if !caminho.exists() {
        return Ok(Agenda::default());
    }
    let texto =
        ler_texto(&caminho).ok_or_else(|| String::from("Não foi possível ler os agendamentos."))?;
    let agenda: Agenda = serde_json::from_str(&texto)
        .map_err(|_| String::from("O arquivo de agendamentos está corrompido."))?;
    let tarefas = agenda
        .tarefas
        .iter()
        .filter_map(|t| validar(t).ok().filter(|t| t.id > 0))
        .take(MAXIMO_TAREFAS)
        .collect();
    Ok(Agenda { tarefas })
}

pub fn gravar(pasta_dados: &Path, agenda: &Agenda) -> Result<(), String> {
    let json = serde_json::to_vec_pretty(agenda)
        .map_err(|_| String::from("Não foi possível guardar os agendamentos."))?;
    gravar_atomico(pasta_dados, ARQUIVO_TAREFAS, &json)
}

/// Inclui ou troca uma tarefa (já validada). Id 0 ganha o próximo id livre.
pub fn salvar_na(agenda: &mut Agenda, tarefa: Tarefa) -> Result<Tarefa, String> {
    if tarefa.id == 0 {
        if agenda.tarefas.len() >= MAXIMO_TAREFAS {
            return Err(format!(
                "O painel guarda no máximo {MAXIMO_TAREFAS} tarefas."
            ));
        }
        let id = agenda.tarefas.iter().map(|t| t.id).max().unwrap_or(0) + 1;
        let nova = Tarefa { id, ..tarefa };
        agenda.tarefas.push(nova.clone());
        return Ok(nova);
    }
    let atual = agenda
        .tarefas
        .iter_mut()
        .find(|t| t.id == tarefa.id)
        .ok_or_else(|| String::from("Essa tarefa não existe mais."))?;
    *atual = tarefa.clone();
    Ok(tarefa)
}

/// Acrescenta uma execução; acima do dobro do limite, reescreve com só as últimas.
pub fn registrar_execucao(pasta_dados: &Path, execucao: &Execucao) -> Result<(), String> {
    let caminho = pasta_dados.join(ARQUIVO_EXECUCOES);
    fs::create_dir_all(pasta_dados).map_err(|_| erro_execucoes())?;
    let linha = serde_json::to_string(execucao).map_err(|_| erro_execucoes())?;
    let mut arquivo = fs::OpenOptions::new()
        .create(true)
        .append(true)
        .open(&caminho)
        .map_err(|_| erro_execucoes())?;
    writeln!(arquivo, "{linha}").map_err(|_| erro_execucoes())?;
    drop(arquivo);
    let todas = ler_execucoes(pasta_dados, MAXIMO_EXECUCOES * 2 + 1);
    if todas.len() > MAXIMO_EXECUCOES * 2 {
        let mut texto = String::new();
        for execucao in todas.iter().take(MAXIMO_EXECUCOES).rev() {
            texto.push_str(&serde_json::to_string(execucao).map_err(|_| erro_execucoes())?);
            texto.push('\n');
        }
        gravar_atomico(pasta_dados, ARQUIVO_EXECUCOES, texto.as_bytes())?;
    }
    Ok(())
}

fn erro_execucoes() -> String {
    "Não foi possível registrar a execução.".into()
}

/// Últimas execuções, da mais nova para a mais antiga. Linhas estragadas são puladas.
pub fn ler_execucoes(pasta_dados: &Path, limite: usize) -> Vec<Execucao> {
    let Ok(arquivo) = fs::File::open(pasta_dados.join(ARQUIVO_EXECUCOES)) else {
        return Vec::new();
    };
    let mut todas: Vec<Execucao> = BufReader::new(arquivo)
        .lines()
        .map_while(Result::ok)
        .filter_map(|l| serde_json::from_str(&l).ok())
        .collect();
    todas.reverse();
    todas.truncate(limite);
    todas
}

#[cfg(test)]
mod testes {
    use super::*;
    use chrono::NaiveDate;
    use std::path::PathBuf;

    fn em(a: i32, m: u32, d: u32, h: u32, min: u32) -> NaiveDateTime {
        NaiveDate::from_ymd_opt(a, m, d)
            .unwrap()
            .and_hms_opt(h, min, 0)
            .unwrap()
    }

    fn tarefa(hora: u8, minuto: u8, dias: Dias) -> Tarefa {
        Tarefa {
            id: 1,
            nome: "Reinício diário".into(),
            tipo: TipoTarefa::Reiniciar,
            hora,
            minuto,
            dias,
            avisar: true,
            pular_com_jogadores: false,
            ativa: true,
        }
    }

    fn pasta(nome: &str) -> PathBuf {
        let pasta =
            std::env::temp_dir().join(format!("painel-agenda-{nome}-{}", std::process::id()));
        let _ = fs::remove_dir_all(&pasta);
        fs::create_dir_all(&pasta).unwrap();
        pasta
    }

    // 2026-12-14 é segunda-feira.

    #[test]
    fn proxima_todo_dia_e_virada_do_dia() {
        let t = tarefa(6, 0, Dias::Todos);
        assert_eq!(
            proxima(&t, em(2026, 12, 14, 5, 59)),
            Some(em(2026, 12, 14, 6, 0))
        );
        // Exatamente no horário: a próxima é amanhã (a de agora já está rodando).
        assert_eq!(
            proxima(&t, em(2026, 12, 14, 6, 0)),
            Some(em(2026, 12, 15, 6, 0))
        );
        assert_eq!(
            proxima(&t, em(2026, 12, 14, 23, 59)),
            Some(em(2026, 12, 15, 6, 0))
        );
        // Virada do ano.
        assert_eq!(
            proxima(&t, em(2026, 12, 31, 7, 0)),
            Some(em(2027, 1, 1, 6, 0))
        );
        let meia_noite = tarefa(0, 0, Dias::Todos);
        assert_eq!(
            proxima(&meia_noite, em(2026, 12, 14, 23, 59)),
            Some(em(2026, 12, 15, 0, 0))
        );
    }

    #[test]
    fn proxima_dias_uteis_e_fim_de_semana() {
        let uteis = tarefa(6, 0, Dias::Uteis);
        // Sexta 07:00 → segunda.
        assert_eq!(
            proxima(&uteis, em(2026, 12, 18, 7, 0)),
            Some(em(2026, 12, 21, 6, 0))
        );
        // Sábado → segunda.
        assert_eq!(
            proxima(&uteis, em(2026, 12, 19, 5, 0)),
            Some(em(2026, 12, 21, 6, 0))
        );
        let fds = tarefa(20, 30, Dias::FimDeSemana);
        // Segunda → sábado.
        assert_eq!(
            proxima(&fds, em(2026, 12, 14, 12, 0)),
            Some(em(2026, 12, 19, 20, 30))
        );
        // Sábado depois do horário → domingo.
        assert_eq!(
            proxima(&fds, em(2026, 12, 19, 21, 0)),
            Some(em(2026, 12, 20, 20, 30))
        );
        // Domingo depois do horário → sábado seguinte.
        assert_eq!(
            proxima(&fds, em(2026, 12, 20, 21, 0)),
            Some(em(2026, 12, 26, 20, 30))
        );
    }

    #[test]
    fn proxima_dias_escolhidos() {
        // Domingo (0) e quarta (3).
        let t = tarefa(4, 0, Dias::Escolhidos { dias: vec![0, 3] });
        assert_eq!(
            proxima(&t, em(2026, 12, 14, 12, 0)),
            Some(em(2026, 12, 16, 4, 0))
        );
        assert_eq!(
            proxima(&t, em(2026, 12, 16, 4, 0)),
            Some(em(2026, 12, 20, 4, 0))
        );
        // Mesmo dia da semana, uma semana depois.
        let so_segunda = tarefa(4, 0, Dias::Escolhidos { dias: vec![1] });
        assert_eq!(
            proxima(&so_segunda, em(2026, 12, 14, 4, 0)),
            Some(em(2026, 12, 21, 4, 0))
        );
        let nenhum = tarefa(4, 0, Dias::Escolhidos { dias: vec![] });
        assert_eq!(proxima(&nenhum, em(2026, 12, 14, 4, 0)), None);
    }

    #[test]
    fn avisa_5_e_1_min_antes_e_roda_uma_vez() {
        let t = tarefa(6, 0, Dias::Todos);
        let mut a = Andamento::novo(&t, em(2026, 12, 14, 5, 0));
        assert_eq!(a.passo(&t, em(2026, 12, 14, 5, 54)), Passo::Esperar);
        assert_eq!(a.passo(&t, em(2026, 12, 14, 5, 55)), Passo::Avisar(5));
        assert_eq!(a.passo(&t, em(2026, 12, 14, 5, 56)), Passo::Esperar);
        assert_eq!(a.passo(&t, em(2026, 12, 14, 5, 59)), Passo::Avisar(1));
        assert_eq!(a.passo(&t, em(2026, 12, 14, 6, 0)), Passo::Rodar);
        a.depois_de_rodar(&t, em(2026, 12, 14, 6, 0));
        assert_eq!(a.proxima, Some(em(2026, 12, 15, 6, 0)));
        assert_eq!(a.passo(&t, em(2026, 12, 14, 6, 1)), Passo::Esperar);
    }

    #[test]
    fn aviso_perdido_nao_vira_dois_avisos() {
        // O painel abriu faltando 30 s: só o aviso de 1 min.
        let t = tarefa(6, 0, Dias::Todos);
        let mut a = Andamento::novo(&t, em(2026, 12, 14, 5, 0));
        let quase = em(2026, 12, 14, 5, 59) + Duration::seconds(30);
        assert_eq!(a.passo(&t, quase), Passo::Avisar(1));
        assert_eq!(a.passo(&t, quase), Passo::Esperar);
    }

    #[test]
    fn sem_aviso_se_desligado_ou_se_for_mensagem_ou_pausada() {
        let mut t = tarefa(6, 0, Dias::Todos);
        t.avisar = false;
        let mut a = Andamento::novo(&t, em(2026, 12, 14, 5, 0));
        assert_eq!(a.passo(&t, em(2026, 12, 14, 5, 55)), Passo::Esperar);
        let mut msg = tarefa(6, 0, Dias::Todos);
        msg.tipo = TipoTarefa::Mensagem { texto: "Oi".into() };
        let mut a = Andamento::novo(&msg, em(2026, 12, 14, 5, 0));
        assert_eq!(a.passo(&msg, em(2026, 12, 14, 5, 55)), Passo::Esperar);
        let mut pausada = tarefa(6, 0, Dias::Todos);
        pausada.ativa = false;
        let mut a = Andamento::novo(&pausada, em(2026, 12, 14, 5, 0));
        assert_eq!(a.passo(&pausada, em(2026, 12, 14, 6, 0)), Passo::Esperar);
    }

    #[test]
    fn mudanca_de_fuso_para_frente_roda_uma_vez_so() {
        // O relógio pula 3 h para a frente (fuso trocado): a tarefa que ficou para trás roda
        // uma vez e a próxima é a de amanhã.
        let t = tarefa(6, 0, Dias::Todos);
        let mut a = Andamento::novo(&t, em(2026, 12, 14, 4, 0));
        assert_eq!(a.passo(&t, em(2026, 12, 14, 7, 0)), Passo::Rodar);
        a.depois_de_rodar(&t, em(2026, 12, 14, 7, 0));
        assert_eq!(a.proxima, Some(em(2026, 12, 15, 6, 0)));
    }

    #[test]
    fn mudanca_de_fuso_para_tras_nao_repete() {
        // Rodou às 06:00 e o relógio volta 1 h (fim do horário de verão): não roda de novo
        // quando passar das 06:00 outra vez.
        let t = tarefa(6, 0, Dias::Todos);
        let mut a = Andamento::novo(&t, em(2026, 12, 14, 5, 0));
        assert_eq!(a.passo(&t, em(2026, 12, 14, 6, 0)), Passo::Rodar);
        a.depois_de_rodar(&t, em(2026, 12, 14, 6, 0));
        for agora in [
            em(2026, 12, 14, 5, 0),
            em(2026, 12, 14, 6, 0),
            em(2026, 12, 14, 6, 30),
        ] {
            assert_eq!(a.passo(&t, agora), Passo::Esperar);
        }
        // Mesmo se o relógio de parede estiver atrás de quando rodou, a próxima não volta.
        a.depois_de_rodar(&t, em(2026, 12, 14, 5, 0));
        assert_eq!(a.proxima, Some(em(2026, 12, 16, 6, 0)));
    }

    #[test]
    fn regra_de_pular() {
        let mut t = tarefa(6, 0, Dias::Todos);
        assert_eq!(
            motivo_para_pular(&t, false, Some(0)),
            Some("servidor desligado")
        );
        assert_eq!(motivo_para_pular(&t, true, Some(3)), None);
        assert_eq!(motivo_para_pular(&t, true, None), None);
        t.pular_com_jogadores = true;
        assert_eq!(motivo_para_pular(&t, true, Some(0)), None);
        assert_eq!(
            motivo_para_pular(&t, true, Some(1)),
            Some("jogadores online")
        );
        assert_eq!(
            motivo_para_pular(&t, true, None),
            Some("não deu para contar os jogadores")
        );
    }

    #[test]
    fn le_o_numero_de_jogadores_do_list() {
        assert_eq!(
            jogadores_da_resposta("There are 0 of a max of 20 players online: "),
            Some(0)
        );
        assert_eq!(
            jogadores_da_resposta("[Server] There are 12 of a max of 20 players online: a, b"),
            Some(12)
        );
        for ruim in [
            "",
            "There are many players",
            "There are  of a max",
            "<x> There are 9 bananas",
        ] {
            assert_eq!(jogadores_da_resposta(ruim), None, "{ruim:?}");
        }
    }

    #[test]
    fn textos_dos_avisos() {
        let t = tarefa(6, 0, Dias::Todos);
        assert_eq!(texto_aviso(&t, 5), "O servidor reinicia em 5 minutos.");
        assert_eq!(texto_aviso(&t, 1), "O servidor reinicia em 1 minuto.");
        let b = Tarefa {
            tipo: TipoTarefa::Backup,
            ..t.clone()
        };
        assert_eq!(texto_aviso(&b, 5), "Backup do servidor em 5 minutos.");
        let c = Tarefa {
            nome: "Pré-gerar borda".into(),
            tipo: TipoTarefa::Comando {
                comando: "chunky start".into(),
            },
            ..t
        };
        assert_eq!(texto_aviso(&c, 1), "Pré-gerar borda em 1 minuto.");
    }

    #[test]
    fn valida_e_normaliza() {
        let mut t = tarefa(
            6,
            0,
            Dias::Escolhidos {
                dias: vec![3, 0, 3],
            },
        );
        t.nome = "  Reinício  ".into();
        let v = validar(&t).unwrap();
        assert_eq!(v.nome, "Reinício");
        assert_eq!(v.dias, Dias::Escolhidos { dias: vec![0, 3] });
        let comando = Tarefa {
            tipo: TipoTarefa::Comando {
                comando: " /chunky start ".into(),
            },
            ..tarefa(4, 0, Dias::Todos)
        };
        assert_eq!(
            validar(&comando).unwrap().tipo,
            TipoTarefa::Comando {
                comando: "chunky start".into()
            }
        );
        for ruim in [
            Tarefa {
                hora: 24,
                ..tarefa(0, 0, Dias::Todos)
            },
            Tarefa {
                minuto: 60,
                ..tarefa(0, 0, Dias::Todos)
            },
            Tarefa {
                nome: String::new(),
                ..tarefa(0, 0, Dias::Todos)
            },
            Tarefa {
                nome: "x".repeat(41),
                ..tarefa(0, 0, Dias::Todos)
            },
            tarefa(0, 0, Dias::Escolhidos { dias: vec![] }),
            tarefa(0, 0, Dias::Escolhidos { dias: vec![7] }),
        ] {
            assert!(validar(&ruim).is_err(), "aceitou {ruim:?}");
        }
    }

    #[test]
    fn seguranca_comando_e_mensagem_maliciosos() {
        use crate::servidor::maliciosas::maliciosas;
        for comando in maliciosas("comandos") {
            let t = Tarefa {
                tipo: TipoTarefa::Comando {
                    comando: comando.clone(),
                },
                ..tarefa(0, 0, Dias::Todos)
            };
            assert!(validar(&t).is_err(), "aceitou o comando {comando:?}");
        }
        for texto in maliciosas("textoServidor") {
            let t = Tarefa {
                tipo: TipoTarefa::Mensagem {
                    texto: texto.clone(),
                },
                ..tarefa(0, 0, Dias::Todos)
            };
            if let Ok(v) = validar(&t) {
                let TipoTarefa::Mensagem { texto } = v.tipo else {
                    unreachable!()
                };
                assert!(
                    !texto.chars().any(|c| c.is_control() || c == '§'),
                    "deixou passar {texto:?}"
                );
            }
        }
        for texto in ["oi\nop Intruso", "a\rb", "§kx", "\u{202e}abc"] {
            let t = Tarefa {
                tipo: TipoTarefa::Mensagem {
                    texto: texto.into(),
                },
                ..tarefa(0, 0, Dias::Todos)
            };
            assert!(validar(&t).is_err(), "aceitou {texto:?}");
        }
    }

    #[test]
    fn json_do_front() {
        let json = serde_json::json!({
            "id": 0, "nome": "Lembrete", "tipo": "mensagem", "texto": "Raid em 30 min!",
            "hora": 20, "minuto": 0, "dias": {"modo": "escolhidos", "dias": [6]},
            "avisar": false, "pularComJogadores": false, "ativa": true
        });
        let t: Tarefa = serde_json::from_value(json.clone()).unwrap();
        assert_eq!(
            t.tipo,
            TipoTarefa::Mensagem {
                texto: "Raid em 30 min!".into()
            }
        );
        assert_eq!(serde_json::to_value(&t).unwrap(), json);
        let ruim = serde_json::json!({"id": 0, "nome": "x", "tipo": "apagarMundo",
            "hora": 1, "minuto": 0, "dias": {"modo": "todos"}, "avisar": false,
            "pularComJogadores": false, "ativa": true});
        assert!(serde_json::from_value::<Tarefa>(ruim).is_err());
    }

    #[test]
    fn grava_le_e_numera_as_tarefas() {
        let pasta = pasta("grava");
        let mut agenda = ler(&pasta).unwrap();
        assert!(agenda.tarefas.is_empty());
        let nova = salvar_na(
            &mut agenda,
            Tarefa {
                id: 0,
                ..tarefa(6, 0, Dias::Todos)
            },
        )
        .unwrap();
        assert_eq!(nova.id, 1);
        let outra = salvar_na(
            &mut agenda,
            Tarefa {
                id: 0,
                ..tarefa(7, 0, Dias::Uteis)
            },
        )
        .unwrap();
        assert_eq!(outra.id, 2);
        salvar_na(
            &mut agenda,
            Tarefa {
                ativa: false,
                ..nova.clone()
            },
        )
        .unwrap();
        assert!(salvar_na(&mut agenda, Tarefa { id: 99, ..nova }).is_err());
        gravar(&pasta, &agenda).unwrap();
        assert_eq!(ler(&pasta).unwrap(), agenda);
        fs::remove_dir_all(pasta).unwrap();
    }

    #[test]
    fn limite_de_tarefas() {
        let mut agenda = Agenda::default();
        for _ in 0..MAXIMO_TAREFAS {
            salvar_na(
                &mut agenda,
                Tarefa {
                    id: 0,
                    ..tarefa(6, 0, Dias::Todos)
                },
            )
            .unwrap();
        }
        assert!(
            salvar_na(
                &mut agenda,
                Tarefa {
                    id: 0,
                    ..tarefa(6, 0, Dias::Todos)
                }
            )
            .is_err()
        );
    }

    #[test]
    fn arquivo_corrompido_e_erro_e_tarefa_invalida_e_pulada() {
        let pasta = pasta("corrompido");
        fs::write(pasta.join(ARQUIVO_TAREFAS), "{").unwrap();
        assert!(ler(&pasta).is_err());
        let json = serde_json::json!({"tarefas": [
            {"id": 1, "nome": "Boa", "tipo": "backup", "hora": 3, "minuto": 0,
             "dias": {"modo": "todos"}, "avisar": false, "pularComJogadores": false, "ativa": true},
            {"id": 2, "nome": "Ruim", "tipo": "comando", "comando": "say oi\nop x", "hora": 3,
             "minuto": 0, "dias": {"modo": "todos"}, "avisar": false,
             "pularComJogadores": false, "ativa": true},
            {"id": 3, "nome": "Hora", "tipo": "backup", "hora": 30, "minuto": 0,
             "dias": {"modo": "todos"}, "avisar": false, "pularComJogadores": false, "ativa": true}
        ]});
        fs::write(pasta.join(ARQUIVO_TAREFAS), json.to_string()).unwrap();
        let agenda = ler(&pasta).unwrap();
        assert_eq!(agenda.tarefas.iter().map(|t| t.id).collect::<Vec<_>>(), [1]);
        fs::remove_dir_all(pasta).unwrap();
    }

    #[test]
    fn historico_de_execucoes() {
        let pasta = pasta("execucoes");
        assert!(ler_execucoes(&pasta, 10).is_empty());
        for i in 0..3 {
            registrar_execucao(
                &pasta,
                &Execucao {
                    quando: formatar(em(2026, 12, 14, 6, i)),
                    tarefa: 1,
                    nome: "Reinício".into(),
                    resultado: ResultadoExecucao::Concluida,
                    detalhe: String::new(),
                },
            )
            .unwrap();
        }
        fs::OpenOptions::new()
            .append(true)
            .open(pasta.join(ARQUIVO_EXECUCOES))
            .unwrap()
            .write_all(b"lixo\n")
            .unwrap();
        let lidas = ler_execucoes(&pasta, 2);
        assert_eq!(
            lidas.iter().map(|e| e.quando.as_str()).collect::<Vec<_>>(),
            ["2026-12-14T06:02", "2026-12-14T06:01"]
        );
        fs::remove_dir_all(pasta).unwrap();
    }

    #[test]
    fn historico_de_execucoes_e_cortado() {
        let pasta = pasta("corte");
        for i in 0..=(MAXIMO_EXECUCOES * 2) {
            registrar_execucao(
                &pasta,
                &Execucao {
                    quando: format!("{i}"),
                    tarefa: 1,
                    nome: "x".into(),
                    resultado: ResultadoExecucao::Pulada,
                    detalhe: String::new(),
                },
            )
            .unwrap();
        }
        let todas = ler_execucoes(&pasta, usize::MAX);
        assert_eq!(todas.len(), MAXIMO_EXECUCOES);
        assert_eq!(todas[0].quando, format!("{}", MAXIMO_EXECUCOES * 2));
        fs::remove_dir_all(pasta).unwrap();
    }
}
