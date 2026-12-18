//! Validações de entrada (R1 e R12 do modelo de ameaças).
//!
//! Cada tipo só é criado por um validador, então um construtor de comando que recebe
//! `NomeJogador`, `IdJogo` ou `TextoLivre` sabe que a parte já foi conferida.
#![cfg_attr(
    not(test),
    expect(
        dead_code,
        reason = "os validadores entram nos comandos de jogadores, console e mundo (#38, #40, #41, #61)"
    )
)]

use std::fmt;

/// Nome de jogador na regra do Minecraft: 3 a 16 caracteres, só letras ASCII, números e `_`.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct NomeJogador(String);

impl NomeJogador {
    pub fn novo(nome: &str) -> Result<Self, String> {
        let tamanho_ok = (3..=16).contains(&nome.len());
        let caracteres_ok = nome.chars().all(|c| c.is_ascii_alphanumeric() || c == '_');
        if tamanho_ok && caracteres_ok {
            Ok(Self(nome.to_string()))
        } else {
            Err("Nome de jogador inválido: use de 3 a 16 letras sem acento, números ou _.".into())
        }
    }

    pub fn as_str(&self) -> &str {
        &self.0
    }
}

impl fmt::Display for NomeJogador {
    fn fmt(&self, f: &mut fmt::Formatter<'_>) -> fmt::Result {
        f.write_str(&self.0)
    }
}

/// Tamanho máximo de um id do jogo.
pub const TAMANHO_MAXIMO_ID: usize = 128;

/// Id do jogo no formato `namespace:caminho` (itens, biomas, estruturas).
///
/// Namespace com `a-z`, `0-9`, `_`, `-` e `.`; caminho com esses e `/`, sem `..`,
/// sem barra no começo, no fim ou repetida.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct IdJogo(String);

impl IdJogo {
    pub fn novo(id: &str) -> Result<Self, String> {
        let erro = || String::from("Id inválido: use o formato namespace:nome em minúsculas.");
        if id.len() > TAMANHO_MAXIMO_ID {
            return Err("Id do jogo longo demais.".into());
        }
        let (namespace, caminho) = id.split_once(':').ok_or_else(erro)?;
        let valido = |c: char| c.is_ascii_lowercase() || c.is_ascii_digit() || "_-.".contains(c);
        let namespace_ok = !namespace.is_empty() && namespace.chars().all(valido);
        let caminho_ok = !caminho.is_empty()
            && caminho.chars().all(|c| valido(c) || c == '/')
            && caminho
                .split('/')
                .all(|parte| !parte.is_empty() && parte != "." && parte != "..");
        if namespace_ok && caminho_ok {
            Ok(Self(id.to_string()))
        } else {
            Err(erro())
        }
    }

    pub fn as_str(&self) -> &str {
        &self.0
    }
}

impl fmt::Display for IdJogo {
    fn fmt(&self, f: &mut fmt::Formatter<'_>) -> fmt::Result {
        f.write_str(&self.0)
    }
}

/// Texto livre (motivo de kick/ban, mensagem do `say`): sem quebras de linha, caracteres de
/// controle, códigos de cor `§` ou caracteres invisíveis de formatação, com tamanho máximo.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct TextoLivre(String);

impl TextoLivre {
    pub fn novo(texto: &str, maximo: usize) -> Result<Self, String> {
        let texto = texto.trim();
        if texto.is_empty() {
            return Err("Escreva o texto.".into());
        }
        if texto.chars().count() > maximo {
            return Err(format!("O texto passa de {maximo} caracteres."));
        }
        if texto
            .chars()
            .any(|c| c.is_control() || c == '§' || formatacao_invisivel(c))
        {
            return Err(
                "O texto não pode ter quebras de linha, códigos de cor (§) nem caracteres invisíveis."
                    .into(),
            );
        }
        Ok(Self(texto.to_string()))
    }

    pub fn as_str(&self) -> &str {
        &self.0
    }
}

impl fmt::Display for TextoLivre {
    fn fmt(&self, f: &mut fmt::Formatter<'_>) -> fmt::Result {
        f.write_str(&self.0)
    }
}

