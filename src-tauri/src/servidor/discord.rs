//! Regras do webhook do Discord, sem Tauri nem rede: validação da URL, mensagens dos avisos,
//! fila com limite de envios por minuto e a escolha de quais avisos mandar.
//!
//! A URL do webhook é um segredo (quem a tem posta em nome do servidor): ela fica só no
//! Gerenciador de Credenciais do Windows, nunca em arquivo, log, histórico ou resposta ao front.

use std::collections::{BTreeMap, VecDeque};
use std::fs;
use std::path::Path;
use std::time::{Duration, Instant};

use serde::{Deserialize, Serialize};
use serde_json::json;

use crate::servidor::backups::erro_do_textile;
use crate::servidor::copia::gravar_atomico;
use crate::servidor::processo::Estado;
use crate::servidor::validacao::TextoVariasLinhas;

/// Quais avisos mandar, em `painel/discord.json` (sem a URL).
pub const ARQUIVO_AVISOS: &str = "discord.json";
/// Textos que o usuário mudou, em `painel/discord-textos.json`.
pub const ARQUIVO_TEXTOS: &str = "discord-textos.json";
/// Limites de um texto de aviso escrito no painel.
pub const MAXIMO_TEXTO_AVISO: usize = 300;
pub const LINHAS_TEXTO_AVISO: usize = 5;
/// Envios por minuto (o Discord aceita 30; o painel fica bem abaixo).
pub const ENVIOS_POR_MINUTO: usize = 5;
/// Mensagens esperando na fila; acima disso as novas são descartadas.
pub const TAMANHO_FILA: usize = 20;
const JANELA: Duration = Duration::from_secs(60);
const MAXIMO_URL: usize = 200;
const MAXIMO_TOKEN: usize = 100;
/// Limite de texto de uma mensagem do Discord.
const MAXIMO_TEXTO: usize = 2000;

const PREFIXOS: [&str; 2] = [
    "https://discord.com/api/webhooks/",
    "https://discordapp.com/api/webhooks/",
];

/// URL de webhook que passou na validação. Não implementa `Display` nem `Serialize`, e o
/// `Debug` esconde o token, para não ir parar num log por engano.
#[derive(Clone, PartialEq, Eq)]
pub struct UrlWebhook(String);

impl UrlWebhook {
    pub fn as_str(&self) -> &str {
        &self.0
    }
}

impl std::fmt::Debug for UrlWebhook {
    fn fmt(&self, f: &mut std::fmt::Formatter<'_>) -> std::fmt::Result {
        f.write_str("UrlWebhook([oculta])")
    }
}

/// Aceita só `https://discord.com/api/webhooks/<id>/<token>` (ou `discordapp.com`), sem
/// porta, usuário, consulta, fragmento ou qualquer outro caminho.
pub fn validar_url(url: &str) -> Result<UrlWebhook, String> {
    let erro = || {
        String::from(
            "Use a URL do webhook copiada do Discord (https://discord.com/api/webhooks/…).",
        )
    };
    let url = url.trim();
    if url.len() > MAXIMO_URL {
        return Err(erro());
    }
    let resto = PREFIXOS
        .iter()
        .find_map(|p| url.strip_prefix(p))
        .ok_or_else(erro)?;
    let (id, token) = resto.split_once('/').ok_or_else(erro)?;
    let id_ok = !id.is_empty() && id.len() <= 25 && id.bytes().all(|b| b.is_ascii_digit());
    let token_ok = !token.is_empty()
        && token.len() <= MAXIMO_TOKEN
        && token
            .bytes()
            .all(|b| b.is_ascii_alphanumeric() || b == b'_' || b == b'-');
    if !id_ok || !token_ok {
        return Err(erro());
    }
    Ok(UrlWebhook(url.to_string()))
}

/// Quais avisos o painel manda.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Avisos {
    #[serde(default = "sim")]
    pub ligou: bool,
    #[serde(default = "sim")]
    pub desligou: bool,
    #[serde(default = "sim")]
    pub travou: bool,
    #[serde(default = "sim")]
    pub backup_concluido: bool,
    #[serde(default = "sim")]
    pub backup_falhou: bool,
}

