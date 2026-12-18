//! Jogadores online, sem Tauri: entradas e saídas pelo log, a resposta do `list` para saber quem
//! já estava, e a dimensão e o ping lidos a cada 30 s (spike #31, `docs/spike-servidor-real.md`).
//!
//! Todo nome passa pela regra do Minecraft (`NomeJogador`) antes de entrar na lista, então uma
//! linha de chat (`<nome> … joined the game`) ou um `say` não põe ninguém online.

use std::collections::BTreeMap;

use serde::Serialize;

use crate::servidor::log::{Evento, interpretar};
use crate::servidor::validacao::NomeJogador;

/// Dimensão e ping são consultados a cada 30 s, e só com alguém online.
pub const INTERVALO_CONSULTA_S: u64 = 30;

/// Dimensão do jogador. Dimensões de mods ficam sem valor.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize)]
pub enum Dimensao {
    Overworld,
    Nether,
    End,
}

/// Time Pokémon do último salvamento: quantos e o de maior nível.
#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
pub struct TimePokemon {
    pub quantidade: u32,
    pub destaque: Option<String>,
}

/// Um jogador online, no formato `Jogador` do front.
#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct JogadorOnline {
    pub nome: String,
    /// Minutos desde que entrou (ou desde que o painel viu que ele estava online).
    pub sessao_min: u64,
    pub dimensao: Option<Dimensao>,
    /// Sempre vazio: o spike mostrou que o bioma não dá para ler pelo console.
    pub bioma: Option<String>,
    pub time: Option<TimePokemon>,
    pub ping_ms: Option<u32>,
}

#[derive(Debug, Clone)]
struct Sessao {
    nome: String,
    desde: u64,
    dimensao: Option<Dimensao>,
    ping_ms: Option<u32>,
    time: Option<TimePokemon>,
}

/// O que uma linha do log mudou na lista.
#[derive(Debug, Clone, PartialEq, Eq)]
pub enum Mudanca {
    Entrou(String),
    Saiu(String),
    Zerou,
}

/// Quem está online agora, com o pico do dia.
#[derive(Debug, Default)]
pub struct Rastreio {
    /// Chave em minúsculas: o Minecraft não diferencia maiúsculas nos nomes.
    sessoes: BTreeMap<String, Sessao>,
    /// Dia (contado desde 1970) e o maior número de jogadores nele.
    pico: Option<(i64, u32)>,
    ultima_consulta: Option<u64>,
    sincronizado: bool,
    maximo: Option<u32>,
}

fn chave(nome: &str) -> String {
    nome.to_ascii_lowercase()
}

impl Rastreio {
    fn marcar_pico(&mut self, dia: i64) {
        let agora = u32::try_from(self.sessoes.len()).unwrap_or(u32::MAX);
        self.pico = match self.pico {
            Some((d, pico)) if d == dia => Some((d, pico.max(agora))),
            _ => Some((dia, agora)),
        };
    }

    /// Põe o jogador na lista; `false` se ele já estava.
    pub fn entrou(&mut self, nome: &NomeJogador, agora: u64, dia: i64) -> bool {
        let chave = chave(nome.as_str());
        if self.sessoes.contains_key(&chave) {
            return false;
        }
        self.sessoes.insert(
            chave,
            Sessao {
                nome: nome.as_str().to_string(),
                desde: agora,
                dimensao: None,
                ping_ms: None,
                time: None,
            },
        );
        self.marcar_pico(dia);
        true
    }

    /// Tira o jogador da lista; `false` se ele não estava.
    pub fn saiu(&mut self, nome: &NomeJogador) -> bool {
        self.sessoes.remove(&chave(nome.as_str())).is_some()
    }

    /// Servidor reiniciou, parou ou travou: ninguém online, e o próximo `list` vale de novo.
    pub fn zerar(&mut self) -> bool {
        self.sincronizado = false;
        self.ultima_consulta = None;
        let tinha = !self.sessoes.is_empty();
        self.sessoes.clear();
        tinha
    }

