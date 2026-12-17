//! Avisos de spawn (mod Spawn Notification e datapack Servidor-Avisos-Spawn).
//!
//! - Ligar e desligar: uma categoria fica desligada quando `disabledSituations` do
//!   `config/spawn_notification.json` tem `"spawn_notification:<categoria>/*"`. As outras entradas
//!   da lista e do arquivo ficam como estão.
//! - Cor: o rótulo de cada categoria fica no datapack, num `message` que começa com `§<código>`.
//!   Só esse código muda; o zip é refeito copiando as outras entradas sem recompactar.
//!   O Shiny é um arco-íris fixo (uma cor por letra) e não tem cor editável.
//! - Ultra raro: o mod escreve o nome do bucket na cor de `partColors` (branco no COBBLEVERSE).
//!   Sem rótulo no datapack, a cor lida é o branco; escolher outra cria `ultra_rare.json` no
//!   datapack, com o nome fixo "Ultra raro" na cor escolhida.

use std::io::{Cursor, Read, Write};

use serde::{Deserialize, Serialize};
use serde_json::Value;
use zip::write::SimpleFileOptions;
use zip::{CompressionMethod, ZipArchive, ZipWriter};

/// Arquivo de configuração do mod, relativo à pasta do servidor.
pub const ARQUIVO_CONFIG: &str = "config/spawn_notification.json";
/// Nome do datapack, na pasta de datapacks do servidor.
pub const DATAPACK: &str = "Servidor-Avisos-Spawn.zip";
pub const LIMITE_CONFIG_BYTES: u64 = 256 * 1024;
pub const LIMITE_ZIP_BYTES: u64 = 16 * 1024 * 1024;
const LIMITE_ENTRADAS: usize = 10_000;
const LIMITE_ROTULO_BYTES: u64 = 64 * 1024;
const PREFIXO: &str = "spawn_notification:";

/// Categorias conhecidas, na ordem da tela, e o arquivo do rótulo com cor (se tiver).
pub const CATEGORIAS: [(&str, Option<&str>); 8] = [
    ("shiny", None),
    ("legendary", Some("label/legendary.json")),
    ("mythical", Some("label/mythical.json")),
    ("ultra_beast", Some("label/ultra_beast.json")),
    ("paradox", Some("label/paradox.json")),
    ("pseudo", Some("label/pseudo.json")),
    ("alpha", Some("alpha.json")),
    ("ultra_rare", Some("ultra_rare.json")),
];
/// Cor do Ultra raro enquanto o datapack não tem o rótulo dele.
const COR_PADRAO_ULTRA_RARO: &str = "f";
const PASTA_SEGMENTOS: &str = "data/spawn_notification/notification/segment/";

/// Uma categoria na tela: ligada ou não e a cor do rótulo (`0`–`f`), se tiver.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct CategoriaAviso {
    pub id: String,
    pub ligada: bool,
    pub cor: Option<String>,
}

fn situacao(id: &str) -> String {
    format!("{PREFIXO}{id}/*")
}

fn categoria(id: &str) -> Option<Option<&'static str>> {
    CATEGORIAS.iter().find(|(c, _)| *c == id).map(|(_, r)| *r)
}

fn cor_valida(cor: &str) -> bool {
    cor.len() == 1 && cor.chars().all(|c| matches!(c, '0'..='9' | 'a'..='f'))
}

fn config_json(texto: &str) -> Result<serde_json::Map<String, Value>, String> {
    match serde_json::from_str::<Value>(texto) {
        Ok(Value::Object(mapa)) => Ok(mapa),
        _ => Err(format!("O {ARQUIVO_CONFIG} não é um JSON válido.")),
    }
}

fn desligadas(mapa: &serde_json::Map<String, Value>) -> Result<Vec<String>, String> {
    match mapa.get("disabledSituations") {
        None => Ok(Vec::new()),
        Some(Value::Array(lista)) => Ok(lista
            .iter()
            .filter_map(|v| v.as_str().map(String::from))
            .collect()),
        Some(_) => Err(format!(
            "O disabledSituations do {ARQUIVO_CONFIG} não é uma lista."
        )),
    }
}