fn sim() -> bool {
    true
}

impl Default for Avisos {
    fn default() -> Self {
        Self {
            ligou: true,
            desligou: true,
            travou: true,
            backup_concluido: true,
            backup_falhou: true,
        }
    }
}

/// Um aviso para o Discord.
#[derive(Debug, Clone, Copy, PartialEq, Eq, PartialOrd, Ord, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub enum Aviso {
    Ligou,
    Desligou,
    Travou,
    BackupConcluido,
    BackupFalhou,
    /// Botão Testar.
    Teste,
}

/// Avisos cujo texto o usuário pode mudar (todos menos o Teste).
pub const EDITAVEIS: [Aviso; 5] = [
    Aviso::Ligou,
    Aviso::Desligou,
    Aviso::Travou,
    Aviso::BackupConcluido,
    Aviso::BackupFalhou,
];

/// Textos mudados pelo usuário; o que não está aqui usa o padrão.
pub type Textos = BTreeMap<Aviso, String>;

impl Aviso {
    pub fn ligado_em(self, avisos: &Avisos) -> bool {
        match self {
            Self::Ligou => avisos.ligou,
            Self::Desligou => avisos.desligou,
            Self::Travou => avisos.travou,
            Self::BackupConcluido => avisos.backup_concluido,
            Self::BackupFalhou => avisos.backup_falhou,
            Self::Teste => true,
        }
    }

    /// Texto do usuário, se houver, ou o padrão.
    pub fn texto_em(self, textos: &Textos) -> &str {
        textos.get(&self).map_or(self.texto(), String::as_str)
    }

    /// Texto padrão.
    pub fn texto(self) -> &'static str {
        match self {
            Self::Ligou => "🟢 O servidor COBBLEVERSE está online.",
            Self::Desligou => "⚪ O servidor COBBLEVERSE foi desligado.",
            Self::Travou => "🔴 O servidor COBBLEVERSE travou e parou sem ser desligado.",
            Self::BackupConcluido => "💾 Backup do mundo COBBLEVERSE concluído.",
            Self::BackupFalhou => "⚠️ O backup do mundo COBBLEVERSE falhou. Confira o painel.",
            Self::Teste => "✅ Teste do Painel COBBLEVERSE: o webhook está funcionando.",
        }
    }
}

/// Aviso de uma mudança de estado do servidor, se houver.
pub fn aviso_do_estado(anterior: Option<Estado>, novo: Estado) -> Option<Aviso> {
    match (anterior, novo) {
        (Some(Estado::Online), Estado::Online) => None,
        (_, Estado::Online) => Some(Aviso::Ligou),
        (Some(Estado::Parando), Estado::Desligado) => Some(Aviso::Desligou),
        (Some(Estado::Travou), Estado::Travou) => None,
        (_, Estado::Travou) => Some(Aviso::Travou),
        _ => None,
    }
}

/// Aviso de backup que uma linha do log indica. Vale para todo backup do Textile Backup, manual
/// ou automático. Linha de chat (`<nome> …`), `say` (`[Server] …`) ou `/me` (`* nome …`) não
/// imitam, porque o texto tem de começar com a assinatura do Textile.
pub fn aviso_da_linha(linha: &str) -> Option<Aviso> {
    let mensagem = linha.split_once("]: ").map_or(linha, |(_, m)| m).trim();
    if mensagem
        .strip_prefix("[Textile Backup] ")
        .is_some_and(|resto| resto.starts_with("Done"))
    {
        return Some(Aviso::BackupConcluido);
    }
    erro_do_textile(linha).map(|_| Aviso::BackupFalhou)
}

/// Valida o texto de um aviso escrito no painel.
pub fn validar_texto(texto: &str) -> Result<String, String> {
    TextoVariasLinhas::novo(texto, MAXIMO_TEXTO_AVISO, LINHAS_TEXTO_AVISO)
        .map(TextoVariasLinhas::into_string)
}

/// Corpo JSON da mensagem. `allowed_mentions` vazio: nenhum texto vira @everyone ou menção.
pub fn corpo(texto: &str) -> String {
    let texto: String = texto.chars().take(MAXIMO_TEXTO).collect();
    json!({
        "content": texto,
        "username": "Painel COBBLEVERSE",
        "allowed_mentions": { "parse": [] },
    })
    .to_string()
}