    /// Lê uma linha do log e muda a lista se for entrada, saída, servidor pronto ou parando.
    pub fn ver_linha(&mut self, linha: &str, agora: u64, dia: i64) -> Option<Mudanca> {
        match interpretar(linha)? {
            Evento::Entrou(nome) => {
                let nome = NomeJogador::novo(&nome).ok()?;
                self.entrou(&nome, agora, dia)
                    .then(|| Mudanca::Entrou(nome.as_str().to_string()))
            }
            Evento::Saiu(nome) => {
                let nome = NomeJogador::novo(&nome).ok()?;
                self.saiu(&nome)
                    .then(|| Mudanca::Saiu(nome.as_str().to_string()))
            }
            Evento::Pronto | Evento::Parando => self.zerar().then_some(Mudanca::Zerou),
        }
    }

    /// A lista passa a ser a do `list`: quem já estava guarda o tempo de sessão, quem não estava
    /// entra agora. Devolve os nomes novos.
    pub fn sincronizar(
        &mut self,
        nomes: &[NomeJogador],
        maximo: u32,
        agora: u64,
        dia: i64,
    ) -> Vec<String> {
        let chaves: Vec<String> = nomes.iter().map(|n| chave(n.as_str())).collect();
        self.sessoes.retain(|c, _| chaves.contains(c));
        let novos = nomes
            .iter()
            .filter(|n| self.entrou(n, agora, dia))
            .map(|n| n.as_str().to_string())
            .collect();
        self.marcar_pico(dia);
        self.sincronizado = true;
        self.maximo = Some(maximo);
        novos
    }

    /// Ainda falta o `list` desde que o servidor ligou (ou desde que o painel abriu).
    pub fn precisa_sincronizar(&self) -> bool {
        !self.sincronizado
    }

    /// Hora da consulta de dimensão e ping: com alguém online e 30 s depois da última.
    pub fn hora_de_consultar(&mut self, agora: u64) -> bool {
        if self.sessoes.is_empty() {
            return false;
        }
        if self
            .ultima_consulta
            .is_some_and(|t| agora.saturating_sub(t) < INTERVALO_CONSULTA_S)
        {
            return false;
        }
        self.ultima_consulta = Some(agora);
        true
    }

    pub fn nomes(&self) -> Vec<NomeJogador> {
        self.sessoes
            .values()
            .filter_map(|s| NomeJogador::novo(&s.nome).ok())
            .collect()
    }

    /// Guarda a dimensão e o ping lidos agora.
    pub fn atualizar(&mut self, nome: &str, dimensao: Option<Dimensao>, ping_ms: Option<u32>) {
        if let Some(s) = self.sessoes.get_mut(&chave(nome)) {
            s.dimensao = dimensao;
            s.ping_ms = ping_ms;
        }
    }

    pub fn definir_time(&mut self, nome: &str, time: Option<TimePokemon>) {
        if let Some(s) = self.sessoes.get_mut(&chave(nome)) {
            s.time = time;
        }
    }

    /// A lista para a tela, por ordem de chegada.
    pub fn lista(&self, agora: u64) -> Vec<JogadorOnline> {
        let mut sessoes: Vec<&Sessao> = self.sessoes.values().collect();
        sessoes.sort_by(|a, b| a.desde.cmp(&b.desde).then_with(|| a.nome.cmp(&b.nome)));
        sessoes
            .into_iter()
            .map(|s| JogadorOnline {
                nome: s.nome.clone(),
                sessao_min: agora.saturating_sub(s.desde) / 60,
                dimensao: s.dimensao,
                bioma: None,
                time: s.time.clone(),
                ping_ms: s.ping_ms,
            })
            .collect()
    }

    /// Maior número de jogadores online no dia.
    pub fn pico_do_dia(&self, dia: i64) -> u32 {
        match self.pico {
            Some((d, pico)) if d == dia => pico,
            _ => u32::try_from(self.sessoes.len()).unwrap_or(u32::MAX),
        }
    }

    /// Vagas do servidor, pelo último `list`.
    pub fn maximo(&self) -> Option<u32> {
        self.maximo
    }
}