fn abrir(bytes: &[u8]) -> Result<ZipArchive<Cursor<&[u8]>>, String> {
    if bytes.len() as u64 > LIMITE_ZIP_BYTES {
        return Err("O datapack Servidor-Avisos-Spawn é grande demais.".into());
    }
    let zip = ZipArchive::new(Cursor::new(bytes))
        .map_err(|_| String::from("O datapack Servidor-Avisos-Spawn não é um zip válido."))?;
    if zip.len() > LIMITE_ENTRADAS {
        return Err("O datapack Servidor-Avisos-Spawn tem arquivos demais.".into());
    }
    Ok(zip)
}

fn ler_entrada(zip: &mut ZipArchive<Cursor<&[u8]>>, nome: &str) -> Option<String> {
    let entrada = zip.by_name(nome).ok()?;
    if entrada.size() > LIMITE_ROTULO_BYTES {
        return None;
    }
    let mut texto = String::new();
    entrada
        .take(LIMITE_ROTULO_BYTES + 1)
        .read_to_string(&mut texto)
        .ok()?;
    Some(texto)
}

/// Posição do código de cor do primeiro `"message": "§<código>`, se houver.
fn posicao_da_cor(texto: &str) -> Option<usize> {
    let chave = texto.find("\"message\"")?;
    let resto = &texto[chave + "\"message\"".len()..];
    let resto_sem = resto.trim_start();
    let resto_sem = resto_sem.strip_prefix(':')?.trim_start();
    let valor = resto_sem.strip_prefix('"')?;
    let codigo = valor.strip_prefix('§')?;
    let c = codigo.chars().next()?;
    if !matches!(c, '0'..='9' | 'a'..='f') {
        return None;
    }
    Some(texto.len() - codigo.len())
}

/// Cor (`0`–`f`) do rótulo, lida do JSON do segmento.
pub fn cor_do_rotulo(texto: &str) -> Option<String> {
    let i = posicao_da_cor(texto)?;
    Some(texto[i..i + 1].to_string())
}

/// Rótulo do Ultra raro criado no datapack na primeira troca de cor.
fn rotulo_ultra_raro(cor: &str) -> String {
    format!(
        "{{\n  \"type\": \"spawn_notification:full\",\n  \"conditions\": [\n    {{\n      \"type\": \"spawn_notification:matcher\",\n      \"matcher\": [\"buckets=ultra-rare\"]\n    }}\n  ],\n  \"segments\": {{\n    \"1\": {{\n      \"type\": \"spawn_notification:full\",\n      \"message\": \"§{cor}Ultra raro§r\"\n    }}\n  }}\n}}\n"
    )
}

/// Rótulo com a cor trocada; o JSON continua válido e o resto do texto não muda.
pub fn trocar_cor(texto: &str, cor: &str) -> Result<String, String> {
    if !cor_valida(cor) {
        return Err("Escolha uma das 16 cores do Minecraft.".into());
    }
    let i = posicao_da_cor(texto)
        .ok_or_else(|| String::from("O rótulo do aviso não tem uma cor para trocar."))?;
    let novo = format!("{}{cor}{}", &texto[..i], &texto[i + 1..]);
    serde_json::from_str::<Value>(&novo)
        .map_err(|_| String::from("O rótulo do aviso ficaria inválido."))?;
    Ok(novo)
}

/// Categorias com o estado do `spawn_notification.json` e as cores do datapack (`None` se faltar).
pub fn ler(config: &str, datapack: Option<&[u8]>) -> Result<Vec<CategoriaAviso>, String> {
    let desligadas = desligadas(&config_json(config)?)?;
    let mut zip = datapack.map(abrir).transpose()?;
    Ok(CATEGORIAS
        .iter()
        .map(|(id, rotulo)| CategoriaAviso {
            id: (*id).to_string(),
            ligada: !desligadas.contains(&situacao(id)),
            cor: rotulo.and_then(|r| {
                let zip = zip.as_mut()?;
                match ler_entrada(zip, &format!("{PASTA_SEGMENTOS}{r}")) {
                    Some(texto) => cor_do_rotulo(&texto),
                    None if *id == "ultra_rare" => Some(COR_PADRAO_ULTRA_RARO.to_string()),
                    None => None,
                }
            }),
        })
        .collect())
}

