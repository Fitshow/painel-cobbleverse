//! Comandos do console: `normalizar` para o console livre e construtores tipados para o resto.
//!
//! Os construtores só aceitam partes já validadas (`NomeJogador`, `IdJogo`, `TextoLivre`,
//! números conferidos aqui), nunca texto solto, e o resultado ainda passa por `normalizar`.
#![cfg_attr(
    not(test),
    expect(
        dead_code,
        reason = "os construtores entram nos comandos de jogadores, console e mundo (#38, #40, #41, #61)"
    )
)]

use super::validacao::{IdJogo, NomeJogador, TextoLivre, numero_entre};

/// Tamanho máximo aceito para um comando de console.
pub const TAMANHO_MAXIMO: usize = 256;

/// Normaliza um comando antes de mandá-lo ao console do servidor.
///
/// Remove a barra inicial e espaços nas pontas e recusa quebras de linha e outros
/// caracteres de controle, que permitiriam enfiar vários comandos em um só envio.
pub fn normalizar(comando: &str) -> Result<String, String> {
    // Tira todas as barras e espaços do começo (`//list` e `/ /list` viram `list`).
    let limpo = comando
        .trim_start_matches(|c: char| c == '/' || c.is_whitespace())
        .trim_end();
    if limpo.is_empty() {
        return Err("Digite um comando.".into());
    }
    if limpo.chars().any(char::is_control) {
        return Err("O comando não pode ter quebras de linha nem caracteres de controle.".into());
    }
    if limpo.chars().count() > TAMANHO_MAXIMO {
        return Err(format!("O comando passa de {TAMANHO_MAXIMO} caracteres."));
    }
    Ok(limpo.to_string())
}

/// Comando pronto para o console: só sai de `normalizar` ou de um construtor.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct Comando(String);

impl Comando {
    /// Console livre: o texto digitado passa por `normalizar`.
    pub fn livre(texto: &str) -> Result<Self, String> {
        normalizar(texto).map(Self)
    }

    pub fn as_str(&self) -> &str {
        &self.0
    }

    fn montar(partes: &[&str]) -> Result<Self, String> {
        Self::livre(&partes.join(" "))
    }
}

/// Quantidade máxima do `give`: o inventário inteiro (36 espaços de 64).
pub const QUANTIDADE_MAXIMA_GIVE: u32 = 2304;
/// Limite horizontal do mundo do Minecraft (borda do mundo).
pub const LIMITE_HORIZONTAL: i32 = 30_000_000;
/// Altura mínima e máxima aceitas no teleporte.
pub const ALTURA_MINIMA: i32 = -64;
pub const ALTURA_MAXIMA: i32 = 320;
/// Tamanho máximo do motivo de kick/ban e da mensagem do `say`.
pub const TAMANHO_MAXIMO_TEXTO: usize = 200;

/// Coordenadas de bloco para o teleporte.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub struct Coordenadas {
    pub x: i32,
    pub y: i32,
    pub z: i32,
}

/// Lista controlada pelo painel (whitelist, OPs).
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum Lista {
    AdicionarWhitelist,
    RemoverWhitelist,
    DarOp,
    TirarOp,
}

/// Modo de jogo do `/gamemode`.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum ModoJogo {
    Aventura,
    Criativo,
    Sobrevivencia,
    Espectador,
}

/// O que procurar no `/locate`.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum Alvo {
    Estrutura,
    Bioma,
}

/// `give <jogador> <item> <quantidade>`.
pub fn give(jogador: &NomeJogador, item: &IdJogo, quantidade: u32) -> Result<Comando, String> {
    let quantidade = numero_entre(quantidade, 1, QUANTIDADE_MAXIMA_GIVE)?.to_string();
    Comando::montar(&["give", jogador.as_str(), item.as_str(), &quantidade])
}