/// Mensagem da linha, sem o prefixo `[hora] [thread/NÍVEL]: ` (a resposta do RCON vem sem ele).
fn mensagem(linha: &str) -> &str {
    linha.split_once("]: ").map_or(linha, |(_, m)| m).trim()
}

/// Lê a resposta do `list`: `There are 2 of a max of 20 players online: Fulano1, Visitante`.
/// Nomes fora da regra do Minecraft ficam de fora.
pub fn ler_list(linhas: &[String]) -> Option<(Vec<NomeJogador>, u32)> {
    linhas.iter().find_map(|linha| {
        let resto = mensagem(linha).strip_prefix("There are ")?;
        let (contagem, nomes) = resto.split_once(" players online:")?;
        let (_, maximo) = contagem.split_once(" of a max of ")?;
        let maximo = maximo.trim().parse().ok()?;
        let nomes = nomes
            .split(',')
            .map(str::trim)
            .filter(|n| !n.is_empty())
            .filter_map(|n| NomeJogador::novo(n).ok())
            .collect();
        Some((nomes, maximo))
    })
}

/// Resposta de `data get entity <nome> Dimension`:
/// `<nome> has the following entity data: "minecraft:overworld"`. `Some(None)` é uma dimensão
/// de mod; `None`, nenhuma resposta (o jogador saiu, por exemplo).
pub fn ler_dimensao(linhas: &[String], nome: &str) -> Option<Option<Dimensao>> {
    linhas.iter().find_map(|linha| {
        let m = mensagem(linha);
        let (quem, dado) = m.split_once(" has the following entity data: ")?;
        if !quem.eq_ignore_ascii_case(nome) {
            return None;
        }
        Some(match dado.trim().trim_matches('"') {
            "minecraft:overworld" => Some(Dimensao::Overworld),
            "minecraft:the_nether" => Some(Dimensao::Nether),
            "minecraft:the_end" => Some(Dimensao::End),
            _ => None,
        })
    })
}

/// Mensagem sem a marca do Spark na frente (`[⚡] `).
fn sem_marca_do_spark(m: &str) -> &str {
    m.split_once("] ")
        .filter(|(marca, _)| {
            marca.starts_with('[') && !marca[1..].chars().any(char::is_alphanumeric)
        })
        .map_or(m, |(_, resto)| resto)
}

/// Resposta de `spark ping --player <nome>`: `Player <nome> has 18 ms ping.` (com ou sem a marca
/// do Spark na frente).
pub fn ler_ping(linhas: &[String], nome: &str) -> Option<u32> {
    linhas.iter().find_map(|linha| {
        let resto = sem_marca_do_spark(mensagem(linha)).strip_prefix("Player ")?;
        let (quem, resto) = resto.split_once(" has ")?;
        if !quem.eq_ignore_ascii_case(nome) {
            return None;
        }
        resto.strip_suffix(" ms ping.")?.trim().parse().ok()
    })
}

/// Linhas das respostas das consultas automáticas, que ficam fora do console da tela. O
/// `latest.log` do servidor continua com elas. Chat (`<nome> …`), `say` e `/me` nunca somem.
pub fn eh_resposta_da_consulta(linha: &str) -> bool {
    let m = sem_marca_do_spark(mensagem(linha));
    if m.starts_with(['<', '[', '*']) {
        return false;
    }
    m.contains(" has the following entity data: ")
        || (m.starts_with("Player ") && m.ends_with(" ms ping."))
        || (m.starts_with("There are ") && m.contains(" players online:"))
        || m == "No entity was found"
}

/// UUID do jogador no log do login: `UUID of player Fulano1 is 0123…`. O UUID é usado só para
/// achar o arquivo do time.
pub fn uuid_da_linha(linha: &str) -> Option<(NomeJogador, String)> {
    let resto = mensagem(linha).strip_prefix("UUID of player ")?;
    let (nome, uuid) = resto.split_once(" is ")?;
    let nome = NomeJogador::novo(nome).ok()?;
    let uuid = uuid.trim().to_ascii_lowercase();
    uuid_valido(&uuid).then_some((nome, uuid))
}