/// Confere a lista vinda da tela: só categorias conhecidas, sem repetir, cor só onde tem.
pub fn validar(categorias: &[CategoriaAviso]) -> Result<(), String> {
    if categorias.is_empty() || categorias.len() > CATEGORIAS.len() {
        return Err("Lista de categorias inválida.".into());
    }
    for (i, c) in categorias.iter().enumerate() {
        let rotulo =
            categoria(&c.id).ok_or_else(|| String::from("Categoria de aviso desconhecida."))?;
        if categorias[..i].iter().any(|o| o.id == c.id) {
            return Err("Categoria repetida.".into());
        }
        match (&c.cor, rotulo) {
            (Some(cor), Some(_)) if !cor_valida(cor) => {
                return Err("Escolha uma das 16 cores do Minecraft.".into());
            }
            (Some(_), None) => return Err("Essa categoria não tem cor editável.".into()),
            _ => {}
        }
    }
    Ok(())
}

/// Novo `spawn_notification.json` com as categorias ligadas e desligadas, ou `None` se nada muda.
pub fn aplicar_config(
    config: &str,
    categorias: &[CategoriaAviso],
) -> Result<Option<String>, String> {
    validar(categorias)?;
    let mut mapa = config_json(config)?;
    let antes = desligadas(&mapa)?;
    let mut lista = antes.clone();
    for c in categorias {
        let s = situacao(&c.id);
        let tem = lista.contains(&s);
        if c.ligada && tem {
            lista.retain(|x| *x != s);
        } else if !c.ligada && !tem {
            lista.push(s);
        }
    }
    if lista == antes {
        return Ok(None);
    }
    if let Some(Value::Array(v)) = mapa.get("disabledSituations")
        && v.iter().any(|x| !x.is_string())
    {
        return Err(format!(
            "O disabledSituations do {ARQUIVO_CONFIG} tem itens que não são texto."
        ));
    }
    let erro = || format!("Não foi possível montar o {ARQUIVO_CONFIG}.");
    let novo = match intervalo_da_lista(config) {
        // Troca só a lista no texto: a ordem e o formato do resto do arquivo não mudam.
        Some((inicio, fim, recuo)) => format!(
            "{}{}{}",
            &config[..inicio],
            lista_formatada(&lista, &recuo),
            &config[fim..]
        ),
        // Sem a chave no arquivo: acrescenta (o arquivo é remontado).
        None => {
            mapa.insert(
                "disabledSituations".into(),
                Value::Array(lista.iter().cloned().map(Value::String).collect()),
            );
            let mut texto =
                serde_json::to_string_pretty(&Value::Object(mapa.clone())).map_err(|_| erro())?;
            if config.ends_with('\n') {
                texto.push('\n');
            }
            texto
        }
    };
    // Confere que só a lista mudou.
    let mut conferir = config_json(&novo).map_err(|_| erro())?;
    if desligadas(&conferir)? != lista {
        return Err(erro());
    }
    conferir.remove("disabledSituations");
    mapa.remove("disabledSituations");
    if conferir != mapa {
        return Err(erro());
    }
    Ok(Some(novo))
}

/// Lista JSON com um item por linha, no recuo da chave.
fn lista_formatada(itens: &[String], recuo: &str) -> String {
    if itens.is_empty() {
        return "[]".into();
    }
    let item = format!("{recuo}{}", if recuo.is_empty() { "  " } else { recuo });
    let linhas: Vec<String> = itens
        .iter()
        .map(|s| format!("{item}{}", Value::String(s.clone())))
        .collect();
    format!("[\n{}\n{recuo}]", linhas.join(",\n"))
}

