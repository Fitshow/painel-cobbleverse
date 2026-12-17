//! Catálogo de ids para o autocompletar (RG-13): itens, biomas e estruturas do Minecraft, dos
//! mods e dos datapacks.
//!
//! - Minecraft: `generated/reports/registries.json` (gerado uma vez com `--reports`) e os
//!   `data/minecraft/worldgen/...` de dentro do .jar do servidor em `versions/`. Sem o relatório,
//!   os itens vêm da lista embutida da 1.21.1 (`recursos/itens-minecraft-1.21.1.txt`, tirada do
//!   mesmo relatório): o .jar do servidor não traz os modelos dos itens, e sem ela faltariam itens
//!   como `minecraft:shears`.
//! - Mods e datapacks: nomes das entradas dos .jar e .zip, sem descompactar nada. Só o
//!   diretório central do zip é lido, com limite de tamanho e de quantidade de entradas.
//!
//! Todo id passa por `IdJogo::novo`; entradas com `..` ou caminho absoluto são ignoradas.

use std::collections::{BTreeMap, BTreeSet};
use std::fs::{self, File};
use std::io::{Read, Seek, SeekFrom};
use std::path::Path;
use std::time::SystemTime;

use serde::Serialize;

use crate::seguranca::caminho::resolver_dentro;
use crate::servidor::validacao::IdJogo;

/// O que o autocompletar pode pedir.
#[derive(Debug, Clone, Copy, PartialEq, Eq, PartialOrd, Ord, Serialize)]
#[serde(rename_all = "lowercase")]
pub enum TipoCatalogo {
    Item,
    Bioma,
    Estrutura,
}

impl TipoCatalogo {
    pub fn de_texto(texto: &str) -> Result<Self, String> {
        match texto {
            "item" => Ok(Self::Item),
            "bioma" => Ok(Self::Bioma),
            "estrutura" => Ok(Self::Estrutura),
            _ => Err("Tipo de catálogo inválido: use item, bioma ou estrutura.".into()),
        }
    }
}

/// Maior arquivo .jar/.zip lido.
pub const ZIP_MAXIMO: u64 = 1024 * 1024 * 1024;
/// Maior diretório central aceito e máximo de entradas por arquivo (contra zip bomb).
pub const DIRETORIO_MAXIMO: u64 = 32 * 1024 * 1024;
pub const ENTRADAS_MAXIMAS: usize = 200_000;
/// Maior `registries.json` lido.
const RELATORIO_MAXIMO: u64 = 64 * 1024 * 1024;
/// Máximo de arquivos visitados numa pasta de datapack.
const ARQUIVOS_MAXIMOS_PASTA: usize = 100_000;

/// Lê os nomes das entradas de um zip pelo diretório central, sem descompactar.
pub fn nomes_no_zip(caminho: &Path) -> Result<Vec<String>, String> {
    let erro = || String::from("Arquivo .jar ou .zip inválido.");
    let mut arquivo = File::open(caminho).map_err(|_| erro())?;
    let tamanho = arquivo.metadata().map_err(|_| erro())?.len();
    if !(22..=ZIP_MAXIMO).contains(&tamanho) {
        return Err(erro());
    }
    // O fim do diretório central fica nos últimos 22 bytes + comentário (até 64 KB).
    let cauda_tamanho = tamanho.min(22 + 65_535);
    arquivo
        .seek(SeekFrom::Start(tamanho - cauda_tamanho))
        .map_err(|_| erro())?;
    let mut cauda = vec![0u8; cauda_tamanho as usize];
    arquivo.read_exact(&mut cauda).map_err(|_| erro())?;
    let fim = (0..=cauda.len() - 22)
        .rev()
        .find(|&i| cauda[i..i + 4] == [0x50, 0x4b, 0x05, 0x06])
        .ok_or_else(erro)?;
    let u16_em = |b: &[u8], i: usize| u16::from_le_bytes([b[i], b[i + 1]]);
    let u32_em = |b: &[u8], i: usize| u32::from_le_bytes([b[i], b[i + 1], b[i + 2], b[i + 3]]);
    let total = usize::from(u16_em(&cauda, fim + 10));
    let dir_tamanho = u64::from(u32_em(&cauda, fim + 12));
    let dir_inicio = u64::from(u32_em(&cauda, fim + 16));
    if total == 0xffff || dir_inicio == 0xffff_ffff {
        return Err("Zip64 não é suportado no catálogo.".into());
    }
    if total > ENTRADAS_MAXIMAS
        || dir_tamanho > DIRETORIO_MAXIMO
        || dir_inicio.saturating_add(dir_tamanho) > tamanho
    {
        return Err(erro());
    }
    arquivo
        .seek(SeekFrom::Start(dir_inicio))
        .map_err(|_| erro())?;
    let mut dir = vec![0u8; dir_tamanho as usize];
    arquivo.read_exact(&mut dir).map_err(|_| erro())?;

    let mut nomes = Vec::with_capacity(total);
    let mut i = 0usize;
    while nomes.len() < total {
        if i + 46 > dir.len() || dir[i..i + 4] != [0x50, 0x4b, 0x01, 0x02] {
            break;
        }
        let nome_tam = usize::from(u16_em(&dir, i + 28));
        let extra_tam = usize::from(u16_em(&dir, i + 30));
        let coment_tam = usize::from(u16_em(&dir, i + 32));
        let nome_fim = i + 46 + nome_tam;
        if nome_fim > dir.len() {
            break;
        }
        if let Ok(nome) = std::str::from_utf8(&dir[i + 46..nome_fim]) {
            nomes.push(nome.to_string());
        }
        i = nome_fim + extra_tam + coment_tam;
    }
    Ok(nomes)
}