/// UUID no formato `8-4-4-4-12` em hexadecimal minúsculo: nada que mude de pasta.
pub fn uuid_valido(uuid: &str) -> bool {
    let partes: Vec<&str> = uuid.split('-').collect();
    partes.len() == 5
        && partes
            .iter()
            .zip([8, 4, 4, 4, 12])
            .all(|(p, n)| p.len() == n && p.bytes().all(|b| matches!(b, b'0'..=b'9' | b'a'..=b'f')))
}

#[cfg(test)]
mod testes {
    use super::*;
    use crate::servidor::maliciosas::maliciosas;

    const DIA: i64 = 20_000;

    fn nome(n: &str) -> NomeJogador {
        NomeJogador::novo(n).unwrap()
    }

    fn linhas(texto: &[&str]) -> Vec<String> {
        texto.iter().map(|l| (*l).to_string()).collect()
    }

    fn entrou(n: &str) -> String {
        format!("[20:15:01] [Server thread/INFO]: {n} joined the game")
    }

    fn saiu(n: &str) -> String {
        format!("[20:15:01] [Server thread/INFO]: {n} left the game")
    }

    fn nomes(r: &Rastreio) -> Vec<String> {
        r.lista(0).into_iter().map(|j| j.nome).collect()
    }

    #[test]
    fn sequencia_de_entradas_e_saidas() {
        let mut r = Rastreio::default();
        assert_eq!(
            r.ver_linha(&entrou("Fulano1"), 100, DIA),
            Some(Mudanca::Entrou("Fulano1".into()))
        );
        assert_eq!(
            r.ver_linha(&entrou("Visitante"), 160, DIA),
            Some(Mudanca::Entrou("Visitante".into()))
        );
        // Entrar de novo sem sair não duplica.
        assert_eq!(r.ver_linha(&entrou("fulano1"), 170, DIA), None);
        assert_eq!(nomes(&r), ["Fulano1", "Visitante"]);
        assert_eq!(
            r.ver_linha(&saiu("Fulano1"), 400, DIA),
            Some(Mudanca::Saiu("Fulano1".into()))
        );
        assert_eq!(r.ver_linha(&saiu("Fulano1"), 401, DIA), None);
        assert_eq!(r.ver_linha(&saiu("Ninguem"), 401, DIA), None);
        let lista = r.lista(160 + 5 * 60 + 59);
        assert_eq!(lista.len(), 1);
        assert_eq!(lista[0].nome, "Visitante");
        assert_eq!(lista[0].sessao_min, 5);
        assert_eq!(lista[0].bioma, None);
        assert_eq!(r.pico_do_dia(DIA), 2);
    }

    #[test]
    fn reinicio_do_servidor_zera_a_lista() {
        let mut r = Rastreio::default();
        r.ver_linha(&entrou("Fulano1"), 0, DIA);
        r.sincronizar(&[nome("Fulano1")], 20, 0, DIA);
        assert!(!r.precisa_sincronizar());
        let pronto = "[20:15:01] [Server thread/INFO]: Done (12.345s)! For help, type \"help\"";
        assert_eq!(r.ver_linha(pronto, 10, DIA), Some(Mudanca::Zerou));
        assert!(nomes(&r).is_empty());
        assert!(r.precisa_sincronizar());
        r.ver_linha(&entrou("Fulano1"), 20, DIA);
        let parando = "[20:15:01] [Server thread/INFO]: Stopping server";
        assert_eq!(r.ver_linha(parando, 30, DIA), Some(Mudanca::Zerou));
        assert_eq!(r.ver_linha(parando, 31, DIA), None);
        assert!(!r.zerar());
    }