/// Início e fim (`[` até `]`, inclusive) da lista `disabledSituations` do objeto de fora, e o
/// recuo da linha da chave. Respeita textos com `[`, `]` e aspas escapadas.
fn intervalo_da_lista(texto: &str) -> Option<(usize, usize, String)> {
    let bytes = texto.as_bytes();
    let mut profundidade = 0usize;
    let mut i = 0;
    let mut ultima_chave: Option<(usize, usize)> = None;
    while i < bytes.len() {
        match bytes[i] {
            b'"' => {
                let inicio = i;
                i += 1;
                while i < bytes.len() && bytes[i] != b'"' {
                    if bytes[i] == b'\\' {
                        i += 1;
                    }
                    i += 1;
                }
                ultima_chave = (profundidade == 1).then_some((inicio, i + 1));
            }
            b'{' | b'[' => {
                if bytes[i] == b'[' && profundidade == 1 {
                    let (k0, k1) = ultima_chave?;
                    let entre = &texto[k1..i];
                    if &texto[k0..k1] == "\"disabledSituations\"" && entre.trim() == ":" {
                        let fim = fim_da_lista(bytes, i)?;
                        let linha = texto[..k0].rfind('\n').map_or(0, |n| n + 1);
                        let recuo = &texto[linha..k0];
                        let recuo = if recuo.trim().is_empty() { recuo } else { "" };
                        return Some((i, fim, recuo.to_string()));
                    }
                }
                profundidade += 1;
            }
            b'}' | b']' => profundidade = profundidade.saturating_sub(1),
            b',' if profundidade == 1 => ultima_chave = None,
            _ => {}
        }
        i += 1;
    }
    None
}

fn fim_da_lista(bytes: &[u8], abre: usize) -> Option<usize> {
    let mut profundidade = 0usize;
    let mut i = abre;
    while i < bytes.len() {
        match bytes[i] {
            b'"' => {
                i += 1;
                while i < bytes.len() && bytes[i] != b'"' {
                    if bytes[i] == b'\\' {
                        i += 1;
                    }
                    i += 1;
                }
            }
            b'[' | b'{' => profundidade += 1,
            b']' | b'}' => {
                profundidade -= 1;
                if profundidade == 0 {
                    return Some(i + 1);
                }
            }
            _ => {}
        }
        i += 1;
    }
    None
}

/// Novo datapack com as cores trocadas, ou `None` se nada muda.
pub fn aplicar_cores(
    datapack: &[u8],
    categorias: &[CategoriaAviso],
) -> Result<Option<Vec<u8>>, String> {
    validar(categorias)?;
    let mut zip = abrir(datapack)?;
    let mut trocas: Vec<(String, String)> = Vec::new();
    let mut novas: Vec<(String, String)> = Vec::new();
    for c in categorias {
        let (Some(cor), Some(Some(rotulo))) = (&c.cor, categoria(&c.id)) else {
            continue;
        };
        let nome = format!("{PASTA_SEGMENTOS}{rotulo}");
        let Some(texto) = ler_entrada(&mut zip, &nome) else {
            if c.id != "ultra_rare" {
                return Err(format!("O datapack não tem o rótulo de {}.", c.id));
            }
            // Sem rótulo, o Ultra raro já sai em branco: só cria o arquivo para outra cor.
            if cor != COR_PADRAO_ULTRA_RARO {
                if zip.index_for_name(&nome).is_some() {
                    return Err("O rótulo do Ultra raro no datapack não pôde ser lido.".into());
                }
                novas.push((nome, rotulo_ultra_raro(cor)));
            }
            continue;
        };
        if cor_do_rotulo(&texto).as_deref() != Some(cor.as_str()) {
            trocas.push((nome, trocar_cor(&texto, cor)?));
        }
    }
    if trocas.is_empty() && novas.is_empty() {
        return Ok(None);
    }
    let erro = || String::from("Não foi possível refazer o datapack Servidor-Avisos-Spawn.");
    let mut escritor = ZipWriter::new(Cursor::new(Vec::with_capacity(datapack.len())));
    for i in 0..zip.len() {
        let entrada = zip.by_index_raw(i).map_err(|_| erro())?;
        let nome = entrada.name().map_err(|_| erro())?.into_owned();
        match trocas.iter().find(|(n, _)| *n == nome) {
            Some((_, texto)) => {
                drop(entrada);
                let opcoes =
                    SimpleFileOptions::default().compression_method(CompressionMethod::Deflated);
                escritor.start_file(nome, opcoes).map_err(|_| erro())?;
                escritor.write_all(texto.as_bytes()).map_err(|_| erro())?;
            }
            None => escritor.raw_copy_file(entrada).map_err(|_| erro())?,
        }
    }
    for (nome, texto) in novas {
        let opcoes = SimpleFileOptions::default().compression_method(CompressionMethod::Deflated);
        escritor.start_file(nome, opcoes).map_err(|_| erro())?;
        escritor.write_all(texto.as_bytes()).map_err(|_| erro())?;
    }
    Ok(Some(escritor.finish().map_err(|_| erro())?.into_inner()))
}

