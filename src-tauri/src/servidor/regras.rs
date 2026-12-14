//! Game rules do datapack Servidor-Regras: o `regras.mcfunction` dentro do zip tem uma linha
//! `gamerule <nome> <valor>` por regra. O painel lê essas regras, troca só os valores e refaz o
//! zip copiando as outras entradas byte a byte.
//!
//! "Regra conhecida" é uma regra que já está no arquivo: o painel não inventa regras novas e
//! mantém o tipo do valor que está lá (`true`/`false` ou número).

use std::collections::BTreeMap;
use std::io::{Cursor, Read, Write};

use serde::{Deserialize, Serialize};
use zip::write::SimpleFileOptions;
use zip::{CompressionMethod, ZipArchive, ZipWriter};

/// Nome do datapack dentro da pasta de datapacks do servidor.
pub const DATAPACK: &str = "Servidor-Regras.zip";
/// Arquivo das regras dentro do zip (em `data/<namespace>/function/`).
pub const ARQUIVO_REGRAS: &str = "regras.mcfunction";
/// Tamanho máximo do zip do datapack e do arquivo de regras.
pub const LIMITE_ZIP_BYTES: u64 = 16 * 1024 * 1024;
const LIMITE_MCFUNCTION_BYTES: u64 = 256 * 1024;
const LIMITE_ENTRADAS: usize = 10_000;
/// Valores numéricos aceitos (as regras numéricas do Minecraft não são negativas).
pub const NUMERO_MAXIMO: i64 = 1_000_000;

/// Valor de uma game rule: booleano ou número.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(untagged)]
pub enum ValorRegra {
    Booleano(bool),
    Numero(i64),
}

impl ValorRegra {
    fn texto(self) -> String {
        match self {
            Self::Booleano(b) => b.to_string(),
            Self::Numero(n) => n.to_string(),
        }
    }

    fn mesmo_tipo(self, outro: Self) -> bool {
        matches!(
            (self, outro),
            (Self::Booleano(_), Self::Booleano(_)) | (Self::Numero(_), Self::Numero(_))
        )
    }
}

/// Uma regra do arquivo.
#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
pub struct GameRule {
    pub nome: String,
    pub valor: ValorRegra,
}

fn nome_valido(nome: &str) -> bool {
    !nome.is_empty()
        && nome.len() <= 64
        && nome.chars().all(|c| c.is_ascii_alphanumeric() || c == '_')
}

fn ler_valor(texto: &str) -> Option<ValorRegra> {
    match texto {
        "true" => Some(ValorRegra::Booleano(true)),
        "false" => Some(ValorRegra::Booleano(false)),
        _ => texto
            .parse::<i64>()
            .ok()
            .filter(|n| {
                (0..=NUMERO_MAXIMO).contains(n) && texto.bytes().all(|b| b.is_ascii_digit())
            })
            .map(ValorRegra::Numero),
    }
}

/// `gamerule <nome> <valor>` de uma linha, se for uma.
fn regra_da_linha(linha: &str) -> Option<(String, ValorRegra)> {
    let mut partes = linha.split_whitespace();
    if partes.next()? != "gamerule" {
        return None;
    }
    let nome = partes.next().filter(|n| nome_valido(n))?;
    let valor = ler_valor(partes.next()?)?;
    partes.next().is_none().then(|| (nome.to_string(), valor))
}

/// As regras do `regras.mcfunction`, na ordem do arquivo.
pub fn ler_mcfunction(texto: &str) -> Vec<GameRule> {
    texto
        .lines()
        .filter_map(regra_da_linha)
        .map(|(nome, valor)| GameRule { nome, valor })
        .collect()
}

