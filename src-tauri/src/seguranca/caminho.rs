//! Guarda de caminhos: todo acesso a arquivo do servidor passa por aqui (R3 do modelo de ameaças).
//!
//! `resolver_dentro` recebe a pasta do servidor e um caminho relativo vindo da tela ou de um
//! arquivo e só devolve o caminho se ele continuar dentro da pasta, inclusive depois de seguir
//! links simbólicos e junctions.

use std::path::{Path, PathBuf};

/// Tamanho máximo do caminho relativo, abaixo do limite clássico de 260 do Windows.
pub const TAMANHO_MAXIMO: usize = 200;

/// Caracteres que o Windows proíbe em nomes de arquivo, mais `%` (para não aceitar `%2e%2e`).
const PROIBIDOS: &[char] = &['<', '>', ':', '"', '|', '?', '*', '%'];

/// Nomes de dispositivo do Windows, que não podem ser usados nem com extensão (`nul.txt`).
const RESERVADOS: &[&str] = &[
    "CON", "PRN", "AUX", "NUL", "CONIN$", "CONOUT$", "COM0", "COM1", "COM2", "COM3", "COM4",
    "COM5", "COM6", "COM7", "COM8", "COM9", "LPT0", "LPT1", "LPT2", "LPT3", "LPT4", "LPT5", "LPT6",
    "LPT7", "LPT8", "LPT9",
];

const ERRO_FORA: &str = "O caminho precisa ficar dentro da pasta do servidor.";

/// Resolve `relativo` dentro de `base` (a pasta do servidor) ou recusa.
///
/// Recusa caminho vazio, absoluto, com unidade (`C:`, `D:x`), UNC (`\\host\share`), prefixo
/// `\\?\`, `.` e `..`, nomes reservados do Windows, caracteres proibidos ou de controle, letras
/// fora do ASCII (pontos e barras disfarçados em Unicode), nomes terminados em ponto ou espaço
/// e caminhos acima de [`TAMANHO_MAXIMO`]. Depois canoniza a parte que já existe e confere que
/// ela continua dentro da base, o que barra links simbólicos e junctions que apontem para fora.
pub fn resolver_dentro(base: &Path, relativo: &str) -> Result<PathBuf, String> {
    let partes = validar_relativo(relativo)?;
    let base = base
        .canonicalize()
        .ok()
        .filter(|b| b.is_dir())
        .ok_or_else(|| String::from("A pasta do servidor não foi encontrada."))?;

    let mut caminho = base.clone();
    for parte in &partes {
        caminho.push(parte);
    }

    let existente = caminho
        .ancestors()
        .find(|c| c.symlink_metadata().is_ok())
        .unwrap_or(&base);
    let real = existente
        .canonicalize()
        .map_err(|_| String::from(ERRO_FORA))?;
    if !real.starts_with(&base) {
        return Err(ERRO_FORA.into());
    }
    // O que ainda não existe são só partes já validadas; `join("")` poria uma barra no fim.
    match caminho.strip_prefix(existente) {
        Ok(resto) if !resto.as_os_str().is_empty() => Ok(real.join(resto)),
        _ => Ok(real),
    }
}

/// Confere o texto do caminho relativo, sem tocar no disco, e devolve as partes.
fn validar_relativo(relativo: &str) -> Result<Vec<&str>, String> {
    if relativo.is_empty() {
        return Err("Informe o caminho do arquivo.".into());
    }
    if relativo.chars().count() > TAMANHO_MAXIMO {
        return Err(format!("O caminho passa de {TAMANHO_MAXIMO} caracteres."));
    }
    if !relativo.is_ascii() || relativo.chars().any(|c| c.is_ascii_control()) {
        return Err("O caminho só pode ter letras sem acento, números e símbolos comuns.".into());
    }
    if relativo.contains(PROIBIDOS) {
        return Err("O caminho tem caracteres que o Windows não aceita.".into());
    }
    if relativo.starts_with(['/', '\\']) {
        return Err(ERRO_FORA.into());
    }
    relativo.split(['/', '\\']).map(validar_parte).collect()
}