    #[test]
    fn list_ao_conectar_guarda_quem_ja_estava() {
        let mut r = Rastreio::default();
        r.ver_linha(&entrou("Fulano1"), 100, DIA);
        let resposta = linhas(&[
            "[20:15:01] [Server thread/INFO]: There are 2 of a max of 20 players online: Visitante, Fulano1",
        ]);
        let (lidos, maximo) = ler_list(&resposta).unwrap();
        assert_eq!(maximo, 20);
        let novos = r.sincronizar(&lidos, maximo, 500, DIA);
        assert_eq!(novos, ["Visitante"]);
        // Quem já estava mantém a hora de entrada; quem saiu sem o painel ver sai da lista.
        let lista = r.lista(500 + 60);
        assert_eq!(lista[0].nome, "Fulano1");
        assert_eq!(lista[0].sessao_min, 7);
        assert_eq!(lista[1].sessao_min, 1);
        assert_eq!(r.maximo(), Some(20));
        r.sincronizar(&[nome("Visitante")], 20, 600, DIA);
        assert_eq!(nomes(&r), ["Visitante"]);
        // Ninguém online.
        let vazio = linhas(&["There are 0 of a max of 20 players online: "]);
        let (lidos, _) = ler_list(&vazio).unwrap();
        assert!(lidos.is_empty());
        assert_eq!(ler_list(&linhas(&["Unknown command"])), None);
    }

    #[test]
    fn intervalo_de_30_s_e_pausa_sem_ninguem_online() {
        let mut r = Rastreio::default();
        assert!(!r.hora_de_consultar(0), "sem ninguém online não consulta");
        r.ver_linha(&entrou("Fulano1"), 0, DIA);
        assert!(r.hora_de_consultar(0));
        assert!(!r.hora_de_consultar(29));
        assert!(r.hora_de_consultar(30));
        assert!(!r.hora_de_consultar(45));
        r.ver_linha(&saiu("Fulano1"), 50, DIA);
        assert!(!r.hora_de_consultar(100));
        r.ver_linha(&entrou("Fulano1"), 101, DIA);
        assert!(r.hora_de_consultar(101));
        r.zerar();
        r.ver_linha(&entrou("Fulano1"), 102, DIA);
        assert!(r.hora_de_consultar(102), "o reinício recomeça o intervalo");
    }

    #[test]
    fn dimensao_e_ping() {
        let resposta = linhas(&[
            "[20:15:01] [Server thread/INFO]: Fulano1 has the following entity data: \"minecraft:the_nether\"",
            "[20:15:01] [Server thread/INFO]: [⚡] Player Fulano1 has 18 ms ping.",
        ]);
        assert_eq!(
            ler_dimensao(&resposta, "fulano1"),
            Some(Some(Dimensao::Nether))
        );
        assert_eq!(ler_ping(&resposta, "Fulano1"), Some(18));
        assert_eq!(ler_dimensao(&resposta, "Visitante"), None);
        assert_eq!(ler_ping(&resposta, "Visitante"), None);
        let outras = linhas(&[
            "Fulano1 has the following entity data: \"minecraft:overworld\"",
            "Visitante has the following entity data: \"minecraft:the_end\"",
            "Outro1 has the following entity data: \"twilightforest:twilight_forest\"",
            "Player Visitante has 120 ms ping.",
        ]);
        assert_eq!(
            ler_dimensao(&outras, "Fulano1"),
            Some(Some(Dimensao::Overworld))
        );
        assert_eq!(
            ler_dimensao(&outras, "Visitante"),
            Some(Some(Dimensao::End))
        );
        assert_eq!(ler_dimensao(&outras, "Outro1"), Some(None));
        assert_eq!(ler_ping(&outras, "Visitante"), Some(120));

        let mut r = Rastreio::default();
        r.ver_linha(&entrou("Fulano1"), 0, DIA);
        r.atualizar("FULANO1", Some(Dimensao::Nether), Some(18));
        r.definir_time(
            "Fulano1",
            Some(TimePokemon {
                quantidade: 3,
                destaque: Some("Corviknight nv. 42".into()),
            }),
        );
        r.atualizar("Ninguem", Some(Dimensao::End), None);
        let j = &r.lista(0)[0];
        assert_eq!(j.dimensao, Some(Dimensao::Nether));
        assert_eq!(j.ping_ms, Some(18));
        assert_eq!(j.time.as_ref().unwrap().quantidade, 3);
        let json = serde_json::to_value(j).unwrap();
        assert_eq!(json["sessaoMin"], 0);
        assert_eq!(json["dimensao"], "Nether");
        assert_eq!(json["pingMs"], 18);
        assert_eq!(json["bioma"], serde_json::Value::Null);
        assert_eq!(json["time"]["destaque"], "Corviknight nv. 42");
    }

