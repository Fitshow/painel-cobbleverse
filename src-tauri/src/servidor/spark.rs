//! Relatório do Spark: `spark profiler start --timeout 30`, depois o link do relatório no log.
//!
//! Só a saída do próprio Spark conta: a mensagem da linha precisa ser exatamente o link (ou a frase
//! de erro), com no máximo o prefixo `[⚡]`. Assim um jogador não consegue pôr um link no painel
//! pelo chat (`<Fulano> https://…`) nem pelo `/say` (`[Fulano] https://…`).

use serde::Serialize;

/// Duração do perfil, em segundos.
pub const DURACAO_S: u32 = 30;
/// Depois disso sem link nem erro, o relatório é dado como perdido.
pub const LIMITE_ESPERA_S: u64 = 120;

const ORIGEM: &str = "https://spark.lucko.me/";
const TAMANHO_MAXIMO_CODIGO: usize = 64;

/// Comando que inicia o perfil.
pub fn comando_iniciar() -> String {
    format!("spark profiler start --timeout {DURACAO_S}")
}

/// Situação do relatório, como a tela Desempenho mostra.
#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase", tag = "estado")]
pub enum EstadoRelatorio {
    Ocioso,
    /// `desde`: instante (s) em que o perfil começou; `segundos`: duração do perfil.
    EmAndamento {
        desde: u64,
        segundos: u32,
    },
    Pronto {
        link: String,
        em: u64,
    },
    Erro {
        mensagem: String,
    },
}

/// O link, se for `https://spark.lucko.me/<código>` com código só de letras e números.
pub fn link_valido(texto: &str) -> Option<String> {
    let codigo = texto.strip_prefix(ORIGEM)?;
    let ok = !codigo.is_empty()
        && codigo.len() <= TAMANHO_MAXIMO_CODIGO
        && codigo.chars().all(|c| c.is_ascii_alphanumeric());
    ok.then(|| texto.to_string())
}

/// Resto da mensagem depois da marca `[⚡]`, se ela for do Spark.
pub fn sem_marca(mensagem: &str) -> Option<&str> {
    // Sem acento no console do Windows o raio vira `?`; nenhum nome de jogador cabe nesses colchetes.
    ["[⚡]", "[?]"]
        .iter()
        .find_map(|p| mensagem.strip_prefix(p))
        .map(str::trim)
}

/// Mensagem da linha sem o cabeçalho do log (`[12:00:00] [thread/INFO]: `) e sem o `[⚡]` do Spark.
fn mensagem_do_spark(linha: &str) -> &str {
    let mensagem = linha.split_once("]: ").map_or(linha, |(_, m)| m).trim();
    sem_marca(mensagem).unwrap_or(mensagem)
}

/// Link do relatório, se a linha for a resposta do Spark com ele.
pub fn link_do_relatorio(linha: &str) -> Option<String> {
    link_valido(mensagem_do_spark(linha))
}

/// Erro do Spark que a linha indica, já em português.
pub fn erro_do_spark(linha: &str) -> Option<&'static str> {
    let m = mensagem_do_spark(linha).to_lowercase();
    if m.starts_with("an error occurred whilst uploading") {
        Some(
            "Não foi possível enviar o relatório ao spark.lucko.me (sem internet?). O Spark salvou o arquivo na pasta do servidor.",
        )
    } else if m.starts_with("a profiler is already running")
        || m.starts_with("the profiler is already running")
    {
        Some("Já há um perfil do Spark em andamento. Espere ele terminar.")
    } else if m.starts_with("unknown or incomplete command") {
        Some("O Spark não está instalado neste servidor.")
    } else {
        None
    }
}

/// O relatório em curso. Só ouve o log enquanto está em andamento.
#[derive(Debug, Clone)]
pub struct Relatorio {
    estado: EstadoRelatorio,
}

impl Default for Relatorio {
    fn default() -> Self {
        Self {
            estado: EstadoRelatorio::Ocioso,
        }
    }
}

impl Relatorio {
    /// Começa um novo relatório. Recusa se já houver um em andamento.
    pub fn iniciar(&mut self, agora: u64) -> Result<(), String> {
        if matches!(self.estado(agora), EstadoRelatorio::EmAndamento { .. }) {
            return Err("Já há um relatório em andamento. Espere ele terminar.".into());
        }
        self.estado = EstadoRelatorio::EmAndamento {
            desde: agora,
            segundos: DURACAO_S,
        };
        Ok(())
    }