/// Novo `regras.mcfunction` com as mudanças. Só regras que já estão no arquivo, com valor do
/// mesmo tipo; o resto do arquivo (comentários, outras linhas, ordem) fica igual.
pub fn aplicar_mcfunction(
    texto: &str,
    mudancas: &BTreeMap<String, ValorRegra>,
) -> Result<(String, Vec<String>), String> {
    let atuais: BTreeMap<String, ValorRegra> = ler_mcfunction(texto)
        .into_iter()
        .map(|r| (r.nome, r.valor))
        .collect();
    for (nome, valor) in mudancas {
        let atual = atuais
            .get(nome)
            .ok_or_else(|| format!("A game rule {nome} não está no datapack Servidor-Regras."))?;
        if !atual.mesmo_tipo(*valor) {
            return Err(format!("Valor de tipo errado para a game rule {nome}."));
        }
        if let ValorRegra::Numero(n) = valor
            && !(0..=NUMERO_MAXIMO).contains(n)
        {
            return Err(format!("A game rule {nome} aceita de 0 a {NUMERO_MAXIMO}."));
        }
    }
    let quebra = if texto.contains("\r\n") { "\r\n" } else { "\n" };
    let mut alteradas = Vec::new();
    let linhas: Vec<String> = texto
        .lines()
        .map(|linha| match regra_da_linha(linha) {
            Some((nome, antigo)) => match mudancas.get(&nome) {
                Some(novo) if *novo != antigo => {
                    alteradas.push(nome.clone());
                    let recuo = &linha[..linha.len() - linha.trim_start().len()];
                    format!("{recuo}gamerule {nome} {}", novo.texto())
                }
                _ => linha.to_string(),
            },
            None => linha.to_string(),
        })
        .collect();
    let mut saida = linhas.join(quebra);
    if texto.ends_with('\n') {
        saida.push_str(quebra);
    }
    alteradas.sort();
    alteradas.dedup();
    Ok((saida, alteradas))
}

fn abrir(bytes: &[u8]) -> Result<ZipArchive<Cursor<&[u8]>>, String> {
    if bytes.len() as u64 > LIMITE_ZIP_BYTES {
        return Err("O datapack Servidor-Regras é grande demais.".into());
    }
    let zip = ZipArchive::new(Cursor::new(bytes))
        .map_err(|_| String::from("O datapack Servidor-Regras não é um zip válido."))?;
    if zip.len() > LIMITE_ENTRADAS {
        return Err("O datapack Servidor-Regras tem arquivos demais.".into());
    }
    Ok(zip)
}

/// Índice do `regras.mcfunction` no zip (`data/<namespace>/function(s)/regras.mcfunction`).
fn indice_regras(zip: &mut ZipArchive<Cursor<&[u8]>>) -> Result<usize, String> {
    let mut achados = Vec::new();
    for i in 0..zip.len() {
        let entrada = zip
            .by_index_raw(i)
            .map_err(|_| String::from("O datapack Servidor-Regras está corrompido."))?;
        let nome = entrada.name_raw();
        let nome = String::from_utf8_lossy(nome);
        let partes: Vec<&str> = nome.split('/').collect();
        let no_lugar = partes.len() == 4
            && partes[0] == "data"
            && nome_valido(partes[1])
            && (partes[2] == "function" || partes[2] == "functions")
            && partes[3] == ARQUIVO_REGRAS;
        if no_lugar {
            achados.push(i);
        }
    }
    match achados.as_slice() {
        [i] => Ok(*i),
        [] => Err("O datapack Servidor-Regras não tem o regras.mcfunction.".into()),
        _ => Err("O datapack Servidor-Regras tem mais de um regras.mcfunction.".into()),
    }
}

fn ler_texto(zip: &mut ZipArchive<Cursor<&[u8]>>, indice: usize) -> Result<String, String> {
    let entrada = zip
        .by_index(indice)
        .map_err(|_| String::from("O datapack Servidor-Regras está corrompido."))?;
    if entrada.size() > LIMITE_MCFUNCTION_BYTES {
        return Err("O regras.mcfunction é grande demais.".into());
    }
    let mut texto = String::new();
    entrada
        .take(LIMITE_MCFUNCTION_BYTES + 1)
        .read_to_string(&mut texto)
        .map_err(|_| String::from("O regras.mcfunction não pôde ser lido."))?;
    Ok(texto)
}

/// Texto do `regras.mcfunction` dentro do zip.
pub fn mcfunction_do_zip(bytes: &[u8]) -> Result<String, String> {
    let mut zip = abrir(bytes)?;
    let indice = indice_regras(&mut zip)?;
    ler_texto(&mut zip, indice)
}