/// Fila de mensagens com limite de envios por minuto (janela deslizante).
#[derive(Debug, Default)]
pub struct Fila {
    esperando: VecDeque<String>,
    enviados: VecDeque<Instant>,
}

impl Fila {
    /// Põe na fila; `false` se ela estiver cheia (a mensagem é descartada).
    pub fn empurrar(&mut self, texto: String) -> bool {
        if self.esperando.len() >= TAMANHO_FILA {
            return false;
        }
        self.esperando.push_back(texto);
        true
    }

    /// Se ainda cabe um envio neste minuto.
    pub fn pode_enviar(&mut self, agora: Instant) -> bool {
        while self
            .enviados
            .front()
            .is_some_and(|t| agora.duration_since(*t) >= JANELA)
        {
            self.enviados.pop_front();
        }
        self.enviados.len() < ENVIOS_POR_MINUTO
    }

    /// A próxima mensagem, se o limite deixar; conta o envio.
    pub fn retirar(&mut self, agora: Instant) -> Option<String> {
        if self.esperando.is_empty() || !self.pode_enviar(agora) {
            return None;
        }
        self.enviados.push_back(agora);
        self.esperando.pop_front()
    }

    /// Conta um envio feito fora da fila (o Testar).
    pub fn contar(&mut self, agora: Instant) {
        self.enviados.push_back(agora);
    }

    #[cfg(test)]
    pub fn tamanho(&self) -> usize {
        self.esperando.len()
    }
}

/// Mensagem de erro de um envio, só com o status HTTP (nunca a URL).
pub fn erro_http(status: u16) -> String {
    match status {
        401 | 403 | 404 => {
            "O Discord recusou o webhook (ele foi apagado ou a URL está errada).".into()
        }
        429 => "O Discord pediu para esperar: avisos demais em pouco tempo.".into(),
        500..=599 => format!("O Discord está com problemas (HTTP {status}). Tente mais tarde."),
        _ => format!("O Discord não aceitou o aviso (HTTP {status})."),
    }
}

/// Lê os avisos ligados; arquivo ausente ou estranho vale o padrão (todos ligados).
pub fn ler_avisos(pasta_dados: &Path) -> Avisos {
    let caminho = pasta_dados.join(ARQUIVO_AVISOS);
    let Ok(info) = fs::symlink_metadata(&caminho) else {
        return Avisos::default();
    };
    if !info.is_file() || info.len() > 64 * 1024 {
        return Avisos::default();
    }
    fs::read_to_string(&caminho)
        .ok()
        .and_then(|t| serde_json::from_str(&t).ok())
        .unwrap_or_default()
}

pub fn gravar_avisos(pasta_dados: &Path, avisos: &Avisos) -> Result<(), String> {
    let json = serde_json::to_vec_pretty(avisos)
        .map_err(|_| String::from("Não foi possível guardar os avisos."))?;
    gravar_atomico(pasta_dados, ARQUIVO_AVISOS, &json)
}

/// Lê os textos mudados; arquivo ausente ou estranho vale o padrão. Entrada inválida (editada à
/// mão) é ignorada.
pub fn ler_textos(pasta_dados: &Path) -> Textos {
    let caminho = pasta_dados.join(ARQUIVO_TEXTOS);
    let Ok(info) = fs::symlink_metadata(&caminho) else {
        return Textos::new();
    };
    if !info.is_file() || info.len() > 64 * 1024 {
        return Textos::new();
    }
    let lidos: BTreeMap<String, String> = fs::read_to_string(&caminho)
        .ok()
        .and_then(|t| serde_json::from_str(&t).ok())
        .unwrap_or_default();
    lidos
        .into_iter()
        .filter_map(|(chave, texto)| {
            let aviso: Aviso = serde_json::from_value(serde_json::Value::String(chave)).ok()?;
            let texto = validar_texto(&texto).ok()?;
            EDITAVEIS.contains(&aviso).then_some((aviso, texto))
        })
        .collect()
}

