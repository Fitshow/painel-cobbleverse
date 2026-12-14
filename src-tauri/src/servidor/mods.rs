//! Mods e datapacks: lê o `fabric.mod.json` dos `.jar`, diz de onde cada um veio (modpack
//! COBBLEVERSE ou servidor, pelos ids conhecidos e por uma lista base gravada na primeira vez) e
//! liga/desliga movendo o arquivo entre `mods` e `mods_removidos` (ou entre as pastas de
//! [`pastas`], nos datapacks).

use std::collections::BTreeSet;
use std::fs;
use std::io::{Read, Seek};
use std::path::{Path, PathBuf};

use serde::{Deserialize, Serialize};
use zip::ZipArchive;

use crate::seguranca::caminho::resolver_dentro;

/// Limites da leitura dos `.jar`.
const JAR_MAXIMO_BYTES: u64 = 512 * 1024 * 1024;
const ENTRADAS_MAXIMAS: usize = 200_000;
const FABRIC_MOD_JSON_MAXIMO: u64 = 1024 * 1024;
const ARQUIVOS_MAXIMOS: usize = 2_000;

/// Pasta de datapacks na raiz do servidor, carregada pelo mod Global Packs do COBBLEVERSE.
const DATAPACKS_DA_RAIZ: &str = "datapacks";

/// Mods que não vêm no COBBLEVERSE: foram postos no servidor. A lista base não os separa, porque
/// eles já estavam lá quando o painel foi aberto pela primeira vez. O segundo valor diz se os
/// jogadores também precisam do mod: o `environment` deles é `*` mesmo quando só o servidor usa.
const MODS_DO_SERVIDOR: &[(&str, bool)] = &[
    ("bluemap", false),
    ("chunkloaders", true),
    ("chunky", false),
    ("essential_commands", false),
    ("ledger", false),
    ("serverpause", false),
    ("spark", false),
    ("spawn_notification", false),
    ("textile_backup", false),
];

/// Mod ou datapack.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub enum TipoPacote {
    Mod,
    Datapack,
}

/// De onde veio.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub enum Origem {
    /// Estava lá na primeira vez que o painel olhou e não é um mod conhecido do servidor.
    Cobbleverse,
    /// Foi posto depois, no servidor.
    Servidor,
}

/// O que o `fabric.mod.json` diz.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct InfoFabric {
    pub id: String,
    pub nome: String,
    pub versao: String,
    /// `*`, `client` ou `server`.
    pub ambiente: String,
}

/// Uma linha da tabela de Mods e Datapacks.
#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Pacote {
    pub tipo: TipoPacote,
    pub arquivo: String,
    pub nome: String,
    pub versao: Option<String>,
    pub origem: Origem,
    pub ligado: bool,
    /// Mod que os jogadores também precisam ter (ambiente `*` ou `client`, posto no servidor).
    pub cliente_tambem: bool,
}

#[derive(Deserialize)]
struct FabricModJson {
    id: String,
    name: Option<String>,
    version: String,
    environment: Option<String>,
}

fn texto_limpo(texto: &str, maximo: usize) -> String {
    texto
        .chars()
        .filter(|c| !c.is_control())
        .take(maximo)
        .collect::<String>()
        .trim()
        .to_string()
}

/// Lê o `fabric.mod.json` de um `.jar`, com limites de tamanho e de entradas.
pub fn ler_fabric<R: Read + Seek>(leitor: R) -> Option<InfoFabric> {
    let mut zip = ZipArchive::new(leitor).ok()?;
    if zip.len() > ENTRADAS_MAXIMAS {
        return None;
    }
    let entrada = zip.by_name("fabric.mod.json").ok()?;
    if entrada.size() > FABRIC_MOD_JSON_MAXIMO {
        return None;
    }
    let mut texto = String::new();
    entrada
        .take(FABRIC_MOD_JSON_MAXIMO)
        .read_to_string(&mut texto)
        .ok()?;
    let json: FabricModJson = serde_json::from_str(&texto).ok()?;
    let ambiente = match json.environment.as_deref() {
        Some("client") => "client",
        Some("server") => "server",
        _ => "*",
    };
    Some(InfoFabric {
        id: texto_limpo(&json.id, 64),
        nome: texto_limpo(json.name.as_deref().unwrap_or(&json.id), 100),
        versao: texto_limpo(&json.version, 64),
        ambiente: ambiente.into(),
    })
}