/// Converte o caminho de uma entrada (`data/<ns>/worldgen/biome/<p>.json`,
/// `assets/<ns>/models/item/<p>.json`) em (tipo, id). Outros caminhos dão `None`.
pub fn id_da_entrada(caminho: &str) -> Option<(TipoCatalogo, String)> {
    if caminho.starts_with('/') || caminho.contains('\\') || caminho.split('/').any(|p| p == "..") {
        return None;
    }
    let sem_ext = caminho.strip_suffix(".json")?;
    let partes: Vec<&str> = sem_ext.splitn(5, '/').collect();
    let (tipo, ns, resto) = match partes.as_slice() {
        ["data", ns, "worldgen", "biome", resto] => (TipoCatalogo::Bioma, *ns, *resto),
        ["data", ns, "worldgen", "structure", resto] => (TipoCatalogo::Estrutura, *ns, *resto),
        ["assets", ns, "models", "item", resto] => (TipoCatalogo::Item, *ns, *resto),
        _ => return None,
    };
    let id = IdJogo::novo(&format!("{ns}:{resto}")).ok()?;
    Some((tipo, id.as_str().to_string()))
}

/// Ids conhecidos, por tipo.
#[derive(Debug, Default, Clone, PartialEq, Eq)]
pub struct Catalogo {
    pub ids: BTreeMap<TipoCatalogo, BTreeSet<String>>,
}

impl Catalogo {
    fn adicionar(&mut self, tipo: TipoCatalogo, id: String) {
        self.ids.entry(tipo).or_default().insert(id);
    }

    fn adicionar_entrada(&mut self, caminho: &str) {
        if let Some((tipo, id)) = id_da_entrada(caminho) {
            self.adicionar(tipo, id);
        }
    }

    pub fn de(&self, tipo: TipoCatalogo) -> Vec<String> {
        self.ids
            .get(&tipo)
            .map(|s| s.iter().cloned().collect())
            .unwrap_or_default()
    }
}

/// Itens do Minecraft 1.21.1, do relatório `--reports` da versão do COBBLEVERSE (sem o `air`).
const ITENS_VANILLA: &str = include_str!("../../recursos/itens-minecraft-1.21.1.txt");

/// Itens da lista embutida, cada um validado como os outros ids.
fn adicionar_itens_vanilla(catalogo: &mut Catalogo) {
    for linha in ITENS_VANILLA.lines() {
        if let Ok(id) = IdJogo::novo(linha.trim()) {
            catalogo.adicionar(TipoCatalogo::Item, id.as_str().to_string());
        }
    }
}