    /// O comando nem chegou ao servidor.
    pub fn falhar(&mut self, mensagem: String) {
        self.estado = EstadoRelatorio::Erro { mensagem };
    }

    /// Olha uma linha do log: link ou erro encerram o relatório em andamento.
    pub fn ver_linha(&mut self, linha: &str, agora: u64) {
        if !matches!(self.estado, EstadoRelatorio::EmAndamento { .. }) {
            return;
        }
        if let Some(link) = link_do_relatorio(linha) {
            self.estado = EstadoRelatorio::Pronto { link, em: agora };
        } else if let Some(erro) = erro_do_spark(linha) {
            self.falhar(erro.into());
        }
    }

    /// Estado atual; um relatório que passou do limite sem resposta vira erro.
    pub fn estado(&mut self, agora: u64) -> EstadoRelatorio {
        if let EstadoRelatorio::EmAndamento { desde, .. } = self.estado
            && agora.saturating_sub(desde) > LIMITE_ESPERA_S
        {
            self.falhar("O Spark não devolveu o link do relatório. Veja o console.".into());
        }
        self.estado.clone()
    }
}

#[cfg(test)]
mod testes {
    use super::*;
    use crate::servidor::maliciosas::maliciosas;

    const LINK: &str = "https://spark.lucko.me/AbC123xyz";

    fn em_andamento() -> Relatorio {
        let mut r = Relatorio::default();
        r.iniciar(1000).unwrap();
        r
    }

    #[test]
    fn comando_tem_a_duracao() {
        assert_eq!(comando_iniciar(), "spark profiler start --timeout 30");
    }

    #[test]
    fn captura_o_link_em_linhas_de_exemplo() {
        for linha in [
            "[20:15:01] [spark-worker-pool-1-thread-1/INFO]: [⚡] https://spark.lucko.me/AbC123xyz",
            "[20:15:01] [Server thread/INFO]: [?] https://spark.lucko.me/AbC123xyz",
            "[20:15:01] [Server thread/INFO]: https://spark.lucko.me/AbC123xyz  ",
            "https://spark.lucko.me/AbC123xyz",
        ] {
            assert_eq!(link_do_relatorio(linha).as_deref(), Some(LINK), "{linha}");
        }
    }

    #[test]
    fn ignora_linhas_que_nao_sao_o_link() {
        for linha in [
            "[20:15:01] [Server thread/INFO]: [⚡] Profiler stopped & upload complete!",
            "[20:15:01] [Server thread/INFO]: [⚡] Profiler is now running!",
            "[20:15:01] [Server thread/INFO]: Fulano1 joined the game",
            "",
        ] {
            assert_eq!(link_do_relatorio(linha), None, "{linha}");
        }
    }

    #[test]
    fn traduz_os_erros_do_spark() {
        let sem_internet = "[20:15:31] [spark-worker/WARN]: [⚡] An error occurred whilst uploading the results. Attempting to save to disk instead.";
        assert!(
            erro_do_spark(sem_internet)
                .unwrap()
                .contains("sem internet")
        );
        assert!(
            erro_do_spark("[1] [Server thread/INFO]: [⚡] A profiler is already running!")
                .unwrap()
                .contains("em andamento")
        );
        assert!(
            erro_do_spark(
                "[1] [Server thread/INFO]: Unknown or incomplete command, see below for error"
            )
            .unwrap()
            .contains("não está instalado")
        );
        assert_eq!(
            erro_do_spark("[1] [Server thread/INFO]: [⚡] Profiler is now running!"),
            None
        );
    }

    #[test]
    fn estados_em_andamento_pronto_e_erro() {
        let mut r = Relatorio::default();
        assert_eq!(r.estado(0), EstadoRelatorio::Ocioso);
        r.iniciar(1000).unwrap();
        assert_eq!(
            r.estado(1010),
            EstadoRelatorio::EmAndamento {
                desde: 1000,
                segundos: 30
            }
        );
        assert!(r.iniciar(1010).is_err());
        r.ver_linha(
            "[1] [Server thread/INFO]: [⚡] Profiler stopped & upload complete!",
            1031,
        );
        r.ver_linha(&format!("[1] [Server thread/INFO]: [⚡] {LINK}"), 1032);
        assert_eq!(
            r.estado(1040),
            EstadoRelatorio::Pronto {
                link: LINK.into(),
                em: 1032
            }
        );
        // Pronto, pode gerar outro.
        r.iniciar(1050).unwrap();
        r.ver_linha(
            "[1] [spark/WARN]: [⚡] An error occurred whilst uploading the results.",
            1081,
        );
        assert!(matches!(r.estado(1090), EstadoRelatorio::Erro { .. }));
    }