/// Nome de arquivo aceito: um componente só, sem `..`, com a extensão do tipo.
pub fn arquivo_valido(tipo: TipoPacote, arquivo: &str) -> bool {
    let extensao = match tipo {
        TipoPacote::Mod => ".jar",
        TipoPacote::Datapack => ".zip",
    };
    !arquivo.is_empty()
        && arquivo.len() <= 200
        && !arquivo.contains(['/', '\\', ':', '\0'])
        && !arquivo.starts_with('.')
        && arquivo.ends_with(extensao)
        && arquivo.len() > extensao.len()
}

/// Pasta de datapacks que o servidor usa, relativa à pasta dele: `datapacks` da raiz, se existir
/// (Global Packs), ou `<mundo>/datapacks`, a do Minecraft.
pub fn pasta_datapacks(base: &Path, mundo: &str) -> String {
    let da_raiz = resolver_dentro(base, DATAPACKS_DA_RAIZ)
        .is_ok_and(|p| p.symlink_metadata().is_ok_and(|m| m.is_dir()));
    if da_raiz {
        DATAPACKS_DA_RAIZ.into()
    } else {
        format!("{mundo}/{DATAPACKS_DA_RAIZ}")
    }
}

/// Pastas (relativas à pasta do servidor) de ligados e desligados de um tipo.
pub fn pastas(base: &Path, tipo: TipoPacote, mundo: &str) -> (String, String) {
    let ligados = match tipo {
        TipoPacote::Mod => "mods".into(),
        TipoPacote::Datapack => pasta_datapacks(base, mundo),
    };
    let desligados = format!("{ligados}_removidos");
    (ligados, desligados)
}

/// Arquivos de um tipo numa pasta (sem seguir links, sem subpastas).
pub(crate) fn arquivos_em(
    base: &Path,
    relativa: &str,
    tipo: TipoPacote,
) -> Result<Vec<(String, PathBuf)>, String> {
    let pasta = resolver_dentro(base, relativa)?;
    let Ok(entradas) = fs::read_dir(&pasta) else {
        return Ok(Vec::new());
    };
    let mut lista = Vec::new();
    for entrada in entradas.flatten().take(ARQUIVOS_MAXIMOS) {
        let Some(nome) = entrada.file_name().to_str().map(String::from) else {
            continue;
        };
        let e_arquivo = entrada.path().symlink_metadata().is_ok_and(|m| m.is_file());
        if e_arquivo && arquivo_valido(tipo, &nome) {
            lista.push((nome, entrada.path()));
        }
    }
    lista.sort();
    Ok(lista)
}

/// Lista mods e datapacks, ligados e desligados. `base_inicial` é a lista base (nomes de arquivo
/// do modpack); o que não estiver nela, ou for um mod conhecido do servidor, é do servidor.
pub fn listar(
    base: &Path,
    mundo: &str,
    base_inicial: &BTreeSet<String>,
) -> Result<Vec<Pacote>, String> {
    let mut lista = Vec::new();
    for tipo in [TipoPacote::Mod, TipoPacote::Datapack] {
        let (ligados, desligados) = pastas(base, tipo, mundo);
        for (pasta, ligado) in [(ligados, true), (desligados, false)] {
            for (arquivo, caminho) in arquivos_em(base, &pasta, tipo)? {
                let info = match tipo {
                    TipoPacote::Mod => fs::metadata(&caminho)
                        .ok()
                        .filter(|m| m.len() <= JAR_MAXIMO_BYTES)
                        .and_then(|_| fs::File::open(&caminho).ok())
                        .and_then(|f| ler_fabric(std::io::BufReader::new(f))),
                    TipoPacote::Datapack => None,
                };
                let conhecido = info.as_ref().and_then(|i| {
                    MODS_DO_SERVIDOR
                        .iter()
                        .find(|(id, _)| *id == i.id)
                        .map(|(_, cliente)| *cliente)
                });
                let origem = if conhecido.is_none() && base_inicial.contains(&arquivo) {
                    Origem::Cobbleverse
                } else {
                    Origem::Servidor
                };
                let cliente_tambem = tipo == TipoPacote::Mod
                    && origem == Origem::Servidor
                    && conhecido
                        .unwrap_or_else(|| info.as_ref().is_some_and(|i| i.ambiente != "server"));
                let nome = info.as_ref().map_or_else(
                    || {
                        arquivo
                            .trim_end_matches(".jar")
                            .trim_end_matches(".zip")
                            .to_string()
                    },
                    |i| i.nome.clone(),
                );
                lista.push(Pacote {
                    tipo,
                    nome,
                    versao: info.map(|i| i.versao),
                    origem,
                    ligado,
                    cliente_tambem,
                    arquivo,
                });
            }
        }
    }
    Ok(lista)
}

