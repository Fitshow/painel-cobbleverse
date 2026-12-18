//! Resumo da tela Início: versões lidas dos arquivos do servidor, espaço dos backups e último
//! backup. Todo acesso a arquivo passa pela guarda de caminhos; nada de valor fixo no código.

use std::fs;
use std::path::Path;

use serde::Serialize;

use crate::seguranca::caminho::resolver_dentro;
use crate::servidor::backups;

/// Limite de entradas visitadas ao somar uma pasta (evita travar numa pasta gigante).
pub const ENTRADAS_MAXIMAS: usize = 200_000;
/// Tamanho máximo dos arquivos de texto lidos para achar versões.
const LEITURA_MAXIMA: u64 = 256 * 1024;

/// Versões mostradas no cabeçalho do Início.
#[derive(Debug, Clone, Default, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Versoes {
    pub cobbleverse: Option<String>,
    pub minecraft: Option<String>,
    pub fabric: Option<String>,
}

/// Último backup da pasta do Textile Backup.
#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct UltimoBackup {
    pub nome: String,
    /// Data-hora do nome do arquivo (hora do PC) ou, sem data no nome, da modificação (UTC).
    pub quando: String,
    pub bytes: u64,
    /// Automático, manual, antes do reset ou ao desligar, pelo comentário no nome.
    pub origem: backups::Origem,
}

/// Soma o tamanho dos arquivos de uma pasta dentro do servidor, sem seguir links.
/// Pasta que não existe soma 0.
pub fn tamanho_pasta(base: &Path, relativo: &str) -> Result<u64, String> {
    let pasta = resolver_dentro(base, relativo)?;
    let mut total = 0u64;
    let mut pendentes = vec![pasta];
    let mut visitadas = 0usize;
    while let Some(atual) = pendentes.pop() {
        let Ok(entradas) = fs::read_dir(&atual) else {
            continue;
        };
        for entrada in entradas.flatten() {
            visitadas += 1;
            if visitadas > ENTRADAS_MAXIMAS {
                return Ok(total);
            }
            let Ok(meta) = entrada.path().symlink_metadata() else {
                continue;
            };
            if meta.is_dir() {
                pendentes.push(entrada.path());
            } else if meta.is_file() {
                total = total.saturating_add(meta.len());
            }
        }
    }
    Ok(total)
}

/// O backup mais recente da pasta do Textile Backup (a mesma da tela de Backups).
pub fn ultimo_backup(base: &Path) -> Result<Option<UltimoBackup>, String> {
    Ok(backups::listar(base)?
        .into_iter()
        .next()
        .map(|b| UltimoBackup {
            nome: b.arquivo,
            quando: b.criado_em,
            bytes: b.tamanho_bytes,
            origem: b.origem,
        }))
}

/// Quanto a pasta de backups do Textile ocupa.
pub fn tamanho_backups(base: &Path) -> u64 {
    tamanho_pasta(base, &backups::pasta_backups(base)).unwrap_or(0)
}

/// Lê as versões dos arquivos do servidor. O que não for achado fica `None`.
pub fn versoes(base: &Path) -> Versoes {
    Versoes {
        cobbleverse: versao_cobbleverse(base),
        minecraft: maior_versao_em(base, "versions")
            .or_else(|| maior_versao_em(base, "libraries/net/minecraft/server")),
        fabric: maior_versao_em(base, "libraries/net/fabricmc/fabric-loader"),
    }
}

/// Nome de pasta que parece versão: dígitos e pontos, com sufixo opcional (`1.21.1`,
/// `0.16.10`, `1.21.1-rc1`).
fn parece_versao(nome: &str) -> bool {
    let principal = nome.split(['-', '+']).next().unwrap_or("");
    !principal.is_empty()
        && principal.contains('.')
        && principal
            .split('.')
            .all(|p| !p.is_empty() && p.bytes().all(|b| b.is_ascii_digit()))
        && nome.len() <= 40
        && nome
            .chars()
            .all(|c| c.is_ascii_alphanumeric() || ".-+_".contains(c))
}

/// Partes numéricas para comparar versões (`1.10.2` > `1.9.4`).
fn chave(versao: &str) -> Vec<u64> {
    versao
        .split(['-', '+'])
        .next()
        .unwrap_or("")
        .split('.')
        .map(|p| p.parse().unwrap_or(0))
        .collect()
}