/// Confere uma parte do caminho (um nome de pasta ou de arquivo).
fn validar_parte(parte: &str) -> Result<&str, String> {
    if parte.is_empty() {
        return Err("O caminho não pode ter barras repetidas nem terminar em barra.".into());
    }
    if parte == "." || parte == ".." {
        return Err(ERRO_FORA.into());
    }
    if parte.ends_with(['.', ' ']) || parte.starts_with(' ') {
        return Err("Nomes não podem começar com espaço nem terminar em ponto ou espaço.".into());
    }
    let raiz = parte.split('.').next().unwrap_or(parte).trim_end();
    if RESERVADOS.iter().any(|r| r.eq_ignore_ascii_case(raiz)) {
        return Err(format!("\"{raiz}\" é um nome reservado do Windows."));
    }
    Ok(parte)
}

#[cfg(test)]
mod testes {
    use super::*;
    use crate::servidor::maliciosas::maliciosas;
    use std::fs;

    /// Pasta temporária apagada no fim do teste.
    struct Temp(PathBuf);

    impl Temp {
        fn nova(nome: &str) -> Self {
            let pasta =
                std::env::temp_dir().join(format!("painel-caminho-{nome}-{}", std::process::id()));
            let _ = fs::remove_dir_all(&pasta);
            fs::create_dir_all(pasta.join("mods")).unwrap();
            fs::write(pasta.join("server.properties"), "motd=Oi\n").unwrap();
            Temp(pasta)
        }
    }

    impl Drop for Temp {
        fn drop(&mut self) {
            let _ = fs::remove_dir_all(&self.0);
        }
    }

    #[test]
    fn arquivo_existente_resolvido_pode_ser_lido() {
        let t = Temp::nova("ler");
        let caminho = resolver_dentro(&t.0, "server.properties").unwrap();
        assert_eq!(fs::read_to_string(caminho).unwrap(), "motd=Oi\n");
    }

    #[test]
    fn resolve_arquivo_e_pasta_que_existem() {
        let t = Temp::nova("existe");
        let base = t.0.canonicalize().unwrap();
        assert_eq!(
            resolver_dentro(&t.0, "server.properties").unwrap(),
            base.join("server.properties")
        );
        assert_eq!(resolver_dentro(&t.0, "mods").unwrap(), base.join("mods"));
    }

    #[test]
    fn resolve_caminho_que_ainda_nao_existe() {
        let t = Temp::nova("novo");
        let base = t.0.canonicalize().unwrap();
        assert_eq!(
            resolver_dentro(&t.0, "mods/novo/cobblemon-1.7.jar").unwrap(),
            base.join("mods").join("novo").join("cobblemon-1.7.jar")
        );
        assert_eq!(
            resolver_dentro(&t.0, "backups\\painel\\x.zip").unwrap(),
            base.join("backups").join("painel").join("x.zip")
        );
    }

    #[test]
    fn aceita_nomes_comuns() {
        let t = Temp::nova("comuns");
        for ok in [
            "world",
            "config/cobblemon/main.json",
            "mods/fabric-api-0.92.2+1.20.1.jar",
            "datapacks/Servidor-Regras",
            ".minecraft-config",
            "console.log",
            "CONFIG.txt",
            "nul_aqui.txt",
            "com10.txt",
        ] {
            assert!(resolver_dentro(&t.0, ok).is_ok(), "recusou {ok:?}");
        }
    }

    #[test]
    fn recusa_pasta_base_inexistente_ou_arquivo() {
        let t = Temp::nova("base");
        assert!(resolver_dentro(&t.0.join("nao-existe"), "x").is_err());
        assert!(resolver_dentro(&t.0.join("server.properties"), "x").is_err());
    }

    #[test]
    fn recusa_todos_os_caminhos_maliciosos() {
        let t = Temp::nova("maliciosos");
        for caminho in maliciosas("caminhos") {
            assert!(
                resolver_dentro(&t.0, &caminho).is_err(),
                "aceitou {caminho:?}"
            );
        }
    }

