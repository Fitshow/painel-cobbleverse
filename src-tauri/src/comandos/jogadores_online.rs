//! Jogadores online (#32): o rastreio ouve o log (entradas, saídas, UUID do login), faz o `list`
//! ao ligar ou ao abrir o painel com o servidor já ligado, e a cada 30 s, só com alguém online e
//! só com o servidor iniciado pelo painel, lê a dimensão e o ping. As respostas dessas consultas
//! ficam fora do console da tela. O time vem do arquivo do Cobblemon, quando o jogador entra e
//! quando a tela pede a lista.
//!
//! Comando `jogadores_online` (V) e evento `jogadores://mudou` (lista no formato `Jogador`).

use std::collections::HashMap;
use std::path::{Path, PathBuf};
use std::sync::{Arc, Mutex, MutexGuard};
use std::thread;
use std::time::{Duration, SystemTime, UNIX_EPOCH};

use chrono::{Datelike, Local};
use serde::Serialize;
use tauri::{AppHandle, Emitter, Manager, State};

use crate::comandos::config::{arquivo, obter_em};
use crate::comandos::console::enviar_com;
use crate::comandos::servidor::mundo_e_porta;
use crate::comandos::sessoes::Sessoes;
use crate::seguranca::nivel;
use crate::servidor::comando::Comando;
use crate::servidor::jogadores_online::{
    JogadorOnline, Mudanca, Rastreio, eh_resposta_da_consulta, ler_dimensao, ler_list, ler_ping,
    uuid_da_linha,
};
use crate::servidor::processo::{Estado, Gerenciador, ja_rodando};
use crate::servidor::time_pokemon::{ler_time, uuid_no_usercache};
use crate::servidor::validacao::NomeJogador;

/// Passo da thread; o `list` e as consultas têm os próprios intervalos.
const PASSO: Duration = Duration::from_secs(5);
/// Tentativas de `list` enquanto ele não deu certo (servidor desligado, RCON fechado).
const INTERVALO_LIST_S: u64 = 30;
const ESPERA_RESPOSTA: Duration = Duration::from_secs(2);
const SILENCIO_RESPOSTA: Duration = Duration::from_millis(150);

/// O servidor, para o rastreio. O de verdade usa o processo do painel e o RCON; os testes usam
/// um falso.
pub trait Servidor: Send + Sync {
    /// Servidor iniciado pelo painel e Online: as consultas de 30 s só rodam assim.
    fn online_pelo_painel(&self) -> bool;
    /// Envia um comando pelo processo do painel, com a resposta fora do console.
    fn consultar(&self, comando: &Comando) -> Result<Vec<String>, String>;
    /// `list` de um servidor ligado fora do painel, pelo RCON (se estiver ligado).
    fn list_externo(&self) -> Option<Vec<String>>;
    /// Pasta do mundo, para o arquivo do time.
    fn mundo(&self) -> Option<PathBuf>;
    /// UUID pelo `usercache.json`, quando o log do login não foi visto.
    fn uuid_no_cache(&self, nome: &str) -> Option<String>;
}

/// O que a tela recebe de `jogadores_online`.
#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ResumoOnline {
    pub jogadores: Vec<JogadorOnline>,
    /// Vagas do servidor, pelo último `list`.
    pub maximo: Option<u32>,
    pub pico_hoje: u32,
}

type Avisar = Box<dyn Fn(Vec<JogadorOnline>) + Send + Sync>;

pub struct Online {
    rastreio: Mutex<Rastreio>,
    /// Nome em minúsculas para o UUID visto no log do login.
    uuids: Mutex<HashMap<String, String>>,
    ultima_tentativa_list: Mutex<Option<u64>>,
    servidor: Box<dyn Servidor>,
    avisar: Avisar,
}

fn travar<T>(m: &Mutex<T>) -> MutexGuard<'_, T> {
    m.lock().unwrap_or_else(|e| e.into_inner())
}

pub fn agora() -> u64 {
    SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .map_or(0, |d| d.as_secs())
}

/// Dia local de hoje, para o pico do dia.
pub fn hoje() -> i64 {
    i64::from(Local::now().date_naive().num_days_from_ce())
}

impl Online {
    pub fn novo(servidor: Box<dyn Servidor>, avisar: Avisar) -> Self {
        Self {
            rastreio: Mutex::default(),
            uuids: Mutex::default(),
            ultima_tentativa_list: Mutex::default(),
            servidor,
            avisar,
        }
    }