/// A maior versão entre as subpastas de `relativo`.
fn maior_versao_em(base: &Path, relativo: &str) -> Option<String> {
    let pasta = resolver_dentro(base, relativo).ok()?;
    fs::read_dir(pasta)
        .ok()?
        .flatten()
        .filter(|e| e.file_type().is_ok_and(|t| t.is_dir()))
        .filter_map(|e| e.file_name().into_string().ok())
        .filter(|n| parece_versao(n))
        .max_by(|a, b| chave(a).cmp(&chave(b)).then_with(|| a.cmp(b)))
}

/// Lê um arquivo de texto pequeno dentro do servidor.
fn ler_pequeno(base: &Path, relativo: &str) -> Option<String> {
    let caminho = resolver_dentro(base, relativo).ok()?;
    let meta = caminho.symlink_metadata().ok()?;
    if !meta.is_file() || meta.len() > LEITURA_MAXIMA {
        return None;
    }
    fs::read_to_string(caminho).ok()
}

/// Versão do modpack: `modpackVersion` do Better Compatibility Checker ou `versionId` do
/// `modrinth.index.json`.
fn versao_cobbleverse(base: &Path) -> Option<String> {
    let do_bcc = ler_pequeno(base, "config/bcc-common.toml").and_then(|texto| {
        texto.lines().find_map(|linha| {
            let (chave, valor) = linha.split_once('=')?;
            (chave.trim() == "modpackVersion").then(|| valor.trim().trim_matches('"').to_string())
        })
    });
    let do_modrinth = || {
        ler_pequeno(base, "modrinth.index.json")
            .and_then(|texto| serde_json::from_str::<serde_json::Value>(&texto).ok())
            .and_then(|json| json.get("versionId")?.as_str().map(str::to_string))
    };
    do_bcc
        .or_else(do_modrinth)
        .map(|v| v.trim().chars().take(40).collect::<String>())
        .filter(|v| !v.is_empty() && v.chars().all(|c| !c.is_control()))
}

#[cfg(test)]
mod testes {
    use super::*;
    use crate::servidor::maliciosas::maliciosas;
    use std::path::PathBuf;

    struct Temp(PathBuf);