/// Nomes de arquivo de mods e datapacks agora (para gravar a lista base na primeira vez).
pub fn nomes_atuais(base: &Path, mundo: &str) -> Result<BTreeSet<String>, String> {
    Ok(listar(base, mundo, &BTreeSet::new())?
        .into_iter()
        .map(|p| p.arquivo)
        .collect())
}

/// Liga ou desliga movendo o arquivo entre as pastas. Quem chama garante o servidor desligado.
pub fn mover(
    base: &Path,
    mundo: &str,
    tipo: TipoPacote,
    arquivo: &str,
    ligar: bool,
) -> Result<(), String> {
    if !arquivo_valido(tipo, arquivo) || mundo.contains(['/', '\\']) {
        return Err("Escolha um arquivo da lista.".into());
    }
    let (ligados, desligados) = pastas(base, tipo, mundo);
    let (de, para) = if ligar {
        (desligados, ligados)
    } else {
        (ligados, desligados)
    };
    let origem = resolver_dentro(base, &format!("{de}/{arquivo}"))?;
    if !origem.symlink_metadata().is_ok_and(|m| m.is_file()) {
        return Err("Esse arquivo não está mais lá.".into());
    }
    let pasta_destino = resolver_dentro(base, &para)?;
    fs::create_dir_all(&pasta_destino)
        .map_err(|_| String::from("Não foi possível criar a pasta de destino."))?;
    let destino = resolver_dentro(base, &format!("{para}/{arquivo}"))?;
    if destino.symlink_metadata().is_ok() {
        return Err("Já existe um arquivo com esse nome na outra pasta.".into());
    }
    fs::rename(&origem, &destino).map_err(|_| String::from("Não foi possível mover o arquivo."))
}

#[cfg(test)]
pub mod testes {
    use super::*;
    use std::io::{Cursor, Write};
    use zip::ZipWriter;
    use zip::write::SimpleFileOptions;

    pub fn jar(fabric: &str) -> Vec<u8> {
        let mut z = ZipWriter::new(Cursor::new(Vec::new()));
        z.start_file("fabric.mod.json", SimpleFileOptions::default())
            .unwrap();
        z.write_all(fabric.as_bytes()).unwrap();
        z.start_file("META-INF/MANIFEST.MF", SimpleFileOptions::default())
            .unwrap();
        z.finish().unwrap().into_inner()
    }

    struct Pasta(PathBuf);
    impl Pasta {
        fn nova(nome: &str) -> Self {
            let p = std::env::temp_dir().join(format!("painel-mods-{nome}-{}", std::process::id()));
            let _ = fs::remove_dir_all(&p);
            fs::create_dir_all(&p).unwrap();
            Self(p)
        }
        fn arquivo(&self, relativo: &str, conteudo: &[u8]) {
            let c = self.0.join(relativo);
            fs::create_dir_all(c.parent().unwrap()).unwrap();
            fs::write(c, conteudo).unwrap();
        }
    }
    impl Drop for Pasta {
        fn drop(&mut self) {
            let _ = fs::remove_dir_all(&self.0);
        }
    }