/// `tp <jogador> <destino>`: leva um jogador até outro.
pub fn tp_para_jogador(jogador: &NomeJogador, destino: &NomeJogador) -> Result<Comando, String> {
    Comando::montar(&["tp", jogador.as_str(), destino.as_str()])
}

/// `tp <jogador> <x> <y> <z>`, dentro da borda do mundo.
pub fn tp_para_coordenadas(jogador: &NomeJogador, c: Coordenadas) -> Result<Comando, String> {
    let x = numero_entre(c.x, -LIMITE_HORIZONTAL, LIMITE_HORIZONTAL)?.to_string();
    let y = numero_entre(c.y, ALTURA_MINIMA, ALTURA_MAXIMA)?.to_string();
    let z = numero_entre(c.z, -LIMITE_HORIZONTAL, LIMITE_HORIZONTAL)?.to_string();
    Comando::montar(&["tp", jogador.as_str(), &x, &y, &z])
}

/// `kick <jogador> [motivo]`.
pub fn kick(jogador: &NomeJogador, motivo: Option<&TextoLivre>) -> Result<Comando, String> {
    com_motivo("kick", jogador, motivo)
}

/// `ban <jogador> [motivo]`.
pub fn ban(jogador: &NomeJogador, motivo: Option<&TextoLivre>) -> Result<Comando, String> {
    com_motivo("ban", jogador, motivo)
}

/// `pardon <jogador>`: tira o banimento.
pub fn pardon(jogador: &NomeJogador) -> Result<Comando, String> {
    Comando::montar(&["pardon", jogador.as_str()])
}

/// `whitelist add|remove <jogador>` e `op|deop <jogador>`.
pub fn lista(acao: Lista, jogador: &NomeJogador) -> Result<Comando, String> {
    let inicio: &[&str] = match acao {
        Lista::AdicionarWhitelist => &["whitelist", "add"],
        Lista::RemoverWhitelist => &["whitelist", "remove"],
        Lista::DarOp => &["op"],
        Lista::TirarOp => &["deop"],
    };
    let mut partes = inicio.to_vec();
    partes.push(jogador.as_str());
    Comando::montar(&partes)
}

/// `whitelist on|off`: liga ou desliga a whitelist.
pub fn whitelist_ligada(ligada: bool) -> Result<Comando, String> {
    Comando::montar(&["whitelist", if ligada { "on" } else { "off" }])
}

/// `gamemode <modo> <jogador>`.
pub fn gamemode(modo: ModoJogo, jogador: &NomeJogador) -> Result<Comando, String> {
    let modo = match modo {
        ModoJogo::Aventura => "adventure",
        ModoJogo::Criativo => "creative",
        ModoJogo::Sobrevivencia => "survival",
        ModoJogo::Espectador => "spectator",
    };
    Comando::montar(&["gamemode", modo, jogador.as_str()])
}

/// `say <mensagem>`.
pub fn say(mensagem: &TextoLivre) -> Result<Comando, String> {
    let mensagem = limitar(mensagem)?;
    Comando::montar(&["say", mensagem])
}

/// `locate structure|biome <id>`.
pub fn locate(alvo: Alvo, id: &IdJogo) -> Result<Comando, String> {
    let tipo = match alvo {
        Alvo::Estrutura => "structure",
        Alvo::Bioma => "biome",
    };
    Comando::montar(&["locate", tipo, id.as_str()])
}

fn com_motivo(
    acao: &str,
    jogador: &NomeJogador,
    motivo: Option<&TextoLivre>,
) -> Result<Comando, String> {
    match motivo {
        Some(motivo) => Comando::montar(&[acao, jogador.as_str(), limitar(motivo)?]),
        None => Comando::montar(&[acao, jogador.as_str()]),
    }
}

fn limitar(texto: &TextoLivre) -> Result<&str, String> {
    if texto.as_str().chars().count() > TAMANHO_MAXIMO_TEXTO {
        return Err(format!(
            "O texto passa de {TAMANHO_MAXIMO_TEXTO} caracteres."
        ));
    }
    Ok(texto.as_str())
}