/// Novo zip com o `regras.mcfunction` trocado; as outras entradas são copiadas sem recompactar.
pub fn refazer_zip(bytes: &[u8], novo_mcfunction: &str) -> Result<Vec<u8>, String> {
    let mut zip = abrir(bytes)?;
    let indice = indice_regras(&mut zip)?;
    let erro = || String::from("Não foi possível refazer o datapack Servidor-Regras.");
    let mut escritor = ZipWriter::new(Cursor::new(Vec::with_capacity(bytes.len())));
    for i in 0..zip.len() {
        if i == indice {
            let nome = zip
                .by_index_raw(i)
                .map_err(|_| erro())?
                .name()
                .map_err(|_| erro())?
                .into_owned();
            let opcoes =
                SimpleFileOptions::default().compression_method(CompressionMethod::Deflated);
            escritor.start_file(nome, opcoes).map_err(|_| erro())?;
            escritor
                .write_all(novo_mcfunction.as_bytes())
                .map_err(|_| erro())?;
        } else {
            let entrada = zip.by_index_raw(i).map_err(|_| erro())?;
            escritor.raw_copy_file(entrada).map_err(|_| erro())?;
        }
    }
    Ok(escritor.finish().map_err(|_| erro())?.into_inner())
}

#[cfg(test)]
mod testes {
    use super::*;

    const REGRAS: &str = "# Regras do servidor\ngamerule keepInventory true\ngamerule doMobSpawning false\ngamerule doPokemonSpawning true\n  gamerule playersSleepingPercentage 50\nsay regras aplicadas\n";

