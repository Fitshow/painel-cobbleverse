use std::collections::BTreeMap;
use std::fs;
use std::path::Path;

use crate::seguranca::caminho::resolver_dentro;

/// Nome fixo do arquivo lido dentro da pasta do servidor.
pub const ARQUIVO: &str = "server.properties";

/// Interpreta o conteúdo de um `server.properties` (formato chave=valor, `#` para comentários).
pub fn interpretar(conteudo: &str) -> BTreeMap<String, String> {
    conteudo
        .lines()
        .filter_map(chave_e_valor)
        .map(|(chave, valor)| (chave.to_string(), desescapar(valor)))
        .collect()
}

/// Chave e valor cru de uma linha, ou `None` para comentário e linha vazia.
fn chave_e_valor(linha: &str) -> Option<(&str, &str)> {
    let linha = linha.trim();
    if linha.is_empty() || linha.starts_with('#') || linha.starts_with('!') {
        return None;
    }
    let (chave, valor) = linha.split_once('=')?;
    Some((chave.trim(), valor.trim()))
}

/// Desfaz os escapes do formato `.properties` (`\\`, `\:`, `\=`, `\#`, `\!`, `\t`, `\n`, `\uXXXX`).
pub fn desescapar(valor: &str) -> String {
    let mut saida = String::with_capacity(valor.len());
    // Unidades UTF-16 de `\uXXXX` seguidos, para juntar os pares (emoji e afins).
    let mut unidades: Vec<u16> = Vec::new();
    let despejar = |unidades: &mut Vec<u16>, saida: &mut String| {
        for c in char::decode_utf16(unidades.drain(..)) {
            match c {
                Ok(letra) => saida.push(letra),
                Err(e) => saida.push_str(&format!("\\u{:04X}", e.unpaired_surrogate())),
            }
        }
    };
    let mut chars = valor.chars().peekable();
    while let Some(c) = chars.next() {
        if c == '\\' && chars.peek() == Some(&'u') {
            let resto: String = chars.clone().skip(1).take(4).collect();
            if let (4, Ok(unidade)) = (resto.len(), u16::from_str_radix(&resto, 16)) {
                chars.nth(4);
                unidades.push(unidade);
                continue;
            }
        }
        despejar(&mut unidades, &mut saida);
        if c != '\\' {
            saida.push(c);
            continue;
        }
        match chars.next() {
            Some('t') => saida.push('\t'),
            Some('n') => saida.push('\n'),
            Some('r') => saida.push('\r'),
            // `\u` sem 4 dígitos hexadecimais fica como está.
            Some('u') => saida.push_str("\\u"),
            Some(outro) => saida.push(outro),
            None => saida.push('\\'),
        }
    }
    despejar(&mut unidades, &mut saida);
    saida
}

/// Escreve um valor no formato `.properties` só com ASCII: `\\`, `\:`, `\=`, e `\uXXXX` para o resto.
pub fn escapar(valor: &str) -> String {
    let mut saida = String::with_capacity(valor.len());
    for c in valor.chars() {
        match c {
            '\\' => saida.push_str("\\\\"),
            ':' => saida.push_str("\\:"),
            '=' => saida.push_str("\\="),
            ' '..='~' => saida.push(c),
            _ => {
                let mut unidades = [0u16; 2];
                for unidade in c.encode_utf16(&mut unidades) {
                    saida.push_str(&format!("\\u{unidade:04X}"));
                }
            }
        }
    }
    saida
}

/// Como um valor editável é validado.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum Tipo {
    Lista(&'static [&'static str]),
    Inteiro { min: u32, max: u32 },
    Booleano,
    Texto { max: usize },
}

/// Uma chave que a tela Configurações pode mudar.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub struct Regra {
    pub chave: &'static str,
    pub tipo: Tipo,
    /// Dá para aplicar com o servidor ligado, por comando, sem reiniciar.
    pub ao_vivo: bool,
}

