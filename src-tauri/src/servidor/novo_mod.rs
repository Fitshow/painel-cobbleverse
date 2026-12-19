//! Adicionar mod arrastando o `.jar`: confere que é um mod Fabric para o Minecraft 1.21.1, saneia
//! o nome, avisa conflito de id ou de nome e copia para `mods` (com cópia do que for substituído).
//! Nada do `.jar` é executado: só o `fabric.mod.json` é lido. O painel mostra o tamanho e o SHA-256
//! do arquivo antes de copiar (R9 de `docs/seguranca.md`).

use std::fmt::Write as _;
use std::fs;
use std::io::{Cursor, Read};
use std::path::Path;
use std::time::SystemTime;

use serde::{Deserialize, Serialize};
use sha2::{Digest, Sha256};
use zip::ZipArchive;

use crate::seguranca::caminho::resolver_dentro;
use crate::servidor::copia::{backup_antes_de_alterar, gravar_atomico};
use crate::servidor::mods::{TipoPacote, arquivos_em, ler_fabric};

/// Versão do Minecraft do servidor.
pub const VERSAO_MINECRAFT: [u32; 3] = [1, 21, 1];
/// Tamanho máximo de um `.jar` adicionado.
pub const JAR_MAXIMO_BYTES: u64 = 256 * 1024 * 1024;
const FABRIC_MOD_JSON_MAXIMO: u64 = 1024 * 1024;
const ENTRADAS_MAXIMAS: usize = 200_000;

/// O que o `.jar` diz de si.
#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ModNovo {
    pub id: String,
    pub nome: String,
    pub versao: String,
    /// Nome com que o arquivo será gravado em `mods`.
    pub arquivo: String,
    /// Tamanho do `.jar` em bytes.
    pub tamanho: u64,
    /// SHA-256 do `.jar` em hexadecimal minúsculo, para comparar com a página do mod.
    pub sha256: String,
}

/// SHA-256 dos bytes, em hexadecimal minúsculo.
pub fn sha256_hex(bytes: &[u8]) -> String {
    Sha256::digest(bytes)
        .iter()
        .fold(String::with_capacity(64), |mut texto, byte| {
            let _ = write!(texto, "{byte:02x}");
            texto
        })
}

/// Um SHA-256 em hexadecimal minúsculo, como [`sha256_hex`] devolve.
pub fn sha256_valido(texto: &str) -> bool {
    texto.len() == 64
        && texto
            .bytes()
            .all(|b| matches!(b, b'0'..=b'9' | b'a'..=b'f'))
}

/// Conflito encontrado antes de copiar.
#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase", tag = "tipo")]
pub enum Conflito {
    /// Já existe um mod com o mesmo id (em `mods` ou `mods/removidos`).
    MesmoId {
        arquivo: String,
        versao: Option<String>,
    },
    /// Já existe um arquivo com o mesmo nome em `mods`.
    MesmoNome { arquivo: String },
}

#[derive(Deserialize)]
struct FabricModJson {
    id: String,
    name: Option<String>,
    version: String,
    #[serde(default)]
    depends: serde_json::Map<String, serde_json::Value>,
}

fn versao(texto: &str) -> Option<Vec<Option<u32>>> {
    let texto = texto.split(['-', '+']).next()?;
    let partes: Vec<Option<u32>> = texto
        .split('.')
        .map(|p| {
            if p == "x" || p == "X" || p == "*" {
                Some(None)
            } else {
                p.parse().ok().map(Some)
            }
        })
        .collect::<Option<_>>()?;
    (!partes.is_empty() && partes.len() <= 3).then_some(partes)
}

fn comparar(alvo: [u32; 3], v: &[Option<u32>]) -> std::cmp::Ordering {
    for (i, parte) in v.iter().enumerate() {
        match parte {
            None => return std::cmp::Ordering::Equal,
            Some(n) => match alvo[i].cmp(n) {
                std::cmp::Ordering::Equal => continue,
                outro => return outro,
            },
        }
    }
    std::cmp::Ordering::Equal
}