    #[test]
    fn sem_resposta_vira_erro_depois_do_limite() {
        let mut r = em_andamento();
        assert!(matches!(
            r.estado(1000 + LIMITE_ESPERA_S),
            EstadoRelatorio::EmAndamento { .. }
        ));
        assert!(matches!(
            r.estado(1001 + LIMITE_ESPERA_S),
            EstadoRelatorio::Erro { mensagem } if mensagem.contains("não devolveu")
        ));
        // E não ouve mais o log.
        r.ver_linha(LINK, 2000);
        assert!(matches!(r.estado(2000), EstadoRelatorio::Erro { .. }));
        r.iniciar(2000).unwrap();
    }

    #[test]
    fn so_ouve_o_log_em_andamento() {
        let mut r = Relatorio::default();
        r.ver_linha(LINK, 10);
        assert_eq!(r.estado(10), EstadoRelatorio::Ocioso);
        r.falhar("Servidor desligado.".into());
        assert_eq!(
            r.estado(10),
            EstadoRelatorio::Erro {
                mensagem: "Servidor desligado.".into()
            }
        );
    }

    #[test]
    fn serializa_com_a_etiqueta_estado() {
        let json = serde_json::to_value(EstadoRelatorio::EmAndamento {
            desde: 5,
            segundos: 30,
        })
        .unwrap();
        assert_eq!(
            json,
            serde_json::json!({"estado": "emAndamento", "desde": 5, "segundos": 30})
        );
        let json = serde_json::to_value(EstadoRelatorio::Ocioso).unwrap();
        assert_eq!(json, serde_json::json!({"estado": "ocioso"}));
    }

    #[test]
    fn seguranca_so_aceita_link_https_do_spark() {
        for texto in [
            "http://spark.lucko.me/AbC123",
            "https://spark.lucko.me.evil.com/AbC123",
            "https://spark.lucko.me@evil.com/AbC123",
            "https://evil.com/?https://spark.lucko.me/AbC123",
            "https://spark.lucko.me/",
            "https://spark.lucko.me/AbC123?x=1",
            "https://spark.lucko.me/AbC123#x",
            "https://spark.lucko.me/../../etc",
            "https://spark.lucko.me/AbC 123",
            "javascript:alert(1)//https://spark.lucko.me/AbC123",
            "HTTPS://SPARK.LUCKO.ME/AbC123",
            "https://spark.lucko.me/Ab\u{0}C",
            &format!("https://spark.lucko.me/{}", "a".repeat(65)),
        ] {
            assert_eq!(link_valido(texto), None, "{texto}");
        }
        for texto in maliciosas("urlsWebhook")
            .into_iter()
            .chain(maliciosas("textoServidor"))
            .chain(maliciosas("comandos"))
        {
            assert_eq!(link_valido(&texto), None, "{texto}");
            assert_eq!(link_do_relatorio(&texto), None, "{texto}");
        }
        assert_eq!(link_valido(LINK).as_deref(), Some(LINK));
    }

    #[test]
    fn seguranca_jogador_nao_poe_link_pelo_chat() {
        for linha in [
            "[20:15:01] [Server thread/INFO]: <Fulano1> https://spark.lucko.me/AbC123",
            "[20:15:01] [Server thread/INFO]: [Not Secure] <Fulano1> https://spark.lucko.me/AbC123",
            "[20:15:01] [Server thread/INFO]: [Fulano1] https://spark.lucko.me/AbC123",
            "[20:15:01] [Server thread/INFO]: * Fulano1 https://spark.lucko.me/AbC123",
            "[20:15:01] [Server thread/INFO]: <Fulano1> [⚡] https://spark.lucko.me/AbC123",
            "[20:15:01] [Server thread/INFO]: <Fulano1> An error occurred whilst uploading",
        ] {
            let mut r = em_andamento();
            r.ver_linha(linha, 1010);
            assert!(
                matches!(r.estado(1010), EstadoRelatorio::EmAndamento { .. }),
                "{linha}"
            );
        }
    }
}
