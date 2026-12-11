use serde::Serialize;

/// Eventos do servidor reconhecidos numa linha do console (`latest.log`).
#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
#[serde(tag = "tipo", content = "jogador", rename_all = "camelCase")]
pub enum Evento {
    Entrou(String),
    Saiu(String),
    Pronto,
    Parando,
}

/// Separa a mensagem do prefixo `[hora] [thread/NÍVEL]: `.
fn mensagem(linha: &str) -> &str {
    linha
        .split_once("]: ")
        .map_or(linha, |(_, resto)| resto)
        .trim()
}

/// Reconhece um evento numa linha do console, se houver.
pub fn interpretar(linha: &str) -> Option<Evento> {
    let msg = mensagem(linha);
    if let Some(nome) = msg.strip_suffix(" joined the game") {
        return Some(Evento::Entrou(nome.to_string()));
    }
    if let Some(nome) = msg.strip_suffix(" left the game") {
        return Some(Evento::Saiu(nome.to_string()));
    }
    if msg.starts_with("Done (") && msg.contains("For help, type") {
        return Some(Evento::Pronto);
    }
    if msg == "Stopping server" {
        return Some(Evento::Parando);
    }
    None
}

/// Tipo de uma linha do console, para a cor e o filtro na tela (`TipoLinha` no front).
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize)]
#[serde(rename_all = "lowercase")]
pub enum TipoLinha {
    Info,
    Warn,
    Error,
    Chat,
    Entrada,
    Saida,
    Spawn,
}

/// Linha do console já limpa e classificada (`LinhaLog` no front).
#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
pub struct LinhaLog {
    /// `HH:MM:SS`, como no log do servidor (vazio se a linha não tiver hora).
    pub hora: String,
    pub tipo: TipoLinha,
    pub texto: String,
}

/// Tamanho máximo de uma linha guardada; o resto é cortado.
pub const TAMANHO_MAXIMO_LINHA: usize = 4096;

/// Remove códigos de cor `§x`, sequências ANSI (`ESC[31m`), caracteres de controle e
/// caracteres invisíveis de formatação, e corta a linha em [`TAMANHO_MAXIMO_LINHA`].
///
/// O texto continua texto: `<b>` fica `<b>`, e o front sempre o mostra como texto.
pub fn limpar(linha: &str) -> String {
    let mut saida = String::with_capacity(linha.len().min(TAMANHO_MAXIMO_LINHA));
    let mut chars = linha.chars();
    let mut contados = 0;
    while let Some(c) = chars.next() {
        if contados == TAMANHO_MAXIMO_LINHA {
            saida.push('…');
            break;
        }
        match c {
            '§' => {
                chars.next();
            }
            '\u{1b}' => {
                // ESC [ ... letra
                let mut resto = chars.clone();
                if resto.next() == Some('[') {
                    for d in resto.by_ref() {
                        if d.is_ascii_alphabetic() {
                            break;
                        }
                    }
                    chars = resto;
                }
            }
            '\t' => {
                saida.push(' ');
                contados += 1;
            }
            c if c.is_control() || super::validacao::formatacao_invisivel(c) => {}
            c => {
                saida.push(c);
                contados += 1;
            }
        }
    }
    saida.trim_end().to_string()
}

/// Separa `[hora] [thread/NÍVEL]: mensagem`. Devolve (hora, nível, mensagem).
fn partes(linha: &str) -> (&str, &str, &str) {
    let Some(resto) = linha.strip_prefix('[') else {
        return ("", "", linha);
    };
    let Some((hora, resto)) = resto.split_once("] ") else {
        return ("", "", linha);
    };
    let hora_ok = hora.len() == 8
        && hora.bytes().enumerate().all(|(i, b)| {
            if i == 2 || i == 5 {
                b == b':'
            } else {
                b.is_ascii_digit()
            }
        });
    if !hora_ok {
        return ("", "", linha);
    }
    let Some((cabeca, mensagem)) = resto.split_once("]: ") else {
        return (hora, "", resto);
    };
    let nivel = cabeca.rsplit('/').next().unwrap_or("");
    (hora, nivel, mensagem)
}