/// Lê os ids dos registros do `generated/reports/registries.json`; `false` se não houver.
fn ler_relatorio(base: &Path, catalogo: &mut Catalogo) -> bool {
    let Ok(caminho) = resolver_dentro(base, "generated/reports/registries.json") else {
        return false;
    };
    let pequeno = caminho
        .symlink_metadata()
        .is_ok_and(|m| m.is_file() && m.len() <= RELATORIO_MAXIMO);
    let Some(json) = pequeno
        .then(|| fs::read_to_string(&caminho).ok())
        .flatten()
        .and_then(|t| serde_json::from_str::<serde_json::Value>(&t).ok())
    else {
        return false;
    };
    for (registro, tipo) in [
        ("minecraft:item", TipoCatalogo::Item),
        ("minecraft:worldgen/biome", TipoCatalogo::Bioma),
        ("minecraft:worldgen/structure", TipoCatalogo::Estrutura),
    ] {
        if let Some(entradas) = json
            .get(registro)
            .and_then(|r| r.get("entries"))
            .and_then(|e| e.as_object())
        {
            for id in entradas.keys() {
                if let Ok(id) = IdJogo::novo(id) {
                    catalogo.adicionar(tipo, id.as_str().to_string());
                }
            }
        }
    }
    true
}

/// Arquivos .jar/.zip (sem links) de uma pasta dentro do servidor, até `profundidade` níveis.
fn arquivos_zip(base: &Path, relativo: &str, profundidade: usize) -> Vec<std::path::PathBuf> {
    let Ok(raiz) = resolver_dentro(base, relativo) else {
        return Vec::new();
    };
    let mut achados = Vec::new();
    let mut pendentes = vec![(raiz, 0)];
    while let Some((pasta, nivel)) = pendentes.pop() {
        let Ok(entradas) = fs::read_dir(&pasta) else {
            continue;
        };
        for entrada in entradas.flatten() {
            let Ok(meta) = entrada.path().symlink_metadata() else {
                continue;
            };
            let nome = entrada.file_name().to_string_lossy().to_lowercase();
            if meta.is_file() && (nome.ends_with(".jar") || nome.ends_with(".zip")) {
                achados.push(entrada.path());
            } else if meta.is_dir() && nivel < profundidade {
                pendentes.push((entrada.path(), nivel + 1));
            }
        }
    }
    achados.sort();
    achados
}

/// Datapack em pasta: caminhos relativos dos arquivos dentro de `data/`.
fn ler_pasta_datapack(pasta: &Path, catalogo: &mut Catalogo) {
    let mut pendentes = vec![pasta.join("data")];
    let mut visitados = 0;
    while let Some(atual) = pendentes.pop() {
        let Ok(entradas) = fs::read_dir(&atual) else {
            continue;
        };
        for entrada in entradas.flatten() {
            visitados += 1;
            if visitados > ARQUIVOS_MAXIMOS_PASTA {
                return;
            }
            let Ok(meta) = entrada.path().symlink_metadata() else {
                continue;
            };
            if meta.is_dir() {
                pendentes.push(entrada.path());
            } else if meta.is_file()
                && let Ok(relativo) = entrada.path().strip_prefix(pasta)
            {
                let texto = relativo
                    .components()
                    .map(|c| c.as_os_str().to_string_lossy())
                    .collect::<Vec<_>>()
                    .join("/");
                catalogo.adicionar_entrada(&texto);
            }
        }
    }
}

/// Monta o catálogo da pasta do servidor (`mundo` é o `level-name`).
pub fn montar(base: &Path, mundo: &str) -> Catalogo {
    let mut catalogo = Catalogo::default();
    // A lista embutida é da 1.21.1: só vale para um servidor dessa versão.
    let versao_121 = resolver_dentro(base, "versions/1.21.1")
        .is_ok_and(|p| p.symlink_metadata().is_ok_and(|m| m.is_dir()));
    if !ler_relatorio(base, &mut catalogo) && versao_121 {
        adicionar_itens_vanilla(&mut catalogo);
    }
    let mut zips = arquivos_zip(base, "mods", 0);
    zips.extend(arquivos_zip(base, "versions", 2));
    // As duas valem: a da raiz (Global Packs) e a do mundo.
    let datapacks = ["datapacks".to_string(), format!("{mundo}/datapacks")];
    for pasta in &datapacks {
        zips.extend(arquivos_zip(base, pasta, 0));
    }
    for zip in zips {
        for nome in nomes_no_zip(&zip).unwrap_or_default() {
            catalogo.adicionar_entrada(&nome);
        }
    }
    for relativa in &datapacks {
        let Ok(entradas) = resolver_dentro(base, relativa).and_then(|pasta| {
            fs::read_dir(pasta).map_err(|_| String::from("Pasta de datapacks ausente."))
        }) else {
            continue;
        };
        for entrada in entradas.flatten() {
            if entrada.path().symlink_metadata().is_ok_and(|m| m.is_dir()) {
                ler_pasta_datapack(&entrada.path(), &mut catalogo);
            }
        }
    }
    catalogo
}