    impl Temp {
        fn nova(nome: &str) -> Self {
            let pasta =
                std::env::temp_dir().join(format!("painel-resumo-{nome}-{}", std::process::id()));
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
    fn soma_o_tamanho_da_pasta() {
        let t = Temp::nova("tamanho");
        t.arquivo("backups/a.zip", &[0; 1000]);
        t.arquivo(
            "backups/painel/2026-12-10_01-23-45-678/server.properties",
            &[0; 24],
        );
        t.arquivo("world/level.dat", &[0; 5]);
        assert_eq!(tamanho_pasta(&t.0, "backups"), Ok(1024));
        assert_eq!(tamanho_pasta(&t.0, "nao-existe"), Ok(0));
    }

    #[cfg(unix)]
    #[test]
    fn tamanho_nao_segue_link_para_fora() {
        let t = Temp::nova("link");
        let fora = Temp::nova("link-fora");
        fora.arquivo("grande.bin", &[0; 4096]);
        t.arquivo("backups/a.zip", &[0; 10]);
        std::os::unix::fs::symlink(&fora.0, t.0.join("backups/atalho")).unwrap();
        assert_eq!(tamanho_pasta(&t.0, "backups"), Ok(10));
        assert!(tamanho_pasta(&t.0, "backups/atalho").is_err());
    }

    #[test]
    fn usa_a_guarda_de_caminhos() {
        let t = Temp::nova("guarda");
        for caminho in maliciosas("caminhos") {
            assert!(
                tamanho_pasta(&t.0, &caminho).is_err(),
                "aceitou {caminho:?}"
            );
        }
    }

    #[test]
    fn ultimo_backup_e_o_mais_recente_da_pasta_do_textile() {
        let t = Temp::nova("ultimo");
        assert_eq!(ultimo_backup(&t.0), Ok(None));
        t.arquivo("backup/2026-12-09_06.00.00.zip", &[0; 3]);
        t.arquivo(
            "backup/world/2026-12-10_18.00.00#antes do evento.zip",
            &[0; 7],
        );
        t.arquivo(
            "backups/painel/2026-12-11_00-00-00-000/server.properties",
            &[0; 1],
        );
        t.arquivo("backups/2026-12-12_00.00.00.zip", &[0; 1]);
        assert_eq!(
            ultimo_backup(&t.0),
            Ok(Some(UltimoBackup {
                nome: "world/2026-12-10_18.00.00#antes do evento.zip".into(),
                quando: "2026-12-10T18:00:00".into(),
                bytes: 7,
                origem: backups::Origem::Manual,
            }))
        );
        assert_eq!(tamanho_backups(&t.0), 10);
    }

    #[test]
    fn segue_a_pasta_configurada_no_textile() {
        let t = Temp::nova("ultimo-config");
        t.arquivo(
            backups::ARQUIVO_CONFIG,
            b"{\n  \"backupDirectoryPath\": \"copias\"\n}\n",
        );
        t.arquivo("copias/2026-12-10_18.00.00.zip", &[0; 5]);
        t.arquivo("backup/2026-12-11_18.00.00.zip", &[0; 9]);
        assert_eq!(ultimo_backup(&t.0).unwrap().unwrap().bytes, 5);
        assert_eq!(tamanho_backups(&t.0), 5);
    }

    #[test]
    fn le_as_versoes_dos_arquivos() {
        let t = Temp::nova("versoes");
        assert_eq!(versoes(&t.0), Versoes::default());
        for pasta in ["versions/1.21.1", "versions/1.9.4", "versions/snapshot-x"] {
            fs::create_dir_all(t.0.join(pasta)).unwrap();
        }
        for pasta in [
            "libraries/net/fabricmc/fabric-loader/0.16.9",
            "libraries/net/fabricmc/fabric-loader/0.16.10",
        ] {
            fs::create_dir_all(t.0.join(pasta)).unwrap();
        }
        t.arquivo(
            "config/bcc-common.toml",
            b"[general]\n\tmodpackName = \"COBBLEVERSE\"\n\tmodpackVersion = \"1.6.2\"\n",
        );
        assert_eq!(
            versoes(&t.0),
            Versoes {
                cobbleverse: Some("1.6.2".into()),
                minecraft: Some("1.21.1".into()),
                fabric: Some("0.16.10".into()),
            }
        );
    }

    #[test]
    fn versoes_alternativas() {
        let t = Temp::nova("alternativas");
        fs::create_dir_all(t.0.join("libraries/net/minecraft/server/1.21.1")).unwrap();
        t.arquivo(
            "modrinth.index.json",
            br#"{"name":"COBBLEVERSE","versionId":"1.6.1"}"#,
        );
        let v = versoes(&t.0);
        assert_eq!(v.minecraft.as_deref(), Some("1.21.1"));
        assert_eq!(v.cobbleverse.as_deref(), Some("1.6.1"));
    }

    #[test]
    fn versoes_estranhas_ou_gigantes_sao_ignoradas() {
        let t = Temp::nova("estranhas");
        // O Windows não aceita `<` e `>` em nomes de pasta.
        let estranha = if cfg!(windows) {
            "&script;"
        } else {
            "<script>"
        };
        fs::create_dir_all(t.0.join("versions").join(estranha)).unwrap();
        fs::create_dir_all(t.0.join("versions/1..2")).unwrap();
        t.arquivo("modrinth.index.json", &vec![b' '; 300 * 1024]);
        t.arquivo("config/bcc-common.toml", b"modpackVersion = \"\"\n");
        assert_eq!(versoes(&t.0), Versoes::default());
        t.arquivo("config/bcc-common.toml", b"modpackVersion = \"1.0\x07\"\n");
        assert_eq!(versoes(&t.0).cobbleverse, None);
    }

    #[test]
    fn compara_versoes_pelos_numeros() {
        assert!(chave("1.10.2") > chave("1.9.4"));
        assert!(parece_versao("1.21.1-rc1"));
        assert!(!parece_versao("1"));
        assert!(!parece_versao("a.b"));
    }

    #[test]
    fn serializa_para_o_front() {
        let json = serde_json::to_value(Versoes {
            cobbleverse: Some("1.6.2".into()),
            ..Versoes::default()
        })
        .unwrap();
        assert_eq!(json["cobbleverse"], "1.6.2");
        assert!(json["fabric"].is_null());
    }
}