/// Uma restrição (`1.21.1`, `>=1.21`, `<1.22`, `~1.21`, `^1.21`, `1.21.x`, `*`) aceita `alvo`?
fn restricao_aceita(restricao: &str, alvo: [u32; 3]) -> Option<bool> {
    use std::cmp::Ordering::{Equal, Greater, Less};
    let r = restricao.trim();
    if r == "*" || r.is_empty() {
        return Some(true);
    }
    let (op, resto) = [">=", "<=", ">", "<", "=", "~", "^"]
        .iter()
        .find_map(|op| r.strip_prefix(op).map(|resto| (*op, resto.trim())))
        .unwrap_or(("", r));
    let v = versao(resto)?;
    let ordem = comparar(alvo, &v);
    Some(match op {
        ">=" => ordem != Less,
        "<=" => ordem != Greater,
        ">" => ordem == Greater,
        "<" => ordem == Less,
        "~" => {
            // ~1.21.1 aceita 1.21.x a partir de 1.21.1; ~1.21 aceita 1.21.x.
            let mesma_menor = v.len() < 2
                || v[..2]
                    .iter()
                    .zip(&alvo[..2])
                    .all(|(p, a)| p.is_none_or(|p| p == *a));
            mesma_menor && ordem != Less
        }
        "^" => v.first().copied().flatten().is_none_or(|m| m == alvo[0]) && ordem != Less,
        _ => ordem == Equal,
    })
}

/// A dependência `minecraft` do `fabric.mod.json` aceita 1.21.1? Sem a dependência, aceita.
pub fn aceita_minecraft(valor: Option<&serde_json::Value>, alvo: [u32; 3]) -> bool {
    let aceita_texto = |t: &str| {
        t.split("||").any(|grupo| {
            grupo
                .split_whitespace()
                .map(|r| restricao_aceita(r, alvo))
                .all(|r| r == Some(true))
        })
    };
    match valor {
        None => true,
        Some(serde_json::Value::String(t)) => aceita_texto(t),
        Some(serde_json::Value::Array(lista)) => {
            lista.iter().any(|v| v.as_str().is_some_and(aceita_texto))
        }
        Some(_) => false,
    }
}

fn limpo(texto: &str, maximo: usize) -> String {
    texto
        .chars()
        .filter(|c| !c.is_control())
        .take(maximo)
        .collect::<String>()
        .trim()
        .to_string()
}

/// Nome de arquivo seguro: só letras, números, `.`, `_`, `-` e `+`, terminando em `.jar`.
pub fn sanear_nome(nome: &str) -> Option<String> {
    let base = nome.rsplit(['/', '\\']).next()?;
    let limpo: String = base
        .chars()
        .map(|c| {
            if c.is_ascii_alphanumeric() || matches!(c, '.' | '_' | '-' | '+') {
                c
            } else {
                '_'
            }
        })
        .collect();
    let limpo = limpo.trim_start_matches('.').to_string();
    let sem_extensao = limpo.strip_suffix(".jar").filter(|s| !s.is_empty())?;
    (sem_extensao.len() <= 120).then(|| format!("{sem_extensao}.jar"))
}

/// Confere o `.jar` (em memória) e diz o que ele é. Recusa o que não for mod Fabric para 1.21.1.
pub fn conferir(nome_original: &str, bytes: &[u8]) -> Result<ModNovo, String> {
    if bytes.len() as u64 > JAR_MAXIMO_BYTES {
        return Err("O arquivo é grande demais para um mod.".into());
    }
    let arquivo =
        sanear_nome(nome_original).ok_or_else(|| String::from("Arraste um arquivo .jar."))?;
    let mut zip = ZipArchive::new(Cursor::new(bytes))
        .map_err(|_| String::from("Esse arquivo não é um .jar válido."))?;
    if zip.len() > ENTRADAS_MAXIMAS {
        return Err("O .jar tem arquivos demais.".into());
    }
    let entrada = zip
        .by_name("fabric.mod.json")
        .map_err(|_| String::from("Esse .jar não é um mod Fabric (falta o fabric.mod.json)."))?;
    if entrada.size() > FABRIC_MOD_JSON_MAXIMO {
        return Err("O fabric.mod.json é grande demais.".into());
    }
    let mut texto = String::new();
    entrada
        .take(FABRIC_MOD_JSON_MAXIMO)
        .read_to_string(&mut texto)
        .map_err(|_| String::from("O fabric.mod.json não pôde ser lido."))?;
    let json: FabricModJson =
        serde_json::from_str(&texto).map_err(|_| String::from("O fabric.mod.json é inválido."))?;
    if !aceita_minecraft(json.depends.get("minecraft"), VERSAO_MINECRAFT) {
        return Err("Esse mod não é para o Minecraft 1.21.1.".into());
    }
    let id = limpo(&json.id, 64);
    if id.is_empty()
        || !id
            .chars()
            .all(|c| c.is_ascii_alphanumeric() || matches!(c, '_' | '-'))
    {
        return Err("O id do mod é inválido.".into());
    }
    Ok(ModNovo {
        nome: limpo(json.name.as_deref().unwrap_or(&id), 100),
        versao: limpo(&json.version, 64),
        id,
        arquivo,
        tamanho: bytes.len() as u64,
        sha256: sha256_hex(bytes),
    })
}