    #[test]
    fn respostas_escondidas_do_console() {
        for linha in [
            "[1] [Server thread/INFO]: Fulano1 has the following entity data: \"minecraft:overworld\"",
            "[1] [Server thread/INFO]: Player Fulano1 has 18 ms ping.",
            "[1] [Server thread/INFO]: [⚡] Player Fulano1 has 18 ms ping.",
            "[1] [Server thread/INFO]: There are 1 of a max of 20 players online: Fulano1",
            "[1] [Server thread/INFO]: No entity was found",
        ] {
            assert!(eh_resposta_da_consulta(linha), "{linha}");
        }
        for linha in [
            "[1] [Server thread/INFO]: <Fulano1> Player Fulano1 has 18 ms ping.",
            "[1] [Server thread/INFO]: <Fulano1> oi",
            "[1] [Server thread/INFO]: Fulano1 joined the game",
            "[1] [Server thread/INFO]: [Textile Backup] Done!",
        ] {
            assert!(!eh_resposta_da_consulta(linha), "{linha}");
        }
    }

    #[test]
    fn uuid_do_login() {
        let linha = "[20:15:00] [User Authenticator #1/INFO]: UUID of player Fulano1 is 0123ABCD-0000-4000-8000-00000000abcd";
        let (n, uuid) = uuid_da_linha(linha).unwrap();
        assert_eq!(n.as_str(), "Fulano1");
        assert_eq!(uuid, "0123abcd-0000-4000-8000-00000000abcd");
        for ruim in [
            "UUID of player Fulano1 is ../../etc/passwd",
            "UUID of player Fulano1 is 0123abcd-0000-4000-8000-00000000abcdx",
            "UUID of player Fulano1 is 0123abcd/0000-4000-8000-00000000abcd",
            "UUID of player Fu lano is 0123abcd-0000-4000-8000-00000000abcd",
            "<Fulano1> UUID of player Fulano1 is 0123abcd-0000-4000-8000-00000000abcd",
        ] {
            assert_eq!(uuid_da_linha(ruim), None, "{ruim}");
        }
    }

    #[test]
    fn seguranca_nomes_fora_da_regra_nao_entram() {
        let mut r = Rastreio::default();
        for ruim in maliciosas("nomesJogador") {
            // O log não guarda espaço nas pontas da mensagem: " Fulano1" é o Fulano1.
            if NomeJogador::novo(ruim.trim()).is_ok() {
                continue;
            }
            assert_eq!(r.ver_linha(&entrou(&ruim), 0, DIA), None, "{ruim:?}");
        }
        // Chat, say e /me imitando a entrada.
        for linha in [
            "[1] [Server thread/INFO]: <Fulano1> Visitante joined the game",
            "[1] [Server thread/INFO]: [Server] Visitante joined the game",
            "[1] [Server thread/INFO]: * Fulano1 joined the game",
        ] {
            assert_eq!(r.ver_linha(linha, 0, DIA), None, "{linha}");
        }
        assert!(nomes(&r).is_empty());
        let resposta = vec![format!(
            "There are 3 of a max of 20 players online: Fulano1, {}, a b",
            maliciosas("nomesJogador").join(", ")
        )];
        let (lidos, _) = ler_list(&resposta).unwrap();
        assert!(lidos.iter().all(|n| NomeJogador::novo(n.as_str()).is_ok()));
        assert!(lidos.iter().any(|n| n.as_str() == "Fulano1"));
    }

    #[test]
    fn pico_do_dia_recomeca_no_dia_seguinte() {
        let mut r = Rastreio::default();
        r.ver_linha(&entrou("Fulano1"), 0, DIA);
        r.ver_linha(&entrou("Visitante"), 0, DIA);
        r.ver_linha(&saiu("Visitante"), 0, DIA);
        assert_eq!(r.pico_do_dia(DIA), 2);
        assert_eq!(r.pico_do_dia(DIA + 1), 1);
        r.ver_linha(&entrou("Outro1"), 0, DIA + 1);
        assert_eq!(r.pico_do_dia(DIA + 1), 2);
    }
}