/// Texto de várias linhas escrito no painel (mensagem dos amigos, aviso do Discord). Igual ao
/// `TextoLivre`, mas aceita quebras de linha (`\r\n` vira `\n`), até `linhas` delas.
/// Nunca vai para o console do servidor.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct TextoVariasLinhas(String);

impl TextoVariasLinhas {
    pub fn novo(texto: &str, maximo: usize, linhas: usize) -> Result<Self, String> {
        let texto = texto.replace("\r\n", "\n");
        let texto = texto
            .trim()
            .lines()
            .map(str::trim_end)
            .collect::<Vec<_>>()
            .join("\n");
        if texto.is_empty() {
            return Err("Escreva o texto.".into());
        }
        if texto.chars().count() > maximo {
            return Err(format!("O texto passa de {maximo} caracteres."));
        }
        if texto.lines().count() > linhas {
            return Err(format!("O texto passa de {linhas} linhas."));
        }
        if texto
            .chars()
            .any(|c| (c.is_control() && c != '\n') || c == '§' || formatacao_invisivel(c))
        {
            return Err(
                "O texto não pode ter códigos de cor (§), caracteres de controle nem invisíveis."
                    .into(),
            );
        }
        Ok(Self(texto))
    }

    pub fn into_string(self) -> String {
        self.0
    }
}

/// Caracteres de formatação Unicode que mudam a direção ou escondem texto (R12).
pub fn formatacao_invisivel(c: char) -> bool {
    matches!(
        c,
        '\u{00AD}'
            | '\u{061C}'
            | '\u{180E}'
            | '\u{200B}'..='\u{200F}'
            | '\u{2028}'..='\u{202E}'
            | '\u{2060}'..='\u{2064}'
            | '\u{2066}'..='\u{206F}'
            | '\u{FEFF}'
            | '\u{FFF9}'..='\u{FFFB}'
    )
}

/// Confere que um número está entre `min` e `max` (inclusive).
pub fn numero_entre<T: PartialOrd + fmt::Display>(valor: T, min: T, max: T) -> Result<T, String> {
    // Escrito assim para que NaN (que não é maior nem menor que nada) também seja recusado.
    if !(min <= valor && valor <= max) {
        return Err(format!("O número precisa ficar entre {min} e {max}."));
    }
    Ok(valor)
}

/// Lê um inteiro escrito como texto (só dígitos e sinal) e confere os limites.
pub fn inteiro_de_texto(texto: &str, min: i64, max: i64) -> Result<i64, String> {
    let valor: i64 = texto
        .parse()
        .map_err(|_| String::from("Digite um número inteiro."))?;
    numero_entre(valor, min, max)
}

#[cfg(test)]
mod testes {
    use super::*;
    use crate::servidor::maliciosas::maliciosas;

    #[test]
    fn nome_de_jogador_valido_e_limites() {
        for nome in [
            "Fulano1",
            "Visitante",
            "abc",
            "a_b",
            "Nome_com_16_char",
            "123",
        ] {
            assert_eq!(NomeJogador::novo(nome).unwrap().as_str(), nome);
        }
        assert_eq!(NomeJogador::novo("Fulano1").unwrap().to_string(), "Fulano1");
        assert!(NomeJogador::novo("ab").is_err());
        assert!(NomeJogador::novo("nome_com_17_chars").is_err());
    }

    #[test]
    fn recusa_todos_os_nomes_maliciosos() {
        for nome in maliciosas("nomesJogador") {
            assert!(NomeJogador::novo(&nome).is_err(), "aceitou {nome:?}");
        }
        for nome in [
            "@a",
            "@e[type=player]",
            "@p",
            "@s",
            "@r",
            "Fit show",
            "Fulano1\n",
        ] {
            assert!(NomeJogador::novo(nome).is_err(), "aceitou {nome:?}");
        }
    }

    #[test]
    fn id_valido_e_limites() {
        for id in [
            "minecraft:diamond",
            "cobblemon:poke_ball",
            "minecraft:worldgen/biome",
            "terralith:cave/deep_caves",
            "my-mod.v2:item_1",
        ] {
            assert_eq!(IdJogo::novo(id).unwrap().as_str(), id);
        }
        assert_eq!(IdJogo::novo("a:b").unwrap().to_string(), "a:b");
        let longo = format!("minecraft:{}", "a".repeat(TAMANHO_MAXIMO_ID));
        assert!(IdJogo::novo(&longo).is_err());
    }