/// Limpa e classifica uma linha do console.
pub fn classificar(linha: &str) -> LinhaLog {
    let limpa = limpar(linha);
    let (hora, nivel, mensagem) = partes(&limpa);
    let msg = mensagem.trim();
    let tipo = if msg.ends_with(" joined the game") {
        TipoLinha::Entrada
    } else if msg.ends_with(" left the game") {
        TipoLinha::Saida
    } else if eh_chat(msg) {
        TipoLinha::Chat
    } else if msg.to_lowercase().contains("spawn notification") || msg.contains(" has spawned") {
        TipoLinha::Spawn
    } else {
        match nivel {
            "WARN" => TipoLinha::Warn,
            "ERROR" | "FATAL" => TipoLinha::Error,
            _ => TipoLinha::Info,
        }
    };
    LinhaLog {
        hora: hora.to_string(),
        tipo,
        texto: msg.to_string(),
    }
}

/// Chat do Minecraft: `<Nome> mensagem` (com ou sem `[Not Secure]` na frente).
fn eh_chat(msg: &str) -> bool {
    let msg = msg.strip_prefix("[Not Secure] ").unwrap_or(msg);
    msg.strip_prefix('<')
        .and_then(|resto| resto.split_once("> "))
        .is_some_and(|(nome, _)| {
            !nome.is_empty() && nome.chars().all(|c| c.is_ascii_alphanumeric() || c == '_')
        })
}

#[cfg(test)]
mod testes {
    use super::*;

    #[test]
    fn classifica_linhas_reais_do_servidor() {
        let casos = [
            (
                "[20:15:01] [Server thread/INFO]: Fitshow joined the game",
                "20:15:01",
                TipoLinha::Entrada,
                "Fitshow joined the game",
            ),
            (
                "[20:16:40] [Server thread/INFO]: ViviEluxy left the game",
                "20:16:40",
                TipoLinha::Saida,
                "ViviEluxy left the game",
            ),
            (
                "[20:17:02] [Server thread/INFO]: <Fitshow> alguém viu um shiny?",
                "20:17:02",
                TipoLinha::Chat,
                "<Fitshow> alguém viu um shiny?",
            ),
            (
                "[20:17:03] [Server thread/INFO]: [Not Secure] <ViviEluxy> eu!",
                "20:17:03",
                TipoLinha::Chat,
                "[Not Secure] <ViviEluxy> eu!",
            ),
            (
                "[20:18:10] [Server thread/INFO]: [Spawn Notification] A shiny Gible has spawned near Fitshow!",
                "20:18:10",
                TipoLinha::Spawn,
                "[Spawn Notification] A shiny Gible has spawned near Fitshow!",
            ),
            (
                "[20:19:00] [Server thread/WARN]: Can't keep up! Is the server overloaded?",
                "20:19:00",
                TipoLinha::Warn,
                "Can't keep up! Is the server overloaded?",
            ),
            (
                "[20:19:30] [Server thread/ERROR]: Encountered an unexpected exception",
                "20:19:30",
                TipoLinha::Error,
                "Encountered an unexpected exception",
            ),
            (
                "[20:10:00] [Server thread/INFO]: Done (41.512s)! For help, type \"help\"",
                "20:10:00",
                TipoLinha::Info,
                "Done (41.512s)! For help, type \"help\"",
            ),
            (
                "[21:00:00] [Server thread/INFO]: Stopping server",
                "21:00:00",
                TipoLinha::Info,
                "Stopping server",
            ),
            (
                "\tat net.minecraft.server.MinecraftServer.run(MinecraftServer.java:123)",
                "",
                TipoLinha::Info,
                " at net.minecraft.server.MinecraftServer.run(MinecraftServer.java:123)",
            ),
            (
                "[ab:cd:ef] [x/WARN]: falso",
                "",
                TipoLinha::Info,
                "[ab:cd:ef] [x/WARN]: falso",
            ),
        ];
        for (linha, hora, tipo, texto) in casos {
            let l = classificar(linha);
            assert_eq!(
                (l.hora.as_str(), l.tipo, l.texto.as_str()),
                (hora, tipo, texto.trim()),
                "{linha:?}"
            );
        }
    }