/// Só estas chaves são gravadas pelo painel. `enable-rcon`, `rcon.password`, `rcon.port`,
/// `server-port`, `level-name` e as outras ficam fora de propósito.
pub const EDITAVEIS: &[Regra] = &[
    Regra {
        chave: "difficulty",
        tipo: Tipo::Lista(&["peaceful", "easy", "normal", "hard"]),
        ao_vivo: true,
    },
    Regra {
        chave: "gamemode",
        tipo: Tipo::Lista(&["survival", "creative", "adventure", "spectator"]),
        ao_vivo: true,
    },
    Regra {
        chave: "pvp",
        tipo: Tipo::Booleano,
        ao_vivo: false,
    },
    Regra {
        chave: "enable-command-block",
        tipo: Tipo::Booleano,
        ao_vivo: false,
    },
    Regra {
        chave: "max-players",
        tipo: Tipo::Inteiro { min: 1, max: 100 },
        ao_vivo: false,
    },
    Regra {
        chave: "view-distance",
        tipo: Tipo::Inteiro { min: 2, max: 32 },
        ao_vivo: false,
    },
    Regra {
        chave: "simulation-distance",
        tipo: Tipo::Inteiro { min: 2, max: 32 },
        ao_vivo: false,
    },
    Regra {
        chave: "motd",
        tipo: Tipo::Texto { max: 150 },
        ao_vivo: false,
    },
];

pub fn regra(chave: &str) -> Option<&'static Regra> {
    EDITAVEIS.iter().find(|r| r.chave == chave)
}

/// Valida um valor da tela e devolve a forma gravada (sem espaços nas pontas).
pub fn validar(chave: &str, valor: &str) -> Result<String, String> {
    let regra =
        regra(chave).ok_or_else(|| format!("A chave {chave} não pode ser editada pelo painel."))?;
    if valor.chars().any(char::is_control) {
        return Err(format!(
            "O valor de {chave} não pode ter quebra de linha nem caractere de controle."
        ));
    }
    let valor = valor.trim();
    match regra.tipo {
        Tipo::Lista(opcoes) if opcoes.contains(&valor) => Ok(valor.into()),
        Tipo::Lista(opcoes) => Err(format!(
            "Valor inválido para {chave}: use {}.",
            opcoes.join(", ")
        )),
        Tipo::Booleano if valor == "true" || valor == "false" => Ok(valor.into()),
        Tipo::Booleano => Err(format!("Valor inválido para {chave}: use true ou false.")),
        Tipo::Inteiro { min, max } => match valor.parse::<u32>() {
            Ok(n) if (min..=max).contains(&n) && valor.bytes().all(|b| b.is_ascii_digit()) => {
                Ok(n.to_string())
            }
            _ => Err(format!(
                "Valor inválido para {chave}: use um número de {min} a {max}."
            )),
        },
        Tipo::Texto { max } if valor.chars().count() <= max => Ok(valor.into()),
        Tipo::Texto { max } => Err(format!("O valor de {chave} pode ter até {max} caracteres.")),
    }
}

/// Novo conteúdo com as mudanças validadas e as chaves que de fato mudaram. Linhas, comentários
/// e ordem ficam iguais; uma chave que não existe entra no fim.
pub fn aplicar(
    conteudo: &str,
    mudancas: &BTreeMap<String, String>,
) -> Result<(String, Vec<String>), String> {
    let mut validadas = BTreeMap::new();
    for (chave, valor) in mudancas {
        validadas.insert(chave.as_str(), validar(chave, valor)?);
    }
    Ok(substituir(conteudo, &validadas))
}