#[cfg(test)]
mod testes {
    use super::*;

    fn jogador(nome: &str) -> NomeJogador {
        NomeJogador::novo(nome).unwrap()
    }

    fn id(texto: &str) -> IdJogo {
        IdJogo::novo(texto).unwrap()
    }

    fn texto(t: &str) -> TextoLivre {
        TextoLivre::novo(t, 1000).unwrap()
    }

    #[test]
    fn console_livre_usa_normalizar() {
        assert_eq!(Comando::livre(" /list ").unwrap().as_str(), "list");
        assert!(Comando::livre("say oi\nstop").is_err());
    }

    #[test]
    fn give_monta_e_confere_quantidade() {
        let cmd = give(&jogador("Visitante"), &id("minecraft:shears"), 72).unwrap();
        assert_eq!(cmd.as_str(), "give Visitante minecraft:shears 72");
        assert!(give(&jogador("Fulano1"), &id("minecraft:dirt"), 1).is_ok());
        assert!(
            give(
                &jogador("Fulano1"),
                &id("minecraft:dirt"),
                QUANTIDADE_MAXIMA_GIVE
            )
            .is_ok()
        );
        assert!(give(&jogador("Fulano1"), &id("minecraft:dirt"), 0).is_err());
        assert!(
            give(
                &jogador("Fulano1"),
                &id("minecraft:dirt"),
                QUANTIDADE_MAXIMA_GIVE + 1
            )
            .is_err()
        );
        assert!(give(&jogador("Fulano1"), &id("minecraft:dirt"), u32::MAX).is_err());
    }

    #[test]
    fn tp_para_jogador_e_coordenadas() {
        assert_eq!(
            tp_para_jogador(&jogador("Fulano1"), &jogador("Visitante"))
                .unwrap()
                .as_str(),
            "tp Fulano1 Visitante"
        );
        let c = Coordenadas {
            x: -120,
            y: 64,
            z: 3500,
        };
        assert_eq!(
            tp_para_coordenadas(&jogador("Fulano1"), c)
                .unwrap()
                .as_str(),
            "tp Fulano1 -120 64 3500"
        );
        let borda = Coordenadas {
            x: LIMITE_HORIZONTAL,
            y: ALTURA_MINIMA,
            z: -LIMITE_HORIZONTAL,
        };
        assert!(tp_para_coordenadas(&jogador("Fulano1"), borda).is_ok());
        for fora in [
            Coordenadas {
                x: LIMITE_HORIZONTAL + 1,
                y: 0,
                z: 0,
            },
            Coordenadas {
                x: 0,
                y: ALTURA_MAXIMA + 1,
                z: 0,
            },
            Coordenadas {
                x: 0,
                y: ALTURA_MINIMA - 1,
                z: 0,
            },
            Coordenadas {
                x: 0,
                y: 0,
                z: i32::MIN,
            },
        ] {
            assert!(
                tp_para_coordenadas(&jogador("Fulano1"), fora).is_err(),
                "aceitou {fora:?}"
            );
        }
    }

    #[test]
    fn kick_ban_e_pardon() {
        assert_eq!(
            kick(&jogador("Fulano1"), None).unwrap().as_str(),
            "kick Fulano1"
        );
        assert_eq!(
            kick(&jogador("Fulano1"), Some(&texto("Reinício")))
                .unwrap()
                .as_str(),
            "kick Fulano1 Reinício"
        );
        assert_eq!(
            ban(&jogador("Fulano1"), Some(&texto("griefing no spawn")))
                .unwrap()
                .as_str(),
            "ban Fulano1 griefing no spawn"
        );
        assert_eq!(
            ban(&jogador("Fulano1"), None).unwrap().as_str(),
            "ban Fulano1"
        );
        assert_eq!(
            pardon(&jogador("Fulano1")).unwrap().as_str(),
            "pardon Fulano1"
        );
    }