pub fn gravar_textos(pasta_dados: &Path, textos: &Textos) -> Result<(), String> {
    let json = serde_json::to_vec_pretty(textos)
        .map_err(|_| String::from("Não foi possível guardar os textos dos avisos."))?;
    gravar_atomico(pasta_dados, ARQUIVO_TEXTOS, &json)
}

#[cfg(test)]
mod testes {
    use super::*;
    use crate::servidor::maliciosas::maliciosas;
    use std::path::PathBuf;

    // URLs falsas: id e token inventados.
    const FALSA: &str = "https://discord.com/api/webhooks/123456789012345678/TokenFalso_de-Teste";

    #[test]
    fn aceita_so_webhooks_do_discord() {
        assert!(validar_url(FALSA).is_ok());
        assert!(validar_url(&format!("  {FALSA}  ")).is_ok());
        assert!(validar_url("https://discordapp.com/api/webhooks/1/abc").is_ok());
        for ruim in [
            "",
            "http://discord.com/api/webhooks/1/abc",
            "https://discord.com.evil.com/api/webhooks/1/abc",
            "https://evil.com/https://discord.com/api/webhooks/1/abc",
            "https://discord.com:8443/api/webhooks/1/abc",
            "https://user@discord.com/api/webhooks/1/abc",
            "https://discord.com/api/webhooks/1/abc?wait=true",
            "https://discord.com/api/webhooks/1/abc#x",
            "https://discord.com/api/webhooks/1/abc/slack",
            "https://discord.com/api/webhooks/1/",
            "https://discord.com/api/webhooks//abc",
            "https://discord.com/api/webhooks/abc/abc",
            "https://discord.com/api/webhooks/1/../../x",
            "https://discord.com/api/webhooks/1/ab\nc",
            "https://DISCORD.com/api/webhooks/1/abc",
            "https://ptb.discord.com/api/webhooks/1/abc",
        ] {
            assert!(validar_url(ruim).is_err(), "aceitou {ruim:?}");
        }
        let longa = format!("https://discord.com/api/webhooks/1/{}", "a".repeat(101));
        assert!(validar_url(&longa).is_err());
    }

    #[test]
    fn seguranca_recusa_a_lista_de_urls_maliciosas() {
        for url in maliciosas("urlsWebhook") {
            assert!(validar_url(&url).is_err(), "aceitou {url:?}");
        }
    }

    #[test]
    fn url_nunca_aparece_no_debug_nem_no_erro() {
        let url = validar_url(FALSA).unwrap();
        assert!(!format!("{url:?}").contains("TokenFalso"));
        let erro = validar_url("https://discord.com/api/webhooks/1/abc?TokenFalso").unwrap_err();
        assert!(!erro.contains("TokenFalso"));
        for status in [400, 401, 404, 429, 500, 503] {
            assert!(!erro_http(status).contains("http"), "{status}");
        }
    }

    #[test]
    fn avisos_das_mudancas_de_estado() {
        use Estado::*;
        assert_eq!(aviso_do_estado(Some(Iniciando), Online), Some(Aviso::Ligou));
        assert_eq!(aviso_do_estado(None, Online), Some(Aviso::Ligou));
        assert_eq!(aviso_do_estado(Some(Online), Online), None);
        assert_eq!(
            aviso_do_estado(Some(Parando), Desligado),
            Some(Aviso::Desligou)
        );
        assert_eq!(aviso_do_estado(Some(Iniciando), Desligado), None);
        assert_eq!(aviso_do_estado(Some(Online), Travou), Some(Aviso::Travou));
        assert_eq!(aviso_do_estado(Some(Travou), Travou), None);
        assert_eq!(aviso_do_estado(Some(Desligado), Iniciando), None);
    }

    #[test]
    fn escolha_de_avisos() {
        let so_travou = Avisos {
            ligou: false,
            desligou: false,
            travou: true,
            backup_concluido: false,
            backup_falhou: true,
        };
        assert!(!Aviso::Ligou.ligado_em(&so_travou));
        assert!(Aviso::Travou.ligado_em(&so_travou));
        assert!(!Aviso::BackupConcluido.ligado_em(&so_travou));
        assert!(Aviso::BackupFalhou.ligado_em(&so_travou));
        assert!(Aviso::Teste.ligado_em(&so_travou));
    }

