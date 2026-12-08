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

#[cfg(test)]
mod testes {
    use super::*;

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