/// Conflitos com o que já está instalado. `instalados`: (arquivo, id, versão) de `mods` e
/// `mods/removidos`; `nomes_em_mods`: arquivos de `mods`.
pub fn conflitos(
    novo: &ModNovo,
    instalados: &[(String, String, Option<String>)],
    nomes_em_mods: &[String],
) -> Vec<Conflito> {
    let mut lista: Vec<Conflito> = instalados
        .iter()
        .filter(|(_, id, _)| *id == novo.id)
        .map(|(arquivo, _, versao)| Conflito::MesmoId {
            arquivo: arquivo.clone(),
            versao: versao.clone(),
        })
        .collect();
    if nomes_em_mods.contains(&novo.arquivo)
        && !lista
            .iter()
            .any(|c| matches!(c, Conflito::MesmoId { arquivo, .. } if *arquivo == novo.arquivo))
    {
        lista.push(Conflito::MesmoNome {
            arquivo: novo.arquivo.clone(),
        });
    }
    lista
}

/// Grava o `.jar` em `mods`. Com conflito, só grava se `substituir`: guarda uma cópia de cada
/// arquivo substituído (em `backups/painel/<data>/mods/…`) e tira os de mesmo id de `mods`.
pub fn gravar(
    base: &Path,
    novo: &ModNovo,
    bytes: &[u8],
    conflitos: &[Conflito],
    substituir: bool,
    agora: SystemTime,
) -> Result<(), String> {
    if !conflitos.is_empty() && !substituir {
        return Err("Já existe um mod com esse id ou nome. Confirme para substituir.".into());
    }
    for conflito in conflitos {
        let arquivo = match conflito {
            Conflito::MesmoId { arquivo, .. } | Conflito::MesmoNome { arquivo } => arquivo,
        };
        for pasta in ["mods", "mods/removidos"] {
            let relativo = format!("{pasta}/{arquivo}");
            let caminho = resolver_dentro(base, &relativo)?;
            if caminho.symlink_metadata().is_ok_and(|m| m.is_file()) {
                backup_antes_de_alterar(base, &relativo, agora)?;
                if *arquivo != novo.arquivo || pasta == "mods/removidos" {
                    fs::remove_file(&caminho)
                        .map_err(|_| String::from("Não foi possível tirar o mod antigo."))?;
                }
            }
        }
    }
    let pasta = resolver_dentro(base, "mods")?;
    fs::create_dir_all(pasta).map_err(|_| String::from("Não foi possível criar a pasta mods."))?;
    gravar_atomico(base, &format!("mods/{}", novo.arquivo), bytes)
}

/// Instalado: (arquivo, id, versão) dos mods em `mods` e `mods/removidos`, e os nomes em `mods`.
pub type Instalados = (Vec<(String, String, Option<String>)>, Vec<String>);

/// Lê os mods já instalados (só o `fabric.mod.json` de cada um, com os mesmos limites).
pub fn instalados(base: &Path) -> Result<Instalados, String> {
    let mut com_id = Vec::new();
    let mut nomes = Vec::new();
    for pasta in ["mods", "mods/removidos"] {
        for (arquivo, caminho) in arquivos_em(base, pasta, TipoPacote::Mod)? {
            if pasta == "mods" {
                nomes.push(arquivo.clone());
            }
            let info = fs::metadata(&caminho)
                .ok()
                .filter(|m| m.len() <= JAR_MAXIMO_BYTES)
                .and_then(|_| fs::File::open(&caminho).ok())
                .and_then(|f| ler_fabric(std::io::BufReader::new(f)));
            if let Some(info) = info {
                com_id.push((arquivo, info.id, Some(info.versao)));
            }
        }
    }
    Ok((com_id, nomes))
}