    #[test]
    fn montagem_das_mensagens() {
        let json: serde_json::Value = serde_json::from_str(&corpo(Aviso::Ligou.texto())).unwrap();
        assert_eq!(json["content"], "🟢 O servidor COBBLEVERSE está online.");
        assert_eq!(json["username"], "Painel COBBLEVERSE");
        assert_eq!(json["allowed_mentions"]["parse"], serde_json::json!([]));
        // Texto com aspas e @everyone vira só texto, sem menção.
        let json: serde_json::Value =
            serde_json::from_str(&corpo("\"oi\" @everyone </script>")).unwrap();
        assert_eq!(json["content"], "\"oi\" @everyone </script>");
        let longo: serde_json::Value = serde_json::from_str(&corpo(&"á".repeat(3000))).unwrap();
        assert_eq!(longo["content"].as_str().unwrap().chars().count(), 2000);
        for aviso in EDITAVEIS.into_iter().chain([Aviso::Teste]) {
            assert!(aviso.texto().contains("COBBLEVERSE"));
        }
    }

    #[test]
    fn texto_do_usuario_ou_o_padrao() {
        let mut textos = Textos::new();
        assert_eq!(Aviso::Ligou.texto_em(&textos), Aviso::Ligou.texto());
        textos.insert(Aviso::Ligou, "Bora jogar!".into());
        assert_eq!(Aviso::Ligou.texto_em(&textos), "Bora jogar!");
        assert_eq!(Aviso::Travou.texto_em(&textos), Aviso::Travou.texto());
    }

    #[test]
    fn avisos_de_backup_pelo_log() {
        // Linhas no formato do Textile Backup 3.1.
        for linha in [
            "[22:31:40] [Server thread/INFO]: [Textile Backup] Done!",
            "[22:31:40] [pool-10-thread-1/INFO]: [Textile Backup] Done!",
        ] {
            assert_eq!(
                aviso_da_linha(linha),
                Some(Aviso::BackupConcluido),
                "{linha}"
            );
        }
        assert_eq!(
            aviso_da_linha(
                "[22:31:40] [pool-10-thread-1/ERROR]: [Textile Backup] Something went wrong while making backup"
            ),
            Some(Aviso::BackupFalhou)
        );
        for linha in [
            "[22:30:00] [Server thread/INFO]: [Textile Backup] Starting backup",
            "[22:30:00] [Server thread/INFO]: [Textile Backup] Compression took: 18.093 seconds.",
            "[22:30:00] [Server thread/INFO]: <Fulano1> [Textile Backup] Done!",
            "[22:30:00] [Server thread/INFO]: [Server] [Textile Backup] Done!",
            "[22:30:00] [Server thread/INFO]: * Fulano1 [Textile Backup] Done!",
            "[22:30:00] [Server thread/INFO]: <Fulano1> o backup failed kkk",
            "[22:30:00] [Server thread/INFO]: Done (12.345s)! For help, type \"help\"",
        ] {
            assert_eq!(aviso_da_linha(linha), None, "{linha}");
        }
    }

    #[test]
    fn texto_de_aviso_valido() {
        assert_eq!(
            validar_texto("  Servidor no ar!\r\nEntrem aí  ").unwrap(),
            "Servidor no ar!\nEntrem aí"
        );
        assert!(validar_texto("   ").is_err());
        assert!(validar_texto(&"a".repeat(MAXIMO_TEXTO_AVISO + 1)).is_err());
        assert!(validar_texto(&"a\n".repeat(LINHAS_TEXTO_AVISO + 1)).is_err());
    }

    #[test]
    fn seguranca_texto_de_aviso_malicioso() {
        // HTML e afins vão como texto puro no JSON (o Discord não interpreta HTML); controle,
        // § e caracteres invisíveis são recusados.
        for texto in maliciosas("textoServidor") {
            match validar_texto(&texto) {
                Ok(valido) => {
                    assert!(!valido.chars().any(|c| c.is_control() && c != '\n'));
                    let json: serde_json::Value = serde_json::from_str(&corpo(&valido)).unwrap();
                    assert_eq!(json["content"], valido.as_str());
                }
                Err(_) => assert!(
                    texto.contains('§')
                        || texto.chars().any(char::is_control)
                        || texto.contains('\u{202E}'),
                    "{texto:?}"
                ),
            }
        }
    }