/// Nome, tamanho e data de um arquivo da pasta `mods`.
pub type ArquivoMod = (String, u64, Option<SystemTime>);

/// Assinatura da pasta `mods` (nome, tamanho e data de cada arquivo): muda quando um mod
/// entra, sai ou é trocado, e aí o catálogo é refeito.
pub fn assinatura_mods(base: &Path) -> Vec<ArquivoMod> {
    let mut lista: Vec<_> = arquivos_zip(base, "mods", 0)
        .into_iter()
        .filter_map(|p| {
            let meta = p.symlink_metadata().ok()?;
            Some((
                p.file_name()?.to_string_lossy().into_owned(),
                meta.len(),
                meta.modified().ok(),
            ))
        })
        .collect();
    lista.sort();
    lista
}

/// Catálogo guardado, refeito quando a pasta do servidor ou a pasta `mods` mudam.
#[derive(Default)]
pub struct Cache {
    chave: Option<(std::path::PathBuf, Vec<ArquivoMod>)>,
    catalogo: Catalogo,
}

impl Cache {
    pub fn obter(&mut self, base: &Path, mundo: &str, tipo: TipoCatalogo) -> Vec<String> {
        let chave = (base.to_path_buf(), assinatura_mods(base));
        if self.chave.as_ref() != Some(&chave) {
            self.catalogo = montar(base, mundo);
            self.chave = Some(chave);
        }
        self.catalogo.de(tipo)
    }
}

#[cfg(test)]
pub mod testes {
    use super::*;
    use crate::servidor::maliciosas::maliciosas;
    use std::path::PathBuf;

    /// Monta um zip com entradas vazias (método "stored"), como um .jar de teste.
    pub fn zip_de_teste(nomes: &[&str]) -> Vec<u8> {
        let mut corpo = Vec::new();
        let mut central = Vec::new();
        for nome in nomes {
            let deslocamento = corpo.len() as u32;
            corpo.extend_from_slice(&[0x50, 0x4b, 0x03, 0x04, 20, 0, 0, 0, 0, 0]);
            corpo.extend_from_slice(&[0; 16]);
            corpo.extend_from_slice(&(nome.len() as u16).to_le_bytes());
            corpo.extend_from_slice(&0u16.to_le_bytes());
            corpo.extend_from_slice(nome.as_bytes());
            central.extend_from_slice(&[0x50, 0x4b, 0x01, 0x02, 20, 0, 20, 0, 0, 0, 0, 0]);
            central.extend_from_slice(&[0; 16]);
            central.extend_from_slice(&(nome.len() as u16).to_le_bytes());
            central.extend_from_slice(&[0; 12]);
            central.extend_from_slice(&deslocamento.to_le_bytes());
            central.extend_from_slice(nome.as_bytes());
        }
        let inicio = corpo.len() as u32;
        let tamanho = central.len() as u32;
        let mut zip = corpo;
        zip.extend_from_slice(&central);
        zip.extend_from_slice(&[0x50, 0x4b, 0x05, 0x06, 0, 0, 0, 0]);
        zip.extend_from_slice(&(nomes.len() as u16).to_le_bytes());
        zip.extend_from_slice(&(nomes.len() as u16).to_le_bytes());
        zip.extend_from_slice(&tamanho.to_le_bytes());
        zip.extend_from_slice(&inicio.to_le_bytes());
        zip.extend_from_slice(&0u16.to_le_bytes());
        zip
    }

    struct Temp(PathBuf);

    impl Temp {
        fn nova(nome: &str) -> Self {
            let pasta =
                std::env::temp_dir().join(format!("painel-catalogo-{nome}-{}", std::process::id()));
            let _ = fs::remove_dir_all(&pasta);
            fs::create_dir_all(&pasta).unwrap();
            Temp(pasta)
        }

        fn arquivo(&self, relativo: &str, conteudo: &[u8]) {
            let caminho = self.0.join(relativo);
            fs::create_dir_all(caminho.parent().unwrap()).unwrap();
            fs::write(caminho, conteudo).unwrap();
        }
    }

    impl Drop for Temp {
        fn drop(&mut self) {
            let _ = fs::remove_dir_all(&self.0);
        }
    }