/// Lê o arquivo arrastado: caminho absoluto, arquivo comum (não link), extensão `.jar` e no
/// máximo [`JAR_MAXIMO_BYTES`]. Devolve o nome do arquivo e os bytes.
pub fn ler_jar(caminho: &Path) -> Result<(String, Vec<u8>), String> {
    let invalido = || String::from("Arraste um arquivo .jar.");
    if !caminho.is_absolute() {
        return Err(invalido());
    }
    let nome = caminho
        .file_name()
        .and_then(|n| n.to_str())
        .filter(|n| n.to_ascii_lowercase().ends_with(".jar"))
        .ok_or_else(invalido)?
        .to_string();
    let meta = caminho.symlink_metadata().map_err(|_| invalido())?;
    if !meta.is_file() {
        return Err(invalido());
    }
    if meta.len() > JAR_MAXIMO_BYTES {
        return Err("O arquivo é grande demais para um mod.".into());
    }
    let mut bytes = Vec::new();
    fs::File::open(caminho)
        .and_then(|f| f.take(JAR_MAXIMO_BYTES + 1).read_to_end(&mut bytes))
        .map_err(|_| String::from("Não foi possível ler o arquivo."))?;
    if bytes.len() as u64 > JAR_MAXIMO_BYTES {
        return Err("O arquivo é grande demais para um mod.".into());
    }
    let nome = if nome.ends_with(".jar") {
        nome
    } else {
        format!("{}.jar", &nome[..nome.len() - 4])
    };
    Ok((nome, bytes))
}

#[cfg(test)]
mod testes {
    use super::*;
    use crate::servidor::maliciosas::maliciosas;
    use crate::servidor::mods::testes::jar;
    use std::path::PathBuf;
    use std::time::{Duration, UNIX_EPOCH};

    const AGORA_S: u64 = 1_765_000_000;

    fn agora() -> SystemTime {
        UNIX_EPOCH + Duration::from_secs(AGORA_S)
    }

    fn fabric(id: &str, versao: &str, minecraft: &str) -> Vec<u8> {
        jar(&format!(
            r#"{{"schemaVersion":1,"id":"{id}","version":"{versao}","name":"Mod {id}","depends":{{"fabricloader":">=0.15","minecraft":{minecraft}}}}}"#
        ))
    }

    struct Pasta(PathBuf);
    impl Pasta {
        fn nova(nome: &str) -> Self {
            let p =
                std::env::temp_dir().join(format!("painel-novo-mod-{nome}-{}", std::process::id()));
            let _ = fs::remove_dir_all(&p);
            fs::create_dir_all(p.join("mods")).unwrap();
            Self(p)
        }
        fn gravar(&self, rel: &str, bytes: &[u8]) {
            let c = self.0.join(rel);
            fs::create_dir_all(c.parent().unwrap()).unwrap();
            fs::write(c, bytes).unwrap();
        }
        fn copias(&self) -> Vec<String> {
            let mut lista = Vec::new();
            let raiz = self.0.join("backups/painel");
            // Arquivos abaixo de cada `<data>/`, com o caminho relativo a ela.
            fn juntar(pasta: &Path, prefixo: &str, lista: &mut Vec<String>) {
                for item in fs::read_dir(pasta).unwrap().flatten() {
                    let nome = format!("{prefixo}{}", item.file_name().to_string_lossy());
                    if item.path().is_dir() {
                        juntar(&item.path(), &format!("{nome}/"), lista);
                    } else {
                        lista.push(nome);
                    }
                }
            }
            for data in fs::read_dir(&raiz).into_iter().flatten().flatten() {
                juntar(&data.path(), "", &mut lista);
            }
            lista.sort();
            lista
        }
    }
    impl Drop for Pasta {
        fn drop(&mut self) {
            let _ = fs::remove_dir_all(&self.0);
        }
    }

