//! Listas de jogadores do servidor (só leitura): `whitelist.json`, `ops.json` e
//! `banned-players.json`. Com o servidor ligado, mudanças vão por comando, para ele ficar em
//! sincronia com os arquivos; desligado, `listas_arquivo` grava direto.

use std::fs;
use std::path::Path;

use serde::{Deserialize, Serialize};

use crate::seguranca::caminho::resolver_dentro;
use crate::servidor::validacao::NomeJogador;

/// Maior arquivo de lista lido.
pub const TAMANHO_MAXIMO: u64 = 4 * 1024 * 1024;
/// Maior motivo de banimento mostrado.
const MOTIVO_MAXIMO: usize = 200;

#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
pub struct Jogador {
    pub nome: String,
    pub uuid: String,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
pub struct Banido {
    pub nome: String,
    pub motivo: Option<String>,
    /// Texto da data como o servidor gravou (ex.: `2026-12-10 21:00:00 -0300`).
    pub desde: Option<String>,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
pub struct Listas {
    pub whitelist: Vec<Jogador>,
    pub ops: Vec<Jogador>,
    pub banidos: Vec<Banido>,
}

#[derive(Deserialize)]
struct Bruto {
    name: Option<String>,
    uuid: Option<String>,
    reason: Option<String>,
    created: Option<String>,
}

/// Lê um arquivo de lista. Ausente ou vazio dá lista vazia; corrompido dá erro.
fn ler(base: &Path, arquivo: &str) -> Result<Vec<Bruto>, String> {
    let caminho = resolver_dentro(base, arquivo)?;
    let Ok(meta) = caminho.symlink_metadata() else {
        return Ok(Vec::new());
    };
    if !meta.is_file() || meta.len() > TAMANHO_MAXIMO {
        return Err(format!(
            "O {arquivo} está grande demais ou não é um arquivo."
        ));
    }
    let texto =
        fs::read_to_string(&caminho).map_err(|_| format!("Não foi possível ler o {arquivo}."))?;
    if texto.trim().is_empty() {
        return Ok(Vec::new());
    }
    serde_json::from_str(&texto).map_err(|_| format!("O {arquivo} está corrompido."))
}

/// Só entram nomes válidos pela regra do Minecraft; o resto do arquivo é ignorado.
fn nome_valido(bruto: &Bruto) -> Option<String> {
    let nome = bruto.name.as_deref()?;
    NomeJogador::novo(nome).ok().map(|n| n.as_str().to_string())
}

fn limpo(texto: Option<&String>) -> Option<String> {
    texto
        .map(|t| {
            t.chars()
                .filter(|c| !c.is_control() && *c != '§')
                .take(MOTIVO_MAXIMO)
                .collect::<String>()
        })
        .filter(|t| !t.trim().is_empty())
}

fn jogadores(brutos: Vec<Bruto>) -> Vec<Jogador> {
    brutos
        .iter()
        .filter_map(|b| {
            Some(Jogador {
                nome: nome_valido(b)?,
                uuid: b
                    .uuid
                    .clone()
                    .filter(|u| {
                        u.len() <= 36 && u.chars().all(|c| c.is_ascii_hexdigit() || c == '-')
                    })
                    .unwrap_or_default(),
            })
        })
        .collect()
}

/// Lê as três listas.
pub fn ler_listas(base: &Path) -> Result<Listas, String> {
    let banidos = ler(base, "banned-players.json")?
        .iter()
        .filter_map(|b| {
            Some(Banido {
                nome: nome_valido(b)?,
                motivo: limpo(b.reason.as_ref()),
                desde: limpo(b.created.as_ref()),
            })
        })
        .collect();
    Ok(Listas {
        whitelist: jogadores(ler(base, "whitelist.json")?),
        ops: jogadores(ler(base, "ops.json")?),
        banidos,
    })
}

#[cfg(test)]
mod testes {
    use super::*;
    use std::path::PathBuf;

    fn pasta(nome: &str) -> PathBuf {
        let p = std::env::temp_dir().join(format!("painel-listas-{nome}-{}", std::process::id()));
        let _ = fs::remove_dir_all(&p);
        fs::create_dir_all(&p).unwrap();
        p
    }

    #[test]
    fn le_os_tres_arquivos() {
        let p = pasta("ler");
        fs::write(
            p.join("whitelist.json"),
            r#"[{"uuid":"069a79f4-44e9-4726-a5be-fca90e38aaf5","name":"Fulano1"},{"uuid":"x","name":"Visi Eluxy"}]"#,
        )
        .unwrap();
        fs::write(
            p.join("ops.json"),
            r#"[{"uuid":"069a79f4-44e9-4726-a5be-fca90e38aaf5","name":"Fulano1","level":4,"bypassesPlayerLimit":false}]"#,
        )
        .unwrap();
        fs::write(
            p.join("banned-players.json"),
            "[{\"uuid\":\"a\",\"name\":\"Intruso\",\"created\":\"2026-12-10 21:00:00 -0300\",\"source\":\"Server\",\"expires\":\"forever\",\"reason\":\"griefing \\u001b[31m§k no spawn\"}]",
        )
        .unwrap();
        let listas = ler_listas(&p).unwrap();
        assert_eq!(
            listas.whitelist,
            [Jogador {
                nome: "Fulano1".into(),
                uuid: "069a79f4-44e9-4726-a5be-fca90e38aaf5".into()
            }]
        );
        assert_eq!(listas.ops.len(), 1);
        assert_eq!(listas.banidos[0].nome, "Intruso");
        assert_eq!(
            listas.banidos[0].motivo.as_deref(),
            Some("griefing [31mk no spawn")
        );
        assert_eq!(
            listas.banidos[0].desde.as_deref(),
            Some("2026-12-10 21:00:00 -0300")
        );
        fs::remove_dir_all(p).unwrap();
    }

    #[test]
    fn ausentes_e_vazios_dao_listas_vazias() {
        let p = pasta("vazio");
        fs::write(p.join("whitelist.json"), "").unwrap();
        fs::write(p.join("ops.json"), "[]").unwrap();
        let listas = ler_listas(&p).unwrap();
        assert!(listas.whitelist.is_empty() && listas.ops.is_empty() && listas.banidos.is_empty());
        fs::remove_dir_all(p).unwrap();
    }

    #[test]
    fn corrompido_ou_gigante_da_erro_sem_caminho_interno() {
        let p = pasta("corrompido");
        fs::write(p.join("ops.json"), "{ quebrado").unwrap();
        let erro = ler_listas(&p).unwrap_err();
        assert_eq!(erro, "O ops.json está corrompido.");
        fs::write(p.join("ops.json"), vec![b' '; TAMANHO_MAXIMO as usize + 1]).unwrap();
        assert!(ler_listas(&p).unwrap_err().contains("grande demais"));
        assert!(!erro.contains(&*p.to_string_lossy()));
        fs::remove_dir_all(p).unwrap();
    }

    #[test]
    fn nomes_invalidos_dos_arquivos_ficam_de_fora() {
        let p = pasta("nomes");
        fs::write(
            p.join("whitelist.json"),
            r#"[{"name":"@a"},{"name":"Fulano1\nstop"},{"name":"<b>x</b>"},{"uuid":"sem-nome"},{"name":"ok_123"}]"#,
        )
        .unwrap();
        let nomes: Vec<_> = ler_listas(&p)
            .unwrap()
            .whitelist
            .into_iter()
            .map(|j| j.nome)
            .collect();
        assert_eq!(nomes, ["ok_123"]);
        fs::remove_dir_all(p).unwrap();
    }
}