    #[test]
    fn chat_precisa_de_nome_valido() {
        assert_eq!(
            classificar("[20:17:02] [Server thread/INFO]: <> oi").tipo,
            TipoLinha::Info
        );
        assert_eq!(
            classificar("[20:17:02] [Server thread/INFO]: <a b> oi").tipo,
            TipoLinha::Info
        );
    }

    #[test]
    fn limpa_cor_ansi_controle_e_invisiveis() {
        assert_eq!(limpar("§a§lVerde§r normal"), "Verde normal");
        assert_eq!(limpar("\u{1b}[31mvermelho\u{1b}[0m"), "vermelho");
        assert_eq!(limpar("a\u{0}b\u{7}c\r"), "abc");
        assert_eq!(limpar("\u{202e}gpj.exe"), "gpj.exe");
        assert_eq!(limpar("termina em §"), "termina em");
        assert_eq!(limpar("esc solto \u{1b}x"), "esc solto x");
    }

    #[test]
    fn linha_gigante_e_cortada() {
        let gigante = "a".repeat(1024 * 1024);
        let l = classificar(&gigante);
        assert_eq!(l.texto.chars().count(), TAMANHO_MAXIMO_LINHA + 1);
        assert!(l.texto.ends_with('…'));
    }

    #[test]
    fn texto_do_servidor_continua_texto() {
        use crate::servidor::maliciosas::maliciosas;
        for texto in maliciosas("textoServidor") {
            let l = classificar(&format!("[20:00:00] [Server thread/INFO]: {texto}"));
            assert!(!l.texto.contains(['\u{1b}', '§', '\u{202e}']), "{texto:?}");
            assert!(!l.texto.chars().any(char::is_control));
        }
        let html = classificar("[20:00:00] [Server thread/INFO]: <b>negrito</b>");
        assert_eq!(
            html.texto, "<b>negrito</b>",
            "HTML fica como texto, sem virar marcação"
        );
    }

    #[test]
    fn linha_serializa_para_o_front() {
        let json = serde_json::to_value(classificar(
            "[20:15:01] [Server thread/INFO]: Fitshow joined the game",
        ))
        .unwrap();
        assert_eq!(json["hora"], "20:15:01");
        assert_eq!(json["tipo"], "entrada");
    }

    #[test]
    fn reconhece_entrada_e_saida() {
        assert_eq!(
            interpretar("[20:15:01] [Server thread/INFO]: Fitshow joined the game"),
            Some(Evento::Entrou("Fitshow".into()))
        );
        assert_eq!(
            interpretar("[20:16:40] [Server thread/INFO]: ViviEluxy left the game"),
            Some(Evento::Saiu("ViviEluxy".into()))
        );
    }

    #[test]
    fn reconhece_servidor_pronto_e_parando() {
        assert_eq!(
            interpretar(
                r#"[20:10:00] [Server thread/INFO]: Done (41.512s)! For help, type "help""#
            ),
            Some(Evento::Pronto)
        );
        assert_eq!(
            interpretar("[23:00:00] [Server thread/INFO]: Stopping server"),
            Some(Evento::Parando)
        );
    }

    #[test]
    fn ignora_outras_linhas() {
        assert_eq!(
            interpretar("[20:10:00] [Server thread/WARN]: Can't keep up!"),
            None
        );
        assert_eq!(interpretar(""), None);
    }

    #[test]
    fn serializa_para_o_frontend() {
        let json = serde_json::to_string(&Evento::Entrou("Fitshow".into())).unwrap();
        assert_eq!(json, r#"{"tipo":"entrou","jogador":"Fitshow"}"#);
    }
}