    #[test]
    fn whitelist_e_op() {
        let j = jogador("Fulano1");
        assert_eq!(
            lista(Lista::AdicionarWhitelist, &j).unwrap().as_str(),
            "whitelist add Fulano1"
        );
        assert_eq!(
            lista(Lista::RemoverWhitelist, &j).unwrap().as_str(),
            "whitelist remove Fulano1"
        );
        assert_eq!(lista(Lista::DarOp, &j).unwrap().as_str(), "op Fulano1");
        assert_eq!(lista(Lista::TirarOp, &j).unwrap().as_str(), "deop Fulano1");
    }

    #[test]
    fn liga_e_desliga_a_whitelist() {
        assert_eq!(whitelist_ligada(true).unwrap().as_str(), "whitelist on");
        assert_eq!(whitelist_ligada(false).unwrap().as_str(), "whitelist off");
    }

    #[test]
    fn gamemode_nos_quatro_modos() {
        let em = |modo| gamemode(modo, &jogador("Fulano1")).unwrap();
        assert_eq!(
            em(ModoJogo::Aventura).as_str(),
            "gamemode adventure Fulano1"
        );
        assert_eq!(em(ModoJogo::Criativo).as_str(), "gamemode creative Fulano1");
        assert_eq!(
            em(ModoJogo::Sobrevivencia).as_str(),
            "gamemode survival Fulano1"
        );
        assert_eq!(
            em(ModoJogo::Espectador).as_str(),
            "gamemode spectator Fulano1"
        );
    }

    #[test]
    fn say_e_locate() {
        assert_eq!(
            say(&texto("Reinício em 5 min")).unwrap().as_str(),
            "say Reinício em 5 min"
        );
        assert_eq!(
            locate(Alvo::Estrutura, &id("cobblemon:fossil"))
                .unwrap()
                .as_str(),
            "locate structure cobblemon:fossil"
        );
        assert_eq!(
            locate(Alvo::Bioma, &id("minecraft:cherry_grove"))
                .unwrap()
                .as_str(),
            "locate biome minecraft:cherry_grove"
        );
    }

    #[test]
    fn texto_acima_do_limite_e_recusado() {
        let longo = texto(&"a".repeat(TAMANHO_MAXIMO_TEXTO + 1));
        assert!(say(&longo).is_err());
        assert!(kick(&jogador("Fulano1"), Some(&longo)).is_err());
        assert!(say(&texto(&"a".repeat(TAMANHO_MAXIMO_TEXTO))).is_ok());
    }

    #[test]
    fn seletores_e_entradas_maliciosas_nao_viram_partes() {
        use crate::servidor::maliciosas::maliciosas;
        for nome in maliciosas("nomesJogador") {
            assert!(NomeJogador::novo(&nome).is_err(), "aceitou {nome:?}");
        }
        for item in maliciosas("idsJogo") {
            assert!(IdJogo::novo(&item).is_err(), "aceitou {item:?}");
        }
        for comando in maliciosas("comandos") {
            assert!(Comando::livre(&comando).is_err(), "aceitou {comando:?}");
        }
    }

    #[test]
    fn tira_barra_e_espacos() {
        assert_eq!(normalizar("  /list ").unwrap(), "list");
        assert_eq!(normalizar("//list").unwrap(), "list");
        assert_eq!(normalizar("/ /list").unwrap(), "list");
        assert_eq!(
            normalizar("give Visitante minecraft:shears 72").unwrap(),
            "give Visitante minecraft:shears 72"
        );
    }

    #[test]
    fn recusa_vazio() {
        assert!(normalizar("   ").is_err());
        assert!(normalizar("/").is_err());
        assert!(normalizar("//").is_err());
        assert!(normalizar("/ / ").is_err());
    }

    #[test]
    fn recusa_varios_comandos_em_um() {
        assert!(normalizar("say oi\nstop").is_err());
        assert!(normalizar("say oi\rstop").is_err());
    }