    #[test]
    fn recusa_os_casos_da_issue() {
        let t = Temp::nova("issue");
        let gigante = "a/".repeat(150) + "b";
        for caminho in [
            "..\\..\\Windows",
            "C:\\Windows",
            "c:",
            "\\\\?\\C:\\",
            "\\\\host\\share",
            "//host/share",
            "CON",
            "con.txt",
            "Lpt9.log",
            "mods/COM1",
            "COM¹",
            "\u{2024}\u{2024}/server.properties",
            "\u{ff0e}\u{ff0e}/server.properties",
            "mods\u{2215}x.jar",
            "mods/x.jar.",
            "mods/x.jar ",
            " mods",
            "mods//x.jar",
            "",
            &gigante,
        ] {
            assert!(
                resolver_dentro(&t.0, caminho).is_err(),
                "aceitou {caminho:?}"
            );
        }
    }

    #[test]
    fn erro_nao_mostra_caminho_interno() {
        let t = Temp::nova("erro");
        let erro = resolver_dentro(&t.0, "../x").unwrap_err();
        assert!(!erro.contains(&*t.0.to_string_lossy()));
        let erro = resolver_dentro(&t.0.join("sumiu"), "x").unwrap_err();
        assert!(!erro.contains("sumiu"));
    }

    #[cfg(unix)]
    #[test]
    fn recusa_link_simbolico_para_fora() {
        use std::os::unix::fs::symlink;
        let t = Temp::nova("link");
        let fora = Temp::nova("link-fora");
        fs::write(fora.0.join("segredo.txt"), "x").unwrap();
        symlink(&fora.0, t.0.join("atalho")).unwrap();
        symlink(fora.0.join("segredo.txt"), t.0.join("mods/segredo.jar")).unwrap();
        symlink("/nao/existe", t.0.join("quebrado")).unwrap();

        assert!(resolver_dentro(&t.0, "atalho").is_err());
        assert!(resolver_dentro(&t.0, "atalho/segredo.txt").is_err());
        assert!(resolver_dentro(&t.0, "atalho/novo.txt").is_err());
        assert!(resolver_dentro(&t.0, "mods/segredo.jar").is_err());
        assert!(resolver_dentro(&t.0, "quebrado").is_err());
        assert!(resolver_dentro(&t.0, "quebrado/x").is_err());
    }

    #[cfg(unix)]
    #[test]
    fn aceita_link_simbolico_que_fica_dentro() {
        use std::os::unix::fs::symlink;
        let t = Temp::nova("link-dentro");
        symlink(t.0.join("mods"), t.0.join("atalho-mods")).unwrap();
        let base = t.0.canonicalize().unwrap();
        assert_eq!(
            resolver_dentro(&t.0, "atalho-mods/x.jar").unwrap(),
            base.join("mods").join("x.jar")
        );
    }

    mod propriedades {
        use super::*;
        use proptest::prelude::*;

        proptest! {
            /// R3: toda entrada aceita resolve para dentro da base.
            #[test]
            fn toda_entrada_aceita_fica_dentro_da_base(relativo in any::<String>()) {
                let t = Temp::nova("prop-livre");
                let base = t.0.canonicalize().unwrap();
                if let Ok(caminho) = resolver_dentro(&t.0, &relativo) {
                    prop_assert!(caminho.starts_with(&base));
                    prop_assert!(caminho != base);
                }
            }

            /// Mesmo montado com pedaços perigosos, o que for aceito fica dentro da base.
            #[test]
            fn pedacos_perigosos_nunca_saem(
                partes in prop::collection::vec(
                    prop::sample::select(vec![
                        "..", ".", "mods", "x.jar", "C:", "\\\\", "/", "\\", "CON", "", " ",
                        "world", "%2e", "a.", "\u{2024}",
                    ]),
                    1..8,
                ),
                separador in prop::sample::select(vec!["/", "\\"]),
            ) {
                let t = Temp::nova("prop-pedacos");
                let base = t.0.canonicalize().unwrap();
                let relativo = partes.join(separador);
                if let Ok(caminho) = resolver_dentro(&t.0, &relativo) {
                    prop_assert!(caminho.starts_with(&base));
                    prop_assert!(!relativo.split(['/', '\\']).any(|p| p == ".."));
                }
            }
        }
    }
}