#[cfg(test)]
pub(crate) mod testes {
    use super::*;

    pub(crate) const CONFIG: &str = "{\n  \"broadcastRange\": -1,\n  \"partColors\": {\n    \"spawn_notification:biome\": \"WHITE\"\n  },\n  \"disabledSituations\": [\n    \"spawn_notification:alpha/*\",\n    \"spawn_notification:ultra_rare/*\",\n    \"spawn_notification:*/despawned\"\n  ],\n  \"debug\": false\n}\n";

    fn rotulo(cor: char, texto: &str) -> String {
        format!(
            "{{\n  \"type\": \"spawn_notification:full\",\n  \"conditions\": [],\n  \"message\": \"§{cor}{texto}§r\"\n}}"
        )
    }

    pub(crate) fn datapack() -> Vec<u8> {
        let mut z = ZipWriter::new(Cursor::new(Vec::new()));
        let o = SimpleFileOptions::default();
        z.start_file("pack.mcmeta", o).unwrap();
        z.write_all(b"{\"pack\":{\"pack_format\":48}}").unwrap();
        for (nome, cor, texto) in [
            ("label/legendary.json", '6', "Lendário"),
            ("label/mythical.json", '5', "Mítico"),
            ("label/ultra_beast.json", 'd', "Ultracriatura"),
            ("label/paradox.json", 'a', "Paradoxo"),
            ("label/pseudo.json", 'b', "Pseudo-lendário"),
        ] {
            z.start_file(format!("{PASTA_SEGMENTOS}{nome}"), o).unwrap();
            z.write_all(rotulo(cor, texto).as_bytes()).unwrap();
        }
        z.start_file(format!("{PASTA_SEGMENTOS}alpha.json"), o)
            .unwrap();
        z.write_all("{\"segments\":{\"1\":{\"message\": \"§eAlfa§r\"}}}".as_bytes())
            .unwrap();
        z.start_file(format!("{PASTA_SEGMENTOS}shiny.json"), o)
            .unwrap();
        z.write_all("{\"segments\":{\"1\":{\"message\":\"§cS§6h§ei§an§9y§r\"}}}".as_bytes())
            .unwrap();
        z.finish().unwrap().into_inner()
    }

    fn cat(id: &str, ligada: bool, cor: Option<&str>) -> CategoriaAviso {
        CategoriaAviso {
            id: id.into(),
            ligada,
            cor: cor.map(String::from),
        }
    }

    #[test]
    fn le_categorias_e_cores() {
        let lidas = ler(CONFIG, Some(&datapack())).unwrap();
        assert_eq!(lidas.len(), 8);
        assert_eq!(lidas[0], cat("shiny", true, None));
        assert_eq!(lidas[1], cat("legendary", true, Some("6")));
        assert_eq!(lidas[5], cat("pseudo", true, Some("b")));
        assert_eq!(lidas[6], cat("alpha", false, Some("e")));
        // Sem rótulo no datapack, o Ultra raro sai na cor do bucket: branco.
        assert_eq!(lidas[7], cat("ultra_rare", false, Some("f")));
        let sem_datapack = ler(CONFIG, None).unwrap();
        assert!(sem_datapack.iter().all(|c| c.cor.is_none()));
        assert!(ler("[]", None).is_err());
        assert!(ler("{\"disabledSituations\": 3}", None).is_err());
        assert!(ler("{}", None).unwrap().iter().all(|c| c.ligada));
        assert!(ler(CONFIG, Some(b"nao e zip")).is_err());
    }