    fn avisar_lista(&self, agora: u64) {
        let lista = travar(&self.rastreio).lista(agora);
        (self.avisar)(lista);
    }

    /// Lê o time do último salvamento de um jogador.
    fn ler_time_de(&self, nome: &str) {
        let uuid = travar(&self.uuids)
            .get(&nome.to_ascii_lowercase())
            .cloned()
            .or_else(|| self.servidor.uuid_no_cache(nome));
        let time = match (uuid, self.servidor.mundo()) {
            (Some(uuid), Some(mundo)) => ler_time(&mundo, &uuid).ok().flatten(),
            _ => None,
        };
        travar(&self.rastreio).definir_time(nome, time);
    }

    /// Cada linha do log (da saída do processo ou do `latest.log`).
    pub fn ver_linha(&self, linha: &str, agora: u64, dia: i64) {
        if let Some((nome, uuid)) = uuid_da_linha(linha) {
            travar(&self.uuids).insert(nome.as_str().to_ascii_lowercase(), uuid);
            return;
        }
        let mudanca = travar(&self.rastreio).ver_linha(linha, agora, dia);
        match mudanca {
            None => return,
            Some(Mudanca::Entrou(nome)) => self.ler_time_de(&nome),
            Some(Mudanca::Saiu(_)) => {}
            Some(Mudanca::Zerou) => *travar(&self.ultima_tentativa_list) = None,
        }
        self.avisar_lista(agora);
    }

    /// Servidor parou ou travou: ninguém online.
    pub fn ao_mudar_estado(&self, estado: Estado, agora: u64) {
        if matches!(estado, Estado::Desligado | Estado::Travou) {
            *travar(&self.ultima_tentativa_list) = None;
            if travar(&self.rastreio).zerar() {
                self.avisar_lista(agora);
            }
        }
    }

    /// `list` enquanto ele não deu certo desde que o servidor ligou: a lista passa a bater
    /// com a do servidor.
    fn sincronizar(&self, agora: u64, dia: i64) {
        if !travar(&self.rastreio).precisa_sincronizar() {
            return;
        }
        {
            let mut ultima = travar(&self.ultima_tentativa_list);
            if ultima.is_some_and(|t| agora.saturating_sub(t) < INTERVALO_LIST_S) {
                return;
            }
            *ultima = Some(agora);
        }
        let linhas = if self.servidor.online_pelo_painel() {
            Comando::livre("list")
                .and_then(|c| self.servidor.consultar(&c))
                .ok()
        } else {
            self.servidor.list_externo()
        };
        let Some((nomes, maximo)) = linhas.as_deref().and_then(ler_list) else {
            return;
        };
        let novos = travar(&self.rastreio).sincronizar(&nomes, maximo, agora, dia);
        for nome in &novos {
            self.ler_time_de(nome);
        }
        self.avisar_lista(agora);
    }

    /// Dimensão e ping de cada um, a cada 30 s, só pelo painel e só com alguém online.
    fn consultar(&self, agora: u64) {
        if !self.servidor.online_pelo_painel() || !travar(&self.rastreio).hora_de_consultar(agora) {
            return;
        }
        let nomes = travar(&self.rastreio).nomes();
        for nome in nomes {
            let dimensao = consulta(&format!("data get entity {nome} Dimension"))
                .and_then(|c| self.servidor.consultar(&c).ok())
                .and_then(|l| ler_dimensao(&l, nome.as_str()))
                .flatten();
            let ping = consulta(&format!("spark ping --player {nome}"))
                .and_then(|c| self.servidor.consultar(&c).ok())
                .and_then(|l| ler_ping(&l, nome.as_str()));
            travar(&self.rastreio).atualizar(nome.as_str(), dimensao, ping);
        }
        self.avisar_lista(agora);
    }

    /// Um passo da thread.
    pub fn passo(&self, agora: u64, dia: i64) {
        self.sincronizar(agora, dia);
        self.consultar(agora);
    }

    /// Quem está online agora, em minúsculas (para o histórico de sessões).
    pub fn nomes_online(&self) -> std::collections::BTreeSet<String> {
        travar(&self.rastreio)
            .nomes()
            .iter()
            .map(|n| n.as_str().to_ascii_lowercase())
            .collect()
    }

    /// Lista para a tela. Relê o time de todos, que pode ter mudado no último salvamento.
    pub fn resumo(&self, agora: u64, dia: i64) -> ResumoOnline {
        let nomes = travar(&self.rastreio).nomes();
        for nome in &nomes {
            self.ler_time_de(nome.as_str());
        }
        let rastreio = travar(&self.rastreio);
        ResumoOnline {
            jogadores: rastreio.lista(agora),
            maximo: rastreio.maximo(),
            pico_hoje: rastreio.pico_do_dia(dia),
        }
    }
}