    #[test]
    fn fila_com_limite_por_minuto() {
        let inicio = Instant::now();
        let mut fila = Fila::default();
        for i in 0..7 {
            assert!(fila.empurrar(format!("m{i}")));
        }
        let enviados: Vec<_> = std::iter::from_fn(|| fila.retirar(inicio)).collect();
        assert_eq!(enviados, ["m0", "m1", "m2", "m3", "m4"]);
        assert_eq!(fila.tamanho(), 2);
        assert_eq!(fila.retirar(inicio + Duration::from_secs(59)), None);
        assert_eq!(
            fila.retirar(inicio + Duration::from_secs(60)).as_deref(),
            Some("m5")
        );
    }

    #[test]
    fn fila_cheia_descarta_as_novas() {
        let mut fila = Fila::default();
        for i in 0..TAMANHO_FILA {
            assert!(fila.empurrar(format!("m{i}")));
        }
        assert!(!fila.empurrar("demais".into()));
        assert_eq!(fila.tamanho(), TAMANHO_FILA);
    }

    #[test]
    fn teste_conta_no_limite() {
        let agora = Instant::now();
        let mut fila = Fila::default();
        for _ in 0..ENVIOS_POR_MINUTO {
            fila.contar(agora);
        }
        assert!(!fila.pode_enviar(agora));
        fila.empurrar("x".into());
        assert_eq!(fila.retirar(agora), None);
    }

    fn pasta(nome: &str) -> PathBuf {
        let pasta =
            std::env::temp_dir().join(format!("painel-discord-{nome}-{}", std::process::id()));
        let _ = fs::remove_dir_all(&pasta);
        fs::create_dir_all(&pasta).unwrap();
        pasta
    }

    #[test]
    fn grava_e_le_os_avisos_sem_a_url() {
        let pasta = pasta("avisos");
        assert_eq!(ler_avisos(&pasta), Avisos::default());
        let avisos = Avisos {
            ligou: false,
            backup_concluido: false,
            ..Avisos::default()
        };
        gravar_avisos(&pasta, &avisos).unwrap();
        assert_eq!(ler_avisos(&pasta), avisos);
        let texto = fs::read_to_string(pasta.join(ARQUIVO_AVISOS)).unwrap();
        assert!(!texto.contains("http"));
        fs::write(pasta.join(ARQUIVO_AVISOS), "{").unwrap();
        assert_eq!(ler_avisos(&pasta), Avisos::default());
        fs::write(pasta.join(ARQUIVO_AVISOS), "{\"ligou\":false}").unwrap();
        assert!(!ler_avisos(&pasta).ligou);
        assert!(ler_avisos(&pasta).backup_concluido);
        fs::remove_dir_all(pasta).unwrap();
    }

    #[test]
    fn grava_e_le_os_textos() {
        let pasta = pasta("textos");
        assert!(ler_textos(&pasta).is_empty());
        let mut textos = Textos::new();
        textos.insert(Aviso::BackupConcluido, "Backup feito.".into());
        gravar_textos(&pasta, &textos).unwrap();
        assert_eq!(ler_textos(&pasta), textos);
        let json = fs::read_to_string(pasta.join(ARQUIVO_TEXTOS)).unwrap();
        assert!(json.contains("backupConcluido"), "{json}");
        // Editado à mão: chave estranha, Teste e texto inválido são ignorados.
        fs::write(
            pasta.join(ARQUIVO_TEXTOS),
            r#"{"ligou":"Oi","teste":"x","outro":"y","travou":"a\u001bb","desligou":""}"#,
        )
        .unwrap();
        let lidos = ler_textos(&pasta);
        assert_eq!(lidos.len(), 1);
        assert_eq!(lidos[&Aviso::Ligou], "Oi");
        fs::write(pasta.join(ARQUIVO_TEXTOS), "[").unwrap();
        assert!(ler_textos(&pasta).is_empty());
        fs::remove_dir_all(pasta).unwrap();
    }
}