    #[test]
    fn liga_e_desliga_mantendo_o_resto() {
        let novo = aplicar_config(
            CONFIG,
            &[cat("alpha", true, None), cat("legendary", false, None)],
        )
        .unwrap()
        .unwrap();
        let v: Value = serde_json::from_str(&novo).unwrap();
        assert_eq!(
            v["disabledSituations"],
            serde_json::json!([
                "spawn_notification:ultra_rare/*",
                "spawn_notification:*/despawned",
                "spawn_notification:legendary/*"
            ])
        );
        assert_eq!(v["partColors"]["spawn_notification:biome"], "WHITE");
        assert_eq!(v["broadcastRange"], -1);
        assert_eq!(
            novo,
            CONFIG.replace(
                "    \"spawn_notification:alpha/*\",\n    \"spawn_notification:ultra_rare/*\",\n    \"spawn_notification:*/despawned\"\n",
                "    \"spawn_notification:ultra_rare/*\",\n    \"spawn_notification:*/despawned\",\n    \"spawn_notification:legendary/*\"\n"
            )
        );
        let tudo_ligado = aplicar_config(
            CONFIG,
            &[cat("alpha", true, None), cat("ultra_rare", true, None)],
        )
        .unwrap()
        .unwrap();
        assert!(
            tudo_ligado.contains(
                "\"disabledSituations\": [\n    \"spawn_notification:*/despawned\"\n  ],"
            )
        );
        let colchetes = "{\"a\": \"[x]\\\"]\", \"disabledSituations\": [\"y]\"], \"b\": [1]}";
        let trocado = aplicar_config(colchetes, &[cat("shiny", false, None)])
            .unwrap()
            .unwrap();
        assert!(trocado.starts_with("{\"a\": \"[x]\\\"]\", \"disabledSituations\": [\n  \"y]\",\n  \"spawn_notification:shiny/*\"\n], \"b\": [1]}"));
        assert!(
            aplicar_config(
                "{\"disabledSituations\": [1]}",
                &[cat("shiny", false, None)]
            )
            .is_err()
        );
        assert_eq!(
            aplicar_config(CONFIG, &[cat("alpha", false, None)]).unwrap(),
            None
        );
        let sem_lista = aplicar_config("{}", &[cat("shiny", false, None)])
            .unwrap()
            .unwrap();
        assert!(sem_lista.contains("spawn_notification:shiny/*"));
    }

    #[test]
    fn troca_so_o_codigo_da_cor() {
        let texto = rotulo('6', "Lendário");
        assert_eq!(cor_do_rotulo(&texto).as_deref(), Some("6"));
        assert_eq!(trocar_cor(&texto, "c").unwrap(), rotulo('c', "Lendário"));
        assert!(trocar_cor(&texto, "g").is_err());
        assert!(trocar_cor(&texto, "cc").is_err());
        assert!(trocar_cor("{\"message\": \"Sem cor\"}", "c").is_err());
        assert_eq!(cor_do_rotulo("{\"message\": \"§zX\"}"), None);
        assert_eq!(cor_do_rotulo("{}"), None);
    }

    #[test]
    fn refaz_o_datapack_com_as_cores() {
        let zip = datapack();
        let novo = aplicar_cores(
            &zip,
            &[
                cat("legendary", true, Some("c")),
                cat("alpha", true, Some("e")),
            ],
        )
        .unwrap()
        .unwrap();
        let lidas = ler(CONFIG, Some(&novo)).unwrap();
        assert_eq!(lidas[1].cor.as_deref(), Some("c"));
        assert_eq!(lidas[2].cor.as_deref(), Some("5"));
        assert_eq!(lidas[6].cor.as_deref(), Some("e"));
        let mut z = ZipArchive::new(Cursor::new(novo.as_slice())).unwrap();
        assert_eq!(z.len(), 8);
        let shiny = ler_entrada(&mut z, &format!("{PASTA_SEGMENTOS}shiny.json")).unwrap();
        assert!(shiny.contains("§cS§6h§ei§an§9y§r"));
        assert_eq!(
            aplicar_cores(&zip, &[cat("legendary", true, Some("6"))]).unwrap(),
            None
        );
        assert_eq!(
            aplicar_cores(&zip, &[cat("shiny", true, None)]).unwrap(),
            None
        );
    }