    #[test]
    fn sha256_em_hexadecimal() {
        assert_eq!(
            sha256_hex(b""),
            "e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855"
        );
        assert_eq!(
            sha256_hex(b"abc"),
            "ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad"
        );
        assert!(sha256_valido(&sha256_hex(b"abc")));
    }

    #[test]
    fn seguranca_sha256_fora_do_formato_recusado() {
        let bom = sha256_hex(b"abc");
        for ruim in [
            String::new(),
            bom[..63].to_string(),
            format!("{bom}0"),
            bom.to_uppercase(),
            format!("{}g", &bom[..63]),
            format!("{}\n", &bom[..63]),
            format!("../{}", &bom[..61]),
        ] {
            assert!(!sha256_valido(&ruim), "{ruim:?}");
        }
    }

    #[test]
    fn jar_valido_e_lido() {
        let bytes = fabric("meu_mod", "1.0.0", "\"~1.21.1\"");
        let novo = conferir("Meu Mod 1.0.jar", &bytes).unwrap();
        assert_eq!(
            novo,
            ModNovo {
                id: "meu_mod".into(),
                nome: "Mod meu_mod".into(),
                versao: "1.0.0".into(),
                arquivo: "Meu_Mod_1.0.jar".into(),
                tamanho: bytes.len() as u64,
                sha256: sha256_hex(&bytes),
            }
        );
        let sem_minecraft = jar(r#"{"id":"x","version":"1"}"#);
        assert_eq!(conferir("x.jar", &sem_minecraft).unwrap().nome, "x");
    }

    #[test]
    fn jar_de_outra_versao_recusado() {
        for restricao in [
            "\"1.20.1\"",
            "\">=1.21.2\"",
            "\"~1.20\"",
            "\"1.21.4\"",
            "[\"1.20.4\", \"1.21.3\"]",
            "\"<1.21\"",
            "\"^2.0\"",
            "42",
        ] {
            let erro = conferir("a.jar", &fabric("a", "1", restricao)).unwrap_err();
            assert!(erro.contains("1.21.1"), "{restricao}: {erro}");
        }
        for restricao in [
            "\"1.21.1\"",
            "\">=1.21\"",
            "\">=1.21 <1.21.2\"",
            "\"1.21.x\"",
            "\"~1.21\"",
            "\"^1.20\"",
            "\"*\"",
            "\"1.20.1 || 1.21.1\"",
            "[\"1.20.1\", \"1.21.1\"]",
            "\">=1.21-\"",
            "\"1.21.1-rc.1\"",
        ] {
            assert!(
                conferir("a.jar", &fabric("a", "1", restricao)).is_ok(),
                "{restricao}"
            );
        }
    }

    #[test]
    fn jar_sem_fabric_mod_json_ou_que_nao_e_zip_recusado() {
        let mut z = zip::ZipWriter::new(Cursor::new(Vec::new()));
        z.start_file(
            "META-INF/mods.toml",
            zip::write::SimpleFileOptions::default(),
        )
        .unwrap();
        let forge = z.finish().unwrap().into_inner();
        assert!(
            conferir("forge.jar", &forge)
                .unwrap_err()
                .contains("fabric.mod.json")
        );
        assert!(
            conferir("a.jar", b"nao sou zip")
                .unwrap_err()
                .contains("válido")
        );
        assert!(
            conferir("a.jar", &jar("{"))
                .unwrap_err()
                .contains("inválido")
        );
        assert!(conferir("a.jar", &jar(r#"{"id":"a b","version":"1"}"#)).is_err());
        assert!(conferir("a.zip", &fabric("a", "1", "\"*\"")).is_err());
    }

    #[test]
    fn nome_do_arquivo_saneado() {
        assert_eq!(sanear_nome("../../mods/x.jar").as_deref(), Some("x.jar"));
        assert_eq!(
            sanear_nome("C:\\Users\\a\\b c.jar").as_deref(),
            Some("b_c.jar")
        );
        assert_eq!(sanear_nome("...jar").as_deref(), None);
        assert_eq!(sanear_nome(".oculto.jar").as_deref(), Some("oculto.jar"));
        assert_eq!(sanear_nome("x.jar.exe"), None);
        assert_eq!(sanear_nome(&format!("{}.jar", "a".repeat(121))), None);
        for entrada in maliciosas("caminhos") {
            if let Some(nome) = sanear_nome(&entrada) {
                assert!(
                    nome.chars()
                        .all(|c| c.is_ascii_alphanumeric() || "._-+".contains(c))
                        && !nome.starts_with('.')
                        && nome.ends_with(".jar"),
                    "{entrada:?} -> {nome:?}"
                );
            }
        }
    }

    #[test]
    fn limite_de_tamanho() {
        let grande = vec![0u8; (JAR_MAXIMO_BYTES + 1) as usize];
        assert!(conferir("a.jar", &grande).unwrap_err().contains("grande"));
    }

    #[test]
    fn nada_do_jar_e_executado() {
        // Um .jar com classes e scripts: só o fabric.mod.json é lido, e o arquivo é copiado como está.
        let mut z = zip::ZipWriter::new(Cursor::new(Vec::new()));
        let opcoes = zip::write::SimpleFileOptions::default();
        z.start_file("fabric.mod.json", opcoes).unwrap();
        std::io::Write::write_all(
            &mut z,
            br#"{"id":"x","version":"1","entrypoints":{"main":["Evil"]}}"#,
        )
        .unwrap();
        z.start_file("Evil.class", opcoes).unwrap();
        z.start_file("../../fora.sh", opcoes).unwrap();
        let bytes = z.finish().unwrap().into_inner();
        let pasta = Pasta::nova("executa");
        let novo = conferir("x.jar", &bytes).unwrap();
        gravar(&pasta.0, &novo, &bytes, &[], false, agora()).unwrap();
        assert_eq!(fs::read(pasta.0.join("mods/x.jar")).unwrap(), bytes);
        assert!(!pasta.0.join("fora.sh").exists());
        let entradas: Vec<_> = fs::read_dir(&pasta.0).unwrap().flatten().collect();
        assert_eq!(entradas.len(), 1);
    }

    #[test]
    fn conflito_de_id_e_de_nome() {
        let pasta = Pasta::nova("conflito");
        pasta.gravar("mods/antigo.jar", &fabric("meu_mod", "0.9", "\"*\""));
        pasta.gravar("mods/novo.jar", &fabric("outro", "2", "\"*\""));
        pasta.gravar(
            "mods/removidos/velho.jar",
            &fabric("meu_mod", "0.5", "\"*\""),
        );
        pasta.gravar("mods/quebrado.jar", b"x");
        let (com_id, nomes) = instalados(&pasta.0).unwrap();
        assert_eq!(nomes.len(), 3);
        let novo = conferir("novo.jar", &fabric("meu_mod", "1.0", "\"*\"")).unwrap();
        let lista = conflitos(&novo, &com_id, &nomes);
        assert_eq!(
            lista,
            vec![
                Conflito::MesmoId {
                    arquivo: "antigo.jar".into(),
                    versao: Some("0.9".into())
                },
                Conflito::MesmoId {
                    arquivo: "velho.jar".into(),
                    versao: Some("0.5".into())
                },
                Conflito::MesmoNome {
                    arquivo: "novo.jar".into()
                },
            ]
        );
        let sem = conferir("unico.jar", &fabric("unico", "1", "\"*\"")).unwrap();
        assert!(conflitos(&sem, &com_id, &nomes).is_empty());
    }

    #[test]
    fn nao_sobrescreve_sem_confirmacao() {
        let pasta = Pasta::nova("confirmacao");
        let antigo = fabric("meu_mod", "0.9", "\"*\"");
        pasta.gravar("mods/meu_mod.jar", &antigo);
        let bytes = fabric("meu_mod", "1.0", "\"*\"");
        let novo = conferir("meu_mod.jar", &bytes).unwrap();
        let (com_id, nomes) = instalados(&pasta.0).unwrap();
        let lista = conflitos(&novo, &com_id, &nomes);
        assert_eq!(lista.len(), 1);
        assert!(gravar(&pasta.0, &novo, &bytes, &lista, false, agora()).is_err());
        assert_eq!(fs::read(pasta.0.join("mods/meu_mod.jar")).unwrap(), antigo);
        assert!(pasta.copias().is_empty());
    }

    #[test]
    fn substituir_guarda_copia_e_tira_os_de_mesmo_id() {
        let pasta = Pasta::nova("substituir");
        let antigo = fabric("meu_mod", "0.9", "\"*\"");
        pasta.gravar("mods/meu_mod-0.9.jar", &antigo);
        pasta.gravar(
            "mods/removidos/meu_mod-0.5.jar",
            &fabric("meu_mod", "0.5", "\"*\""),
        );
        pasta.gravar("mods/outro.jar", &fabric("outro", "1", "\"*\""));
        let bytes = fabric("meu_mod", "1.0", "\"*\"");
        let novo = conferir("meu_mod-1.0.jar", &bytes).unwrap();
        let (com_id, nomes) = instalados(&pasta.0).unwrap();
        let lista = conflitos(&novo, &com_id, &nomes);
        gravar(&pasta.0, &novo, &bytes, &lista, true, agora()).unwrap();
        assert_eq!(
            fs::read(pasta.0.join("mods/meu_mod-1.0.jar")).unwrap(),
            bytes
        );
        assert!(!pasta.0.join("mods/meu_mod-0.9.jar").exists());
        assert!(!pasta.0.join("mods/removidos/meu_mod-0.5.jar").exists());
        assert!(pasta.0.join("mods/outro.jar").exists());
        assert_eq!(
            pasta.copias(),
            vec!["mods/meu_mod-0.9.jar", "mods/removidos/meu_mod-0.5.jar"]
        );
    }

    #[test]
    fn substituir_mesmo_nome_grava_por_cima_com_copia() {
        let pasta = Pasta::nova("mesmo-nome");
        let antigo = fabric("outro", "1", "\"*\"");
        pasta.gravar("mods/x.jar", &antigo);
        let bytes = fabric("x", "2", "\"*\"");
        let novo = conferir("x.jar", &bytes).unwrap();
        let (com_id, nomes) = instalados(&pasta.0).unwrap();
        let lista = conflitos(&novo, &com_id, &nomes);
        assert_eq!(
            lista,
            vec![Conflito::MesmoNome {
                arquivo: "x.jar".into()
            }]
        );
        gravar(&pasta.0, &novo, &bytes, &lista, true, agora()).unwrap();
        assert_eq!(fs::read(pasta.0.join("mods/x.jar")).unwrap(), bytes);
        assert_eq!(pasta.copias(), vec!["mods/x.jar"]);
    }

    #[test]
    fn conflito_com_nome_malicioso_nao_sai_da_pasta() {
        let pasta = Pasta::nova("conflito-malicioso");
        let bytes = fabric("x", "1", "\"*\"");
        let novo = conferir("x.jar", &bytes).unwrap();
        for arquivo in maliciosas("caminhos") {
            let lista = [Conflito::MesmoNome { arquivo }];
            let _ = gravar(&pasta.0, &novo, &bytes, &lista, true, agora());
        }
        for entrada in fs::read_dir(&pasta.0).unwrap().flatten() {
            let nome = entrada.file_name().to_string_lossy().to_string();
            assert!(["mods", "backups"].contains(&nome.as_str()), "{nome}");
        }
    }

    #[test]
    fn leitura_do_arquivo_arrastado() {
        let pasta = Pasta::nova("ler");
        let bytes = fabric("x", "1", "\"*\"");
        pasta.gravar("Mod.JAR", &bytes);
        let (nome, lidos) = ler_jar(&pasta.0.join("Mod.JAR")).unwrap();
        assert_eq!((nome.as_str(), lidos), ("Mod.jar", bytes));
        pasta.gravar("x.zip", b"x");
        assert!(ler_jar(&pasta.0.join("x.zip")).is_err());
        assert!(ler_jar(Path::new("relativo/x.jar")).is_err());
        assert!(ler_jar(&pasta.0.join("nao-existe.jar")).is_err());
        fs::create_dir_all(pasta.0.join("pasta.jar")).unwrap();
        assert!(ler_jar(&pasta.0.join("pasta.jar")).is_err());
        #[cfg(unix)]
        {
            std::os::unix::fs::symlink(pasta.0.join("Mod.JAR"), pasta.0.join("link.jar")).unwrap();
            assert!(ler_jar(&pasta.0.join("link.jar")).is_err());
        }
        for entrada in maliciosas("caminhos") {
            let _ = ler_jar(Path::new(&entrada));
        }
    }
}