/// Comando de consulta com o nome já validado pela regra do Minecraft.
fn consulta(texto: &str) -> Option<Comando> {
    Comando::livre(texto).ok()
}

/// Pasta do mundo do `level-name`. Editado à mão, ele não leva a leitura para fora da pasta do
/// servidor.
fn mundo_em(pasta: &Path) -> Option<PathBuf> {
    let (mundo, _) = mundo_e_porta(pasta);
    if mundo.is_empty() || mundo.contains(['/', '\\']) || mundo.contains("..") {
        return None;
    }
    Some(pasta.join(mundo))
}

/// O servidor de verdade: processo do painel, RCON e a pasta configurada.
struct ServidorReal {
    app: AppHandle,
    gerenciador: Arc<Gerenciador>,
}

impl ServidorReal {
    fn pasta(&self) -> Option<PathBuf> {
        arquivo(&self.app)
            .ok()
            .map(|a| obter_em(&a).pasta_servidor)
            .filter(|p| !p.trim().is_empty())
            .map(PathBuf::from)
    }
}

impl Servidor for ServidorReal {
    fn online_pelo_painel(&self) -> bool {
        self.gerenciador.tem_processo() && self.gerenciador.estado() == Estado::Online
    }

    fn consultar(&self, comando: &Comando) -> Result<Vec<String>, String> {
        self.gerenciador.enviar(
            comando,
            ESPERA_RESPOSTA,
            SILENCIO_RESPOSTA,
            Some(eh_resposta_da_consulta),
        )
    }

    fn list_externo(&self) -> Option<Vec<String>> {
        if self.gerenciador.tem_processo() {
            return None;
        }
        let pasta = self.pasta()?;
        let (mundo, porta) = mundo_e_porta(&pasta);
        if !ja_rodando(&pasta, &mundo, porta) {
            return None;
        }
        let list = Comando::livre("list").ok()?;
        let texto = enviar_com(&self.gerenciador, &list, Some(&pasta), ESPERA_RESPOSTA).ok()?;
        Some(texto.lines().map(String::from).collect())
    }

    fn mundo(&self) -> Option<PathBuf> {
        mundo_em(&self.pasta()?)
    }

    fn uuid_no_cache(&self, nome: &str) -> Option<String> {
        uuid_no_usercache(&self.pasta()?, &NomeJogador::novo(nome).ok()?)
    }
}

/// Cria (no `setup`) e inicia a thread do rastreio. Cada mudança na lista vai também para o
/// histórico de sessões (#42).
pub fn iniciar(
    app: &AppHandle,
    gerenciador: Arc<Gerenciador>,
    sessoes: Arc<Sessoes>,
) -> Arc<Online> {
    let emissor = app.clone();
    let online = Arc::new(Online::novo(
        Box::new(ServidorReal {
            app: app.clone(),
            gerenciador,
        }),
        Box::new(move |lista: Vec<JogadorOnline>| {
            let nomes: Vec<String> = lista.iter().map(|j| j.nome.clone()).collect();
            sessoes.observar(&nomes, agora());
            let _ = emissor.emit("jogadores://mudou", lista);
        }),
    ));
    let na_thread = Arc::clone(&online);
    thread::spawn(move || {
        loop {
            na_thread.passo(agora(), hoje());
            thread::sleep(PASSO);
        }
    });
    online
}

/// Chamado pelo emissor de estado do servidor.
pub fn ao_mudar_estado(app: &AppHandle, estado: Estado) {
    if let Some(online) = app.try_state::<Arc<Online>>() {
        online.ao_mudar_estado(estado, agora());
    }
}

/// Jogadores online agora, com as vagas e o pico do dia.
#[tauri::command]
pub fn jogadores_online(online: State<'_, Arc<Online>>) -> Result<ResumoOnline, String> {
    nivel::exigir("jogadores_online")?;
    Ok(online.resumo(agora(), hoje()))
}

#[cfg(test)]
mod testes {
    use super::*;
    use crate::servidor::jogadores_online::Dimensao;
    use crate::servidor::time_pokemon::testes::{UUID, gravar_time, gzip, nbt_do_time};
    use std::fs;

    const DIA: i64 = 20_000;