/// Troca (ou acrescenta) as chaves já validadas, mantendo o resto do arquivo como está.
pub(crate) fn substituir(
    conteudo: &str,
    validadas: &BTreeMap<&str, String>,
) -> (String, Vec<String>) {
    let quebra = if conteudo.contains("\r\n") {
        "\r\n"
    } else {
        "\n"
    };
    let mut alteradas = Vec::new();
    let mut vistas = Vec::new();
    let mut linhas: Vec<String> = conteudo
        .lines()
        .map(|linha| {
            let Some((chave, antigo)) = chave_e_valor(linha) else {
                return linha.to_string();
            };
            let Some(novo) = validadas.get(chave) else {
                return linha.to_string();
            };
            vistas.push(chave.to_string());
            if desescapar(antigo) == *novo {
                return linha.to_string();
            }
            alteradas.push(chave.to_string());
            format!("{chave}={}", escapar(novo))
        })
        .collect();
    for (chave, novo) in validadas {
        if !vistas.iter().any(|v| v == chave) {
            alteradas.push((*chave).to_string());
            linhas.push(format!("{chave}={}", escapar(novo)));
        }
    }
    let mut saida = linhas.join(quebra);
    if conteudo.ends_with('\n') || conteudo.is_empty() {
        saida.push_str(quebra);
    }
    alteradas.sort();
    (saida, alteradas)
}

/// Comando que aplica a chave com o servidor ligado, se houver.
pub fn comando_ao_vivo(chave: &str, valor: &str) -> Option<String> {
    match chave {
        "difficulty" => Some(format!("difficulty {valor}")),
        "gamemode" => Some(format!("defaultgamemode {valor}")),
        _ => None,
    }
}

/// Lê o `server.properties` da pasta informada.
///
/// O arquivo passa pela guarda de caminhos com o nome fixo, para que o frontend não consiga
/// pedir a leitura de um caminho arbitrário. Os erros não mostram caminhos internos.
pub fn ler_da_pasta(pasta: &Path) -> Result<BTreeMap<String, String>, String> {
    let caminho = resolver_dentro(pasta, ARQUIVO)?;
    let conteudo = fs::read_to_string(&caminho)
        .map_err(|_| format!("Não foi possível ler o {ARQUIVO} do servidor."))?;
    Ok(interpretar(&conteudo))
}

#[cfg(test)]
mod testes {
    use super::*;
    use crate::servidor::maliciosas::maliciosas;
    use proptest::prelude::*;

    const EXEMPLO: &str = "#Minecraft server properties\n#Thu Dec 10 18:00:00 BRT 2026\nenable-rcon=true\ndifficulty=easy\ngamemode=survival\nmax-players=20\nmotd=COBBLEVERSE dos amigos\nrcon.password=segredo\npvp=true\nresource-pack=https\\://x\nview-distance=10\n";

    fn mapa(pares: &[(&str, &str)]) -> BTreeMap<String, String> {
        pares
            .iter()
            .map(|(c, v)| (c.to_string(), v.to_string()))
            .collect()
    }

    #[test]
    fn ida_e_volta_sem_perder_linhas() {
        let (saida, alteradas) = aplicar(
            EXEMPLO,
            &mapa(&[
                ("difficulty", "normal"),
                ("max-players", "12"),
                ("pvp", "true"),
            ]),
        )
        .unwrap();
        assert_eq!(alteradas, ["difficulty", "max-players"]);
        assert_eq!(
            saida,
            EXEMPLO
                .replace("difficulty=easy", "difficulty=normal")
                .replace("max-players=20", "max-players=12")
        );
        assert_eq!(interpretar(&saida)["rcon.password"], "segredo");
        assert_eq!(interpretar(&saida)["resource-pack"], "https://x");
        let (de_novo, nenhuma) = aplicar(&saida, &mapa(&[("difficulty", "normal")])).unwrap();
        assert_eq!(de_novo, saida);
        assert!(nenhuma.is_empty());
    }

    #[test]
    fn chave_que_falta_entra_no_fim_e_crlf_e_mantido() {
        let crlf = "motd=Oi\r\npvp=true\r\n";
        let (saida, alteradas) = aplicar(
            crlf,
            &mapa(&[("simulation-distance", "8"), ("pvp", "false")]),
        )
        .unwrap();
        assert_eq!(saida, "motd=Oi\r\npvp=false\r\nsimulation-distance=8\r\n");
        assert_eq!(alteradas, ["pvp", "simulation-distance"]);
        assert_eq!(
            aplicar("", &mapa(&[("pvp", "false")])).unwrap().0,
            "pvp=false\n"
        );
    }