    #[test]
    fn le_os_nomes_de_um_jar_de_teste() {
        let t = Temp::nova("jar");
        let nomes = [
            "fabric.mod.json",
            "assets/cobblemon/models/item/poke_ball.json",
            "data/terralith/worldgen/biome/moonlight_grove.json",
        ];
        t.arquivo("mods/cobblemon.jar", &zip_de_teste(&nomes));
        assert_eq!(
            nomes_no_zip(&t.0.join("mods/cobblemon.jar")).unwrap(),
            nomes
        );
    }

    #[test]
    fn converte_caminhos_em_ids() {
        assert_eq!(
            id_da_entrada("data/terralith/worldgen/biome/cave/deep_caves.json"),
            Some((TipoCatalogo::Bioma, "terralith:cave/deep_caves".into()))
        );
        assert_eq!(
            id_da_entrada("data/cobbleverse/worldgen/structure/gym.json"),
            Some((TipoCatalogo::Estrutura, "cobbleverse:gym".into()))
        );
        assert_eq!(
            id_da_entrada("assets/cobblemon/models/item/poke_ball.json"),
            Some((TipoCatalogo::Item, "cobblemon:poke_ball".into()))
        );
        for ruim in [
            "data/x/worldgen/biome/../../../etc.json",
            "/data/x/worldgen/biome/a.json",
            "data\\x\\worldgen\\biome\\a.json",
            "data/X/worldgen/biome/A.json",
            "data/x/worldgen/biome/a.txt",
            "data/x/loot_tables/a.json",
            "data/x/worldgen/biome/<b>.json",
        ] {
            assert_eq!(id_da_entrada(ruim), None, "aceitou {ruim:?}");
        }
    }

    #[test]
    fn sem_relatorio_os_itens_vem_da_lista_embutida() {
        let t = Temp::nova("embutida");
        t.arquivo(
            "versions/1.21.1/server-1.21.1.jar",
            &zip_de_teste(&["x/y.json"]),
        );
        t.arquivo(
            "mods/cobblemon.jar",
            &zip_de_teste(&["assets/cobblemon/models/item/poke_ball.json"]),
        );
        let itens = montar(&t.0, "world").de(TipoCatalogo::Item);
        assert!(itens.len() > 1300, "{}", itens.len());
        for id in [
            "minecraft:shears",
            "minecraft:diamond",
            "cobblemon:poke_ball",
        ] {
            assert!(itens.iter().any(|i| i == id), "faltou {id}");
        }
        assert!(!itens.iter().any(|i| i == "minecraft:air"));
        // A lista embutida só tem ids válidos, um por linha.
        for linha in ITENS_VANILLA.lines() {
            assert!(IdJogo::novo(linha).is_ok(), "{linha:?}");
        }
        // Outra versão: a lista da 1.21.1 não entra.
        let outra = Temp::nova("embutida-outra");
        outra.arquivo(
            "versions/1.20.1/server-1.20.1.jar",
            &zip_de_teste(&["x/y.json"]),
        );
        assert!(montar(&outra.0, "world").de(TipoCatalogo::Item).is_empty());
    }

    #[test]
    fn monta_com_relatorio_mods_versoes_e_datapacks() {
        let t = Temp::nova("montar");
        t.arquivo(
            "generated/reports/registries.json",
            br#"{"minecraft:item":{"entries":{"minecraft:diamond":{"protocol_id":1},"minecraft:stick":{"protocol_id":2},"../x":{}}}}"#,
        );
        t.arquivo(
            "versions/1.21.1/server-1.21.1.jar",
            &zip_de_teste(&["data/minecraft/worldgen/biome/plains.json"]),
        );
        t.arquivo(
            "mods/cobblemon.jar",
            &zip_de_teste(&["assets/cobblemon/models/item/poke_ball.json"]),
        );
        t.arquivo(
            "mods/terralith.jar",
            &zip_de_teste(&["data/terralith/worldgen/biome/moonlight_grove.json"]),
        );
        t.arquivo(
            "world/datapacks/cobbleverse.zip",
            &zip_de_teste(&["data/cobbleverse/worldgen/structure/gym.json"]),
        );
        t.arquivo(
            "world/datapacks/Regras/data/regras/worldgen/structure/casa.json",
            b"{}",
        );
        t.arquivo(
            "datapacks/raiz.zip",
            &zip_de_teste(&["data/raiz/worldgen/structure/torre.json"]),
        );
        let c = montar(&t.0, "world");
        assert_eq!(
            c.de(TipoCatalogo::Item),
            [
                "cobblemon:poke_ball",
                "minecraft:diamond",
                "minecraft:stick"
            ]
        );
        assert_eq!(
            c.de(TipoCatalogo::Bioma),
            ["minecraft:plains", "terralith:moonlight_grove"]
        );
        assert_eq!(
            c.de(TipoCatalogo::Estrutura),
            ["cobbleverse:gym", "raiz:torre", "regras:casa"]
        );
    }