    #[test]
    fn le_jar_de_teste() {
        let info = ler_fabric(Cursor::new(jar(
            r#"{"schemaVersion":1,"id":"chunky","name":"Chunky","version":"1.4.16","environment":"server"}"#,
        )))
        .unwrap();
        assert_eq!(
            info,
            InfoFabric {
                id: "chunky".into(),
                nome: "Chunky".into(),
                versao: "1.4.16".into(),
                ambiente: "server".into()
            }
        );
        let sem_nome = ler_fabric(Cursor::new(jar(r#"{"id":"x","version":"1"}"#))).unwrap();
        assert_eq!(
            (sem_nome.nome.as_str(), sem_nome.ambiente.as_str()),
            ("x", "*")
        );
        assert_eq!(ler_fabric(Cursor::new(b"nao e zip".to_vec())), None);
        assert_eq!(ler_fabric(Cursor::new(jar("{quebrado"))), None);
    }

    #[test]
    fn lista_com_origem_e_cliente_tambem() {
        let t = Pasta::nova("lista");
        t.arquivo(
            "mods/cobblemon.jar",
            &jar(r#"{"id":"cobblemon","name":"Cobblemon","version":"1.6.1"}"#),
        );
        t.arquivo(
            "mods/chunky.jar",
            &jar(r#"{"id":"chunky","name":"Chunky","version":"1.4.16","environment":"server"}"#),
        );
        t.arquivo(
            "mods/loaders.jar",
            &jar(r#"{"id":"loaders","name":"Chunk Loaders","version":"1.2.9"}"#),
        );
        t.arquivo(
            "mods_removidos/velho.jar",
            &jar(r#"{"id":"velho","version":"0.1"}"#),
        );
        t.arquivo("mods/leia.txt", b"x");
        t.arquivo("world/datapacks/Servidor-Regras.zip", b"zip");
        t.arquivo("world/datapacks_removidos/antigo.zip", b"zip");
        let base: BTreeSet<String> = ["cobblemon.jar", "Servidor-Regras.zip"]
            .map(String::from)
            .into();
        let lista = listar(&t.0, "world", &base).unwrap();
        let achar = |a: &str| lista.iter().find(|p| p.arquivo == a).unwrap();
        assert_eq!(lista.len(), 6);
        assert_eq!(achar("cobblemon.jar").origem, Origem::Cobbleverse);
        assert!(!achar("cobblemon.jar").cliente_tambem);
        assert!(!achar("chunky.jar").cliente_tambem);
        assert!(achar("loaders.jar").cliente_tambem);
        assert_eq!(achar("loaders.jar").versao.as_deref(), Some("1.2.9"));
        assert!(!achar("velho.jar").ligado);
        assert_eq!(achar("antigo.zip").tipo, TipoPacote::Datapack);
        assert_eq!(achar("antigo.zip").nome, "antigo");
        assert_eq!(nomes_atuais(&t.0, "world").unwrap().len(), 6);
    }

    #[test]
    fn mods_conhecidos_do_servidor_mesmo_na_lista_base() {
        let t = Pasta::nova("conhecidos");
        let base: BTreeSet<String> = ["cobblemon.jar", "chunkloaders.jar", "spark.jar"]
            .map(String::from)
            .into();
        for id in ["cobblemon", "chunkloaders", "spark"] {
            t.arquivo(
                &format!("mods/{id}.jar"),
                &jar(&format!(
                    r#"{{"id":"{id}","version":"1","environment":"*"}}"#
                )),
            );
        }
        let lista = listar(&t.0, "world", &base).unwrap();
        let achar = |a: &str| {
            let p = lista.iter().find(|p| p.arquivo == a).unwrap();
            (p.origem, p.cliente_tambem)
        };
        assert_eq!(achar("cobblemon.jar"), (Origem::Cobbleverse, false));
        assert_eq!(achar("chunkloaders.jar"), (Origem::Servidor, true));
        assert_eq!(achar("spark.jar"), (Origem::Servidor, false));
    }

    #[test]
    fn datapacks_da_raiz_quando_o_servidor_usa_o_global_packs() {
        let t = Pasta::nova("raiz");
        assert_eq!(pasta_datapacks(&t.0, "world"), "world/datapacks");
        t.arquivo("datapacks", b"arquivo, nao pasta");
        assert_eq!(pasta_datapacks(&t.0, "world"), "world/datapacks");
        fs::remove_file(t.0.join("datapacks")).unwrap();
        fs::create_dir_all(t.0.join("world/datapacks")).unwrap();
        t.arquivo("datapacks/Servidor-Regras.zip", b"zip");
        t.arquivo("datapacks_removidos/antigo.zip", b"zip");
        let lista = listar(&t.0, "world", &BTreeSet::new()).unwrap();
        assert_eq!(
            lista
                .iter()
                .map(|p| (p.arquivo.as_str(), p.ligado))
                .collect::<Vec<_>>(),
            [("Servidor-Regras.zip", true), ("antigo.zip", false)]
        );
        mover(
            &t.0,
            "world",
            TipoPacote::Datapack,
            "Servidor-Regras.zip",
            false,
        )
        .unwrap();
        assert!(t.0.join("datapacks_removidos/Servidor-Regras.zip").exists());
        mover(&t.0, "world", TipoPacote::Datapack, "antigo.zip", true).unwrap();
        assert!(t.0.join("datapacks/antigo.zip").exists());
    }

    #[test]
    fn mover_e_desfazer() {
        let t = Pasta::nova("mover");
        t.arquivo("mods/chunky.jar", b"jar");
        mover(&t.0, "world", TipoPacote::Mod, "chunky.jar", false).unwrap();
        assert!(t.0.join("mods_removidos/chunky.jar").exists());
        assert!(!t.0.join("mods/chunky.jar").exists());
        mover(&t.0, "world", TipoPacote::Mod, "chunky.jar", true).unwrap();
        assert!(t.0.join("mods/chunky.jar").exists());
        t.arquivo("world/datapacks/a.zip", b"zip");
        mover(&t.0, "world", TipoPacote::Datapack, "a.zip", false).unwrap();
        assert!(t.0.join("world/datapacks_removidos/a.zip").exists());
        assert!(mover(&t.0, "world", TipoPacote::Datapack, "a.zip", false).is_err());
        t.arquivo("world/datapacks/a.zip", b"outro");
        assert!(
            mover(&t.0, "world", TipoPacote::Datapack, "a.zip", false)
                .unwrap_err()
                .contains("Já existe")
        );
    }

    #[test]
    fn seguranca_so_arquivos_dessas_pastas() {
        let t = Pasta::nova("seg");
        t.arquivo("mods/ok.jar", b"jar");
        t.arquivo("server.jar", b"jar");
        for arquivo in [
            "../server.jar",
            "..\\server.jar",
            "/etc/passwd.jar",
            "C:x.jar",
            ".jar",
            "ok",
            "ok.zip",
            "a/b.jar",
            "",
        ] {
            assert!(
                mover(&t.0, "world", TipoPacote::Mod, arquivo, false).is_err(),
                "{arquivo}"
            );
            assert!(!arquivo_valido(TipoPacote::Mod, arquivo) || arquivo == "ok.jar");
        }
        assert!(mover(&t.0, "../fora", TipoPacote::Datapack, "a.zip", false).is_err());
        assert!(t.0.join("server.jar").exists());
        for arquivo in crate::servidor::maliciosas::maliciosas("caminhos") {
            assert!(
                mover(&t.0, "world", TipoPacote::Mod, &arquivo, false).is_err(),
                "{arquivo}"
            );
        }
    }

    #[cfg(unix)]
    #[test]
    fn seguranca_link_nao_e_listado_nem_movido() {
        let t = Pasta::nova("link");
        let fora = Pasta::nova("link-fora");
        fora.arquivo("segredo.jar", &jar(r#"{"id":"s","version":"1"}"#));
        fs::create_dir_all(t.0.join("mods")).unwrap();
        std::os::unix::fs::symlink(fora.0.join("segredo.jar"), t.0.join("mods/atalho.jar"))
            .unwrap();
        assert!(listar(&t.0, "world", &BTreeSet::new()).unwrap().is_empty());
        assert!(mover(&t.0, "world", TipoPacote::Mod, "atalho.jar", false).is_err());
        assert!(fora.0.join("segredo.jar").exists());
    }

    #[test]
    fn seguranca_zip_lido_com_limite() {
        let grande = format!(
            r#"{{"id":"x","version":"1","name":"{}"}}"#,
            "a".repeat(2 * 1024 * 1024)
        );
        assert_eq!(ler_fabric(Cursor::new(jar(&grande))), None);
        let nome_sujo = ler_fabric(Cursor::new(jar(
            "{\"id\":\"x\",\"version\":\"1\",\"name\":\"<b>Mod</b>\\n\\u001b[31m\"}",
        )))
        .unwrap();
        assert!(!nome_sujo.nome.chars().any(char::is_control));
    }
}