    #[test]
    fn recusa_comando_longo() {
        assert!(normalizar(&"a".repeat(TAMANHO_MAXIMO + 1)).is_err());
        assert!(normalizar(&"a".repeat(TAMANHO_MAXIMO)).is_ok());
    }

    mod propriedades {
        use super::*;
        use proptest::prelude::*;

        proptest! {
            /// R1: nenhum construtor gera texto com `\n` ou `\r`.
            #[test]
            fn construtores_nunca_geram_quebra_de_linha(
                nome in "[A-Za-z0-9_]{3,16}",
                destino in "[A-Za-z0-9_]{3,16}",
                item in "[a-z0-9_.-]{1,10}:[a-z0-9_][a-z0-9_.-]{0,9}(/[a-z0-9_][a-z0-9_.-]{0,9}){0,2}",
                quantidade in any::<u32>(),
                x in any::<i32>(),
                y in any::<i32>(),
                z in any::<i32>(),
                motivo in any::<String>(),
            ) {
                let j = NomeJogador::novo(&nome).unwrap();
                let d = NomeJogador::novo(&destino).unwrap();
                let i = IdJogo::novo(&item).unwrap();
                let m = TextoLivre::novo(&motivo, 1000).ok();
                let resultados = [
                    give(&j, &i, quantidade),
                    tp_para_jogador(&j, &d),
                    tp_para_coordenadas(&j, Coordenadas { x, y, z }),
                    kick(&j, m.as_ref()),
                    ban(&j, m.as_ref()),
                    pardon(&j),
                    lista(Lista::AdicionarWhitelist, &j),
                    lista(Lista::DarOp, &j),
                    locate(Alvo::Bioma, &i),
                ];
                let say_resultado = m.as_ref().map(say);
                for cmd in resultados.into_iter().chain(say_resultado).flatten() {
                    prop_assert!(!cmd.as_str().contains(['\n', '\r']));
                    prop_assert!(!cmd.as_str().chars().any(char::is_control));
                    prop_assert!(cmd.as_str().chars().count() <= TAMANHO_MAXIMO);
                }
            }
            /// R1: nenhuma saída aceita contém quebra de linha ou caractere de controle.
            #[test]
            fn saida_nunca_tem_quebra_de_linha(entrada in any::<String>()) {
                if let Ok(saida) = normalizar(&entrada) {
                    prop_assert!(!saida.contains('\n') && !saida.contains('\r'));
                    prop_assert!(!saida.chars().any(char::is_control));
                }
            }

            /// A saída aceita nunca é vazia, não começa com `/` nem espaço e respeita o limite.
            #[test]
            fn saida_aceita_respeita_o_formato(entrada in any::<String>()) {
                if let Ok(saida) = normalizar(&entrada) {
                    prop_assert!(!saida.is_empty());
                    prop_assert!(!saida.starts_with('/'));
                    prop_assert_eq!(saida.trim(), saida.as_str());
                    prop_assert!(saida.chars().count() <= TAMANHO_MAXIMO);
                }
            }

            /// Normalizar duas vezes dá o mesmo resultado (exceto `//x`, que perde só uma barra por vez).
            #[test]
            fn normalizar_e_idempotente(entrada in "[a-zA-Z0-9_:. ]{1,64}") {
                if let Ok(saida) = normalizar(&entrada) {
                    prop_assert_eq!(normalizar(&saida), Ok(saida.clone()));
                }
            }

            /// Uma quebra de linha ou caractere de controle no meio do comando faz ele ser recusado.
            #[test]
            fn quebra_de_linha_no_meio_e_recusada(
                antes in "[a-z][a-z ]{0,19}",
                quebra in prop::sample::select(vec!['\n', '\r', '\u{0}', '\u{1b}', '\u{85}']),
                depois in "[a-z]{1,20}",
            ) {
                let entrada = format!("{antes}{quebra}{depois}");
                prop_assert!(normalizar(&entrada).is_err());
            }
        }
    }
}