    #[test]
    fn motd_com_acento_dois_pontos_e_igual() {
        let (saida, _) = aplicar(
            EXEMPLO,
            &mapa(&[("motd", "  Servidor: Pokémon = diversão ★ ")]),
        )
        .unwrap();
        assert!(
            saida.contains("motd=Servidor\\: Pok\\u00E9mon \\= divers\\u00E3o \\u2605\n"),
            "{saida}"
        );
        assert_eq!(
            interpretar(&saida)["motd"],
            "Servidor: Pokémon = diversão ★"
        );
        let emoji = escapar("🎮");
        assert_eq!(emoji, "\\uD83C\\uDFAE");
        assert_eq!(desescapar("\\u00e9\\n\\\\\\#"), "é\n\\#");
        assert_eq!(desescapar("fim\\"), "fim\\");
        assert_eq!(desescapar("\\uZZZZ"), "\\uZZZZ");
    }

    #[test]
    fn validacao_de_cada_chave_usada_na_tela() {
        assert_eq!(validar("difficulty", "hard"), Ok("hard".into()));
        assert!(validar("difficulty", "Hard").is_err());
        assert!(validar("difficulty", "3").is_err());
        assert_eq!(validar("gamemode", "spectator"), Ok("spectator".into()));
        assert!(validar("gamemode", "hardcore").is_err());
        assert_eq!(validar("pvp", "false"), Ok("false".into()));
        assert!(validar("pvp", "sim").is_err());
        assert_eq!(validar("enable-command-block", "true"), Ok("true".into()));
        assert_eq!(validar("max-players", " 12 "), Ok("12".into()));
        for ruim in ["0", "101", "-1", "1.5", "+5", "1e2", ""] {
            assert!(validar("max-players", ruim).is_err(), "{ruim}");
        }
        assert_eq!(validar("view-distance", "2"), Ok("2".into()));
        assert_eq!(validar("view-distance", "32"), Ok("32".into()));
        assert!(validar("view-distance", "33").is_err());
        assert!(validar("simulation-distance", "1").is_err());
        assert_eq!(
            validar("motd", "COBBLEVERSE dos amigos"),
            Ok("COBBLEVERSE dos amigos".into())
        );
        assert!(validar("motd", &"a".repeat(151)).is_err());
        assert_eq!(validar("motd", ""), Ok(String::new()));
    }

    #[test]
    fn so_dificuldade_e_modo_valem_ao_vivo() {
        assert_eq!(
            comando_ao_vivo("difficulty", "hard").as_deref(),
            Some("difficulty hard")
        );
        assert_eq!(
            comando_ao_vivo("gamemode", "creative").as_deref(),
            Some("defaultgamemode creative")
        );
        assert_eq!(comando_ao_vivo("pvp", "false"), None);
        for regra in EDITAVEIS {
            assert_eq!(
                regra.ao_vivo,
                comando_ao_vivo(regra.chave, "x").is_some(),
                "{}",
                regra.chave
            );
        }
    }

    #[test]
    fn seguranca_so_chaves_da_lista_permitida() {
        for chave in [
            "enable-rcon",
            "rcon.password",
            "rcon.port",
            "server-port",
            "level-name",
            "enable-query",
            "online-mode",
            "white-list",
            "resource-pack",
            "",
            "pvp ",
            "PVP",
        ] {
            assert!(validar(chave, "true").is_err(), "{chave}");
            assert!(
                aplicar(EXEMPLO, &mapa(&[("pvp", "false"), (chave, "true")])).is_err(),
                "{chave}"
            );
        }
        // Nada é gravado quando uma das mudanças é recusada.
        assert!(
            aplicar(
                EXEMPLO,
                &mapa(&[("difficulty", "hard"), ("enable-rcon", "false")])
            )
            .is_err()
        );
    }