    #[test]
    fn cache_refeito_quando_a_pasta_mods_muda() {
        let t = Temp::nova("cache");
        t.arquivo(
            "mods/a.jar",
            &zip_de_teste(&["assets/a/models/item/x.json"]),
        );
        let mut cache = Cache::default();
        assert_eq!(cache.obter(&t.0, "world", TipoCatalogo::Item), ["a:x"]);
        t.arquivo("world/datapacks/p/data/p/worldgen/biome/b.json", b"{}");
        assert!(
            cache.obter(&t.0, "world", TipoCatalogo::Bioma).is_empty(),
            "sem mudança nos mods, usa o cache"
        );
        t.arquivo(
            "mods/b.jar",
            &zip_de_teste(&["assets/b/models/item/y.json"]),
        );
        assert_eq!(
            cache.obter(&t.0, "world", TipoCatalogo::Item),
            ["a:x", "b:y"]
        );
        assert_eq!(cache.obter(&t.0, "world", TipoCatalogo::Bioma), ["p:b"]);
    }

    #[test]
    fn zip_bomb_e_zips_quebrados_sao_recusados() {
        let t = Temp::nova("bomba");
        // Diz ter 65 mil entradas num diretório central que não existe.
        let mut falso = zip_de_teste(&["a"]);
        let n = falso.len();
        falso[n - 12..n - 10].copy_from_slice(&0xfffeu16.to_le_bytes());
        falso[n - 10..n - 6].copy_from_slice(&(DIRETORIO_MAXIMO as u32 + 1).to_le_bytes());
        t.arquivo("mods/bomba.jar", &falso);
        assert!(nomes_no_zip(&t.0.join("mods/bomba.jar")).is_err());

        let mut zip64 = zip_de_teste(&["a"]);
        let n = zip64.len();
        zip64[n - 12..n - 10].copy_from_slice(&0xffffu16.to_le_bytes());
        t.arquivo("mods/zip64.jar", &zip64);
        assert!(nomes_no_zip(&t.0.join("mods/zip64.jar")).is_err());

        t.arquivo("mods/vazio.jar", b"");
        t.arquivo("mods/lixo.jar", &[7u8; 4096]);
        assert!(nomes_no_zip(&t.0.join("mods/vazio.jar")).is_err());
        assert!(nomes_no_zip(&t.0.join("mods/lixo.jar")).is_err());
        // Um jar quebrado não derruba o catálogo.
        t.arquivo(
            "mods/bom.jar",
            &zip_de_teste(&["assets/bom/models/item/ok.json"]),
        );
        assert_eq!(montar(&t.0, "world").de(TipoCatalogo::Item), ["bom:ok"]);
    }

    #[test]
    fn entradas_com_ponto_ponto_e_mundo_fora_da_pasta_sao_ignorados() {
        let t = Temp::nova("ponto");
        t.arquivo(
            "mods/mau.jar",
            &zip_de_teste(&[
                "assets/../../../../etc/models/item/x.json",
                "data/ok/worldgen/biome/../../../../../x.json",
                "assets/ok/models/item/bom.json",
            ]),
        );
        let c = montar(&t.0, "world");
        assert_eq!(c.de(TipoCatalogo::Item), ["ok:bom"]);
        assert!(c.de(TipoCatalogo::Bioma).is_empty());
        for caminho in maliciosas("caminhos") {
            assert_eq!(
                montar(&t.0, &caminho).de(TipoCatalogo::Estrutura),
                Vec::<String>::new()
            );
        }
    }

    #[test]
    fn tipo_vem_de_texto_validado() {
        assert_eq!(TipoCatalogo::de_texto("bioma"), Ok(TipoCatalogo::Bioma));
        for ruim in ["", "Item", "itens", "item\n", "../item"] {
            assert!(TipoCatalogo::de_texto(ruim).is_err());
        }
    }
}