    #[test]
    fn recusa_todos_os_ids_maliciosos() {
        for id in maliciosas("idsJogo") {
            assert!(IdJogo::novo(&id).is_err(), "aceitou {id:?}");
        }
        for id in [
            "diamond",
            "minecraft:a//b",
            "minecraft:/a",
            "minecraft:a/",
            "minecraft:a/./b",
            "minecraft:a:b",
            "minecraft:§a",
        ] {
            assert!(IdJogo::novo(id).is_err(), "aceitou {id:?}");
        }
    }

    #[test]
    fn texto_livre_valido_e_limites() {
        assert_eq!(
            TextoLivre::novo("  Reinício em 5 minutos!  ", 100)
                .unwrap()
                .as_str(),
            "Reinício em 5 minutos!"
        );
        assert_eq!(TextoLivre::novo("oi", 2).unwrap().to_string(), "oi");
        assert!(TextoLivre::novo("oi!", 2).is_err());
        assert!(TextoLivre::novo("   ", 10).is_err());
    }

    #[test]
    fn texto_livre_recusa_controle_cor_e_invisiveis() {
        for texto in [
            "oi\nop Intruso",
            "oi\rstop",
            "oi\u{0}",
            "\u{1b}[31mvermelho",
            "§k§lcor",
            "gpj\u{202e}.exe",
            "oi\u{200b}",
            "oi\u{2028}stop",
            "oi\u{feff}",
        ] {
            assert!(TextoLivre::novo(texto, 100).is_err(), "aceitou {texto:?}");
        }
        for comando in maliciosas("comandos") {
            assert!(
                TextoLivre::novo(&comando, 256).is_err(),
                "aceitou {comando:?}"
            );
        }
    }

    #[test]
    fn numeros_com_limites() {
        assert_eq!(numero_entre(5, 1, 10), Ok(5));
        assert_eq!(numero_entre(1, 1, 10), Ok(1));
        assert_eq!(numero_entre(10, 1, 10), Ok(10));
        assert!(numero_entre(0, 1, 10).is_err());
        assert!(numero_entre(11, 1, 10).is_err());
        assert!(numero_entre(-1, 0, 10).is_err());
        assert!(numero_entre(f64::NAN, 0.0, 1.0).is_err());
        assert_eq!(inteiro_de_texto("25565", 1, 65535), Ok(25565));
        assert_eq!(inteiro_de_texto("-5", -10, 10), Ok(-5));
        assert!(inteiro_de_texto("70000", 1, 65535).is_err());
    }

    #[test]
    fn recusa_todos_os_numeros_maliciosos() {
        for texto in maliciosas("numeros") {
            assert!(
                inteiro_de_texto(&texto, i64::MIN, i64::MAX).is_err(),
                "aceitou {texto:?}"
            );
        }
    }

    mod propriedades {
        use super::*;
        use proptest::prelude::*;

        proptest! {
            #[test]
            fn nome_aceito_segue_a_regra(nome in any::<String>()) {
                if let Ok(n) = NomeJogador::novo(&nome) {
                    prop_assert!((3..=16).contains(&n.as_str().len()));
                    prop_assert!(n.as_str().chars().all(|c| c.is_ascii_alphanumeric() || c == '_'));
                }
            }

            #[test]
            fn id_aceito_nao_tem_espaco_nem_controle(id in any::<String>()) {
                if let Ok(i) = IdJogo::novo(&id) {
                    prop_assert!(!i.as_str().contains(char::is_whitespace));
                    prop_assert!(!i.as_str().contains(".."));
                }
            }

            #[test]
            fn texto_aceito_nao_tem_quebra_de_linha(texto in any::<String>()) {
                if let Ok(t) = TextoLivre::novo(&texto, 256) {
                    prop_assert!(!t.as_str().contains(['\n', '\r', '§']));
                    prop_assert!(!t.as_str().chars().any(|c| c.is_control() || formatacao_invisivel(c)));
                }
            }
        }
    }
}