    #[test]
    fn seguranca_valores_com_quebra_de_linha_recusados() {
        for valor in [
            "Oi\nrcon.password=x",
            "Oi\r\nenable-rcon=true",
            "a\rb",
            "a\u{0}b",
            "a\tb",
            "\u{1b}[31m",
        ] {
            assert!(validar("motd", valor).is_err(), "{valor:?}");
            assert!(
                aplicar(EXEMPLO, &mapa(&[("motd", valor)])).is_err(),
                "{valor:?}"
            );
        }
        for valor in maliciosas("comandos") {
            if valor.chars().any(char::is_control) {
                assert!(validar("motd", &valor).is_err(), "{valor:?}");
            }
        }
    }

    proptest! {
        #[test]
        fn motd_qualquer_volta_igual_e_nao_injeta_chaves(texto in "[^\\p{Cc}]{0,150}") {
            let (saida, _) = aplicar(EXEMPLO, &mapa(&[("motd", texto.as_str())])).unwrap();
            let lido = interpretar(&saida);
            prop_assert_eq!(&lido["motd"], texto.trim());
            prop_assert_eq!(&lido["rcon.password"], "segredo");
            prop_assert_eq!(&lido["enable-rcon"], "true");
            prop_assert_eq!(lido.len(), interpretar(EXEMPLO).len());
            prop_assert!(saida.is_ascii());
        }
    }

    #[test]
    fn ignora_comentarios_e_linhas_vazias() {
        let mapa = interpretar("#Minecraft server properties\n\nmotd=Oi\n! outro\n");
        assert_eq!(mapa.len(), 1);
        assert_eq!(mapa["motd"], "Oi");
    }

    #[test]
    fn mantem_sinal_de_igual_no_valor_e_desfaz_escape() {
        let mapa = interpretar("motd=a=b\nlevel-seed=\nresource-pack=https\\://x");
        assert_eq!(mapa["motd"], "a=b");
        assert_eq!(mapa["level-seed"], "");
        assert_eq!(mapa["resource-pack"], "https://x");
    }

    #[test]
    fn recusa_pasta_inexistente() {
        let erro = ler_da_pasta(Path::new("/caminho/que/nao/existe")).unwrap_err();
        assert!(erro.contains("não foi encontrada"));
        assert!(!erro.contains("/caminho"));
    }

    #[test]
    fn erro_de_leitura_nao_mostra_o_caminho() {
        let pasta = std::env::temp_dir().join(format!("painel-sem-arquivo-{}", std::process::id()));
        fs::create_dir_all(&pasta).unwrap();
        let erro = ler_da_pasta(&pasta).unwrap_err();
        assert_eq!(
            erro,
            "Não foi possível ler o server.properties do servidor."
        );
        fs::remove_dir_all(&pasta).unwrap();
    }

    #[cfg(unix)]
    #[test]
    fn recusa_server_properties_que_e_link_para_fora() {
        let pasta = std::env::temp_dir().join(format!("painel-link-props-{}", std::process::id()));
        let fora = std::env::temp_dir().join(format!("painel-link-fora-{}", std::process::id()));
        fs::create_dir_all(&pasta).unwrap();
        fs::create_dir_all(&fora).unwrap();
        fs::write(fora.join("segredo"), "rcon.password=x\n").unwrap();
        std::os::unix::fs::symlink(fora.join("segredo"), pasta.join(ARQUIVO)).unwrap();
        assert!(ler_da_pasta(&pasta).is_err());
        fs::remove_dir_all(&pasta).unwrap();
        fs::remove_dir_all(&fora).unwrap();
    }

    #[test]
    fn le_arquivo_da_pasta() {
        let pasta = std::env::temp_dir().join(format!("painel-teste-{}", std::process::id()));
        fs::create_dir_all(&pasta).unwrap();
        fs::write(pasta.join(ARQUIVO), "difficulty=normal\n").unwrap();
        let mapa = ler_da_pasta(&pasta).unwrap();
        assert_eq!(mapa["difficulty"], "normal");
        fs::remove_dir_all(&pasta).unwrap();
    }
}