    fn datapack(mcfunction: &str) -> Vec<u8> {
        let mut z = ZipWriter::new(Cursor::new(Vec::new()));
        let o = SimpleFileOptions::default();
        z.start_file("pack.mcmeta", o).unwrap();
        z.write_all(br#"{"pack":{"pack_format":48,"description":"Regras"}}"#)
            .unwrap();
        z.add_directory("data/servidor/function/", o).unwrap();
        z.start_file("data/servidor/function/regras.mcfunction", o)
            .unwrap();
        z.write_all(mcfunction.as_bytes()).unwrap();
        z.start_file("data/minecraft/tags/function/load.json", o)
            .unwrap();
        z.write_all(br#"{"values":["servidor:regras"]}"#).unwrap();
        z.finish().unwrap().into_inner()
    }

    fn mudancas(pares: &[(&str, ValorRegra)]) -> BTreeMap<String, ValorRegra> {
        pares.iter().map(|(n, v)| (n.to_string(), *v)).collect()
    }

    #[test]
    fn le_o_mcfunction() {
        let regras = ler_mcfunction(REGRAS);
        assert_eq!(regras.len(), 4);
        assert_eq!(
            regras[0],
            GameRule {
                nome: "keepInventory".into(),
                valor: ValorRegra::Booleano(true)
            }
        );
        assert_eq!(regras[3].valor, ValorRegra::Numero(50));
        assert!(
            ler_mcfunction(
                "gamerule x\ngamerule a b c\ngamerule y talvez\ngamerule z -1\n# gamerule w true"
            )
            .is_empty()
        );
        assert_eq!(
            serde_json::to_value(&regras[..2]).unwrap(),
            serde_json::json!([{"nome": "keepInventory", "valor": true}, {"nome": "doMobSpawning", "valor": false}])
        );
    }

    #[test]
    fn escreve_o_mcfunction_preservando_o_resto() {
        let (novo, alteradas) = aplicar_mcfunction(
            REGRAS,
            &mudancas(&[
                ("doMobSpawning", ValorRegra::Booleano(true)),
                ("keepInventory", ValorRegra::Booleano(true)),
                ("playersSleepingPercentage", ValorRegra::Numero(100)),
            ]),
        )
        .unwrap();
        assert_eq!(alteradas, ["doMobSpawning", "playersSleepingPercentage"]);
        assert_eq!(
            novo,
            REGRAS
                .replace("doMobSpawning false", "doMobSpawning true")
                .replace(
                    "playersSleepingPercentage 50",
                    "playersSleepingPercentage 100"
                )
        );
        let crlf = REGRAS.replace('\n', "\r\n");
        let (novo, _) = aplicar_mcfunction(
            &crlf,
            &mudancas(&[("doPokemonSpawning", ValorRegra::Booleano(false))]),
        )
        .unwrap();
        assert!(novo.contains("gamerule doPokemonSpawning false\r\n"));
    }

    #[test]
    fn zip_refeito_com_o_mesmo_conteudo() {
        let original = datapack(REGRAS);
        assert_eq!(mcfunction_do_zip(&original).unwrap(), REGRAS);
        let (novo_texto, _) = aplicar_mcfunction(
            REGRAS,
            &mudancas(&[("keepInventory", ValorRegra::Booleano(false))]),
        )
        .unwrap();
        let novo = refazer_zip(&original, &novo_texto).unwrap();
        assert_eq!(mcfunction_do_zip(&novo).unwrap(), novo_texto);
        let mut a = ZipArchive::new(Cursor::new(original.as_slice())).unwrap();
        let mut b = ZipArchive::new(Cursor::new(novo.as_slice())).unwrap();
        assert_eq!(a.len(), b.len());
        for i in 0..a.len() {
            let (mut ea, mut eb) = (a.by_index(i).unwrap(), b.by_index(i).unwrap());
            let nome = ea.name().unwrap().into_owned();
            assert_eq!(nome, eb.name().unwrap());
            if nome.ends_with(ARQUIVO_REGRAS) {
                continue;
            }
            let (mut ca, mut cb) = (Vec::new(), Vec::new());
            ea.read_to_end(&mut ca).unwrap();
            eb.read_to_end(&mut cb).unwrap();
            assert_eq!(ca, cb, "{nome}");
        }
    }

    #[test]
    fn zip_sem_ou_com_dois_mcfunction_e_recusado() {
        let mut z = ZipWriter::new(Cursor::new(Vec::new()));
        z.start_file("pack.mcmeta", SimpleFileOptions::default())
            .unwrap();
        let sem = z.finish().unwrap().into_inner();
        assert!(mcfunction_do_zip(&sem).unwrap_err().contains("não tem"));
        let mut z = ZipWriter::new(Cursor::new(Vec::new()));
        for ns in ["a", "b"] {
            z.start_file(
                format!("data/{ns}/function/regras.mcfunction"),
                SimpleFileOptions::default(),
            )
            .unwrap();
        }
        let dois = z.finish().unwrap().into_inner();
        assert!(mcfunction_do_zip(&dois).unwrap_err().contains("mais de um"));
        assert!(mcfunction_do_zip(b"nao sou zip").is_err());
        let mut z = ZipWriter::new(Cursor::new(Vec::new()));
        z.start_file(
            "data/../function/regras.mcfunction",
            SimpleFileOptions::default(),
        )
        .unwrap();
        assert!(mcfunction_do_zip(&z.finish().unwrap().into_inner()).is_err());
    }

    #[test]
    fn seguranca_so_game_rules_conhecidas_com_valor_do_tipo_certo() {
        for (nome, valor) in [
            ("naoExiste", ValorRegra::Booleano(true)),
            ("keepinventory", ValorRegra::Booleano(true)),
            ("keepInventory", ValorRegra::Numero(1)),
            ("playersSleepingPercentage", ValorRegra::Booleano(true)),
            ("playersSleepingPercentage", ValorRegra::Numero(-1)),
            (
                "playersSleepingPercentage",
                ValorRegra::Numero(NUMERO_MAXIMO + 1),
            ),
            ("keepInventory true\nop Intruso", ValorRegra::Booleano(true)),
            ("", ValorRegra::Booleano(true)),
        ] {
            assert!(
                aplicar_mcfunction(REGRAS, &mudancas(&[(nome, valor)])).is_err(),
                "{nome} {valor:?}"
            );
        }
        // JSON do front com tipo errado não vira valor.
        assert!(serde_json::from_value::<ValorRegra>(serde_json::json!("true")).is_err());
        assert!(serde_json::from_value::<ValorRegra>(serde_json::json!(1.5)).is_err());
        assert_eq!(
            serde_json::from_value::<ValorRegra>(serde_json::json!(false)).unwrap(),
            ValorRegra::Booleano(false)
        );
    }

    #[test]
    fn seguranca_zip_grande_demais_e_recusado() {
        let grande = vec![0u8; (LIMITE_ZIP_BYTES + 1) as usize];
        assert!(
            mcfunction_do_zip(&grande)
                .unwrap_err()
                .contains("grande demais")
        );
    }
}