    #[derive(Default)]
    struct Falso {
        pelo_painel: bool,
        /// Quem o `list` responde.
        online: Mutex<Vec<String>>,
        externo: bool,
        /// Quantas vezes o `list` de fora foi tentado.
        tentativas_externo: Mutex<u32>,
        enviados: Mutex<Vec<String>>,
        mundo: Option<PathBuf>,
    }

    impl Servidor for Arc<Falso> {
        fn online_pelo_painel(&self) -> bool {
            self.pelo_painel
        }
        fn consultar(&self, comando: &Comando) -> Result<Vec<String>, String> {
            let c = comando.as_str().to_string();
            travar(&self.enviados).push(c.clone());
            let online = travar(&self.online).clone();
            if c == "list" {
                return Ok(vec![format!(
                    "[1] [Server thread/INFO]: There are {} of a max of 20 players online: {}",
                    online.len(),
                    online.join(", ")
                )]);
            }
            if let Some(nome) = c
                .strip_prefix("data get entity ")
                .and_then(|r| r.strip_suffix(" Dimension"))
            {
                return Ok(vec![format!(
                    "[1] [Server thread/INFO]: {nome} has the following entity data: \"minecraft:the_end\""
                )]);
            }
            if let Some(nome) = c.strip_prefix("spark ping --player ") {
                return Ok(vec![format!(
                    "[1] [Server thread/INFO]: Player {nome} has 42 ms ping."
                )]);
            }
            Err("comando inesperado".into())
        }
        fn list_externo(&self) -> Option<Vec<String>> {
            *travar(&self.tentativas_externo) += 1;
            self.externo
                .then(|| vec!["There are 1 of a max of 10 players online: Visitante".into()])
        }
        fn mundo(&self) -> Option<PathBuf> {
            self.mundo.clone()
        }
        fn uuid_no_cache(&self, _: &str) -> Option<String> {
            None
        }
    }

    type Avisos = Arc<Mutex<Vec<Vec<JogadorOnline>>>>;

    fn montar(falso: Falso) -> (Online, Arc<Falso>, Avisos) {
        let falso = Arc::new(falso);
        let avisos = Arc::new(Mutex::new(Vec::new()));
        let guardar = Arc::clone(&avisos);
        let online = Online::novo(
            Box::new(Arc::clone(&falso)),
            Box::new(move |lista| travar(&guardar).push(lista)),
        );
        (online, falso, avisos)
    }

    fn entrou(nome: &str) -> String {
        format!("[20:15:01] [Server thread/INFO]: {nome} joined the game")
    }

    #[test]
    fn list_ao_ligar_e_entradas_pelo_log() {
        let (online, falso, avisos) = montar(Falso {
            pelo_painel: true,
            online: Mutex::new(vec!["Fulano1".into()]),
            ..Falso::default()
        });
        online.passo(1000, DIA);
        // O list rodou uma vez e achou quem já estava.
        assert_eq!(travar(&falso.enviados)[0], "list");
        let ultimo = travar(&avisos).last().cloned().unwrap();
        assert_eq!(ultimo[0].nome, "Fulano1");
        online.ver_linha(&entrou("Visitante"), 1010, DIA);
        let resumo = online.resumo(1010, DIA);
        assert_eq!(resumo.jogadores.len(), 2);
        assert_eq!(resumo.maximo, Some(20));
        assert_eq!(resumo.pico_hoje, 2);
        // Uma vez sincronizado, não repete o list.
        travar(&falso.enviados).clear();
        online.passo(1015, DIA);
        assert!(!travar(&falso.enviados).iter().any(|c| c == "list"));
    }

    #[test]
    fn dimensao_e_ping_a_cada_30_s_so_com_alguem_online() {
        let (online, falso, _) = montar(Falso {
            pelo_painel: true,
            ..Falso::default()
        });
        online.passo(0, DIA);
        travar(&falso.enviados).clear();
        // Ninguém online: nada de consulta.
        online.passo(40, DIA);
        assert!(travar(&falso.enviados).is_empty());
        online.ver_linha(&entrou("Fulano1"), 50, DIA);
        online.passo(50, DIA);
        assert_eq!(
            *travar(&falso.enviados),
            [
                "data get entity Fulano1 Dimension",
                "spark ping --player Fulano1"
            ]
        );
        let j = &online.resumo(50, DIA).jogadores[0];
        assert_eq!(j.dimensao, Some(Dimensao::End));
        assert_eq!(j.ping_ms, Some(42));
        online.passo(55, DIA);
        online.passo(79, DIA);
        assert_eq!(
            travar(&falso.enviados).len(),
            2,
            "antes de 30 s não consulta de novo"
        );
        online.passo(80, DIA);
        assert_eq!(travar(&falso.enviados).len(), 4);
    }