    #[test]
    fn ultra_raro_ganha_rotulo_so_quando_muda_de_cor() {
        let zip = datapack();
        assert_eq!(
            aplicar_cores(&zip, &[cat("ultra_rare", true, Some("f"))]).unwrap(),
            None
        );
        let novo = aplicar_cores(&zip, &[cat("ultra_rare", true, Some("d"))])
            .unwrap()
            .unwrap();
        let mut z = ZipArchive::new(Cursor::new(novo.as_slice())).unwrap();
        assert_eq!(z.len(), 9);
        let texto = ler_entrada(&mut z, &format!("{PASTA_SEGMENTOS}ultra_rare.json")).unwrap();
        let v: Value = serde_json::from_str(&texto).unwrap();
        assert_eq!(v["conditions"][0]["matcher"][0], "buckets=ultra-rare");
        assert_eq!(v["segments"]["1"]["message"], "§dUltra raro§r");
        assert_eq!(
            ler(CONFIG, Some(&novo)).unwrap()[7].cor.as_deref(),
            Some("d")
        );
        // Com o rótulo criado, a próxima troca só muda o código, sem repetir o arquivo.
        let outra = aplicar_cores(&novo, &[cat("ultra_rare", true, Some("b"))])
            .unwrap()
            .unwrap();
        let mut z = ZipArchive::new(Cursor::new(outra.as_slice())).unwrap();
        assert_eq!(z.len(), 9);
        let texto = ler_entrada(&mut z, &format!("{PASTA_SEGMENTOS}ultra_rare.json")).unwrap();
        assert!(texto.contains("§bUltra raro§r"));
    }

    #[test]
    fn seguranca_so_categorias_e_cores_conhecidas() {
        let zip = datapack();
        for ruim in [
            vec![cat("../legendary", true, None)],
            vec![cat("label/legendary", true, None)],
            vec![cat("*", false, None)],
            vec![cat("Legendary", true, None)],
            vec![cat("shiny", true, Some("c"))],
            vec![cat("ultra_rare", true, Some("g"))],
            vec![cat("legendary", true, Some("§c"))],
            vec![cat("legendary", true, Some("C"))],
            vec![cat("legendary", true, Some("k"))],
            vec![cat("legendary", true, Some(""))],
            vec![cat("legendary", true, None), cat("legendary", false, None)],
            vec![],
        ] {
            assert!(aplicar_config(CONFIG, &ruim).is_err(), "{ruim:?}");
            assert!(aplicar_cores(&zip, &ruim).is_err(), "{ruim:?}");
        }
        let muitas: Vec<_> = (0..9).map(|_| cat("shiny", true, None)).collect();
        assert!(validar(&muitas).is_err());
        assert!(
            serde_json::from_str::<CategoriaAviso>(
                r#"{"id":"shiny","ligada":true,"cor":null,"x":1}"#
            )
            .is_err()
        );
    }

    #[test]
    fn datapack_sem_rotulo_ou_grande_demais() {
        let mut z = ZipWriter::new(Cursor::new(Vec::new()));
        z.start_file("pack.mcmeta", SimpleFileOptions::default())
            .unwrap();
        z.write_all(b"{}").unwrap();
        let vazio = z.finish().unwrap().into_inner();
        assert!(aplicar_cores(&vazio, &[cat("legendary", true, Some("c"))]).is_err());
        let grande = vec![0u8; LIMITE_ZIP_BYTES as usize + 1];
        assert!(aplicar_cores(&grande, &[cat("legendary", true, Some("c"))]).is_err());
    }
}