    #[test]
    fn servidor_de_fora_usa_o_rcon_e_nao_consulta() {
        let (online, falso, _) = montar(Falso {
            externo: true,
            ..Falso::default()
        });
        online.passo(0, DIA);
        let resumo = online.resumo(0, DIA);
        assert_eq!(resumo.jogadores[0].nome, "Visitante");
        assert_eq!(resumo.maximo, Some(10));
        online.passo(100, DIA);
        assert!(
            travar(&falso.enviados).is_empty(),
            "sem o painel, nada pela entrada"
        );
    }

    #[test]
    fn list_que_falha_tenta_de_novo_depois_de_30_s() {
        let (online, falso, avisos) = montar(Falso::default());
        let tentativas = || *travar(&falso.tentativas_externo);
        online.passo(0, DIA);
        assert_eq!(tentativas(), 1);
        online.passo(10, DIA);
        online.passo(29, DIA);
        assert_eq!(tentativas(), 1, "antes dos 30 s não tenta de novo");
        assert!(travar(&avisos).is_empty());
        assert!(online.resumo(10, DIA).jogadores.is_empty());
        online.passo(30, DIA);
        assert_eq!(tentativas(), 2, "aos 30 s tenta de novo");
    }

    #[test]
    fn parada_e_reinicio_zeram_a_lista() {
        let (online, _, avisos) = montar(Falso {
            pelo_painel: true,
            ..Falso::default()
        });
        online.ver_linha(&entrou("Fulano1"), 0, DIA);
        online.ao_mudar_estado(Estado::Travou, 10);
        assert!(travar(&avisos).last().unwrap().is_empty());
        online.ver_linha(&entrou("Fulano1"), 20, DIA);
        online.ver_linha(
            "[1] [Server thread/INFO]: Done (9.1s)! For help, type \"help\"",
            30,
            DIA,
        );
        assert!(online.resumo(30, DIA).jogadores.is_empty());
        let quantos = travar(&avisos).len();
        online.ao_mudar_estado(Estado::Desligado, 40);
        online.ao_mudar_estado(Estado::Online, 40);
        assert_eq!(
            travar(&avisos).len(),
            quantos,
            "lista vazia não avisa de novo"
        );
    }

    #[test]
    fn seguranca_level_name_nao_sai_da_pasta_do_servidor() {
        let pasta =
            std::env::temp_dir().join(format!("painel-online-mundo-{}", std::process::id()));
        let _ = fs::remove_dir_all(&pasta);
        fs::create_dir_all(&pasta).unwrap();
        let com = |nome: &str| {
            fs::write(
                pasta.join("server.properties"),
                format!("level-name={nome}\n"),
            )
            .unwrap();
            mundo_em(&pasta)
        };
        assert_eq!(com("Mundo1"), Some(pasta.join("Mundo1")));
        for nome in ["../fora", "a/b", "a\\\\b", "..", "x..y"] {
            assert_eq!(com(nome), None, "{nome}");
        }
        fs::remove_dir_all(pasta).unwrap();
    }

    #[test]
    fn time_pelo_uuid_do_login() {
        let mundo = std::env::temp_dir().join(format!("painel-cmd-online-{}", std::process::id()));
        let _ = fs::remove_dir_all(&mundo);
        fs::create_dir_all(&mundo).unwrap();
        gravar_time(&mundo, UUID, &gzip(&nbt_do_time(&[("cobblemon:eevee", 5)])));
        let (online, _, _) = montar(Falso {
            mundo: Some(mundo.clone()),
            ..Falso::default()
        });
        online.ver_linha(
            &format!("[1] [User Authenticator #1/INFO]: UUID of player Fulano1 is {UUID}"),
            0,
            DIA,
        );
        online.ver_linha(&entrou("Fulano1"), 0, DIA);
        online.ver_linha(&entrou("Visitante"), 0, DIA);
        let resumo = online.resumo(0, DIA);
        let time = resumo.jogadores[0].time.as_ref().unwrap();
        assert_eq!(time.destaque.as_deref(), Some("Eevee nv. 5"));
        assert_eq!(resumo.jogadores[1].time, None, "sem UUID, sem time");
        let json = serde_json::to_value(&resumo).unwrap();
        assert_eq!(json["picoHoje"], 2);
        assert_eq!(json["jogadores"][0]["sessaoMin"], 0);
        fs::remove_dir_all(mundo).unwrap();
    }
}
