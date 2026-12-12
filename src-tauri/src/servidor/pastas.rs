//! Pasta portátil do painel: tudo fica ao lado do executável, para a pasta inteira poder ser
//! arrastada para outro lugar do PC.
//!
//! ```text
//! Server Cobbleverse/
//! ├── Painel COBBLEVERSE.exe
//! ├── servidor/    arquivos do servidor
//! └── painel/      config.json e histórico do app
//! ```
//!
//! A base é calculada a cada abertura. O `config.json` guarda relativo a ela o que fica dentro
//! dela; caminhos de fora (ex.: o Java do Modrinth) continuam absolutos.

use std::path::{Component, Path, PathBuf};

/// Pasta com os arquivos do servidor, dentro da base.
pub const PASTA_SERVIDOR: &str = "servidor";
/// Pasta com os dados do app, dentro da base.
pub const PASTA_DADOS: &str = "painel";
const ARQUIVO_CONFIG: &str = "config.json";
/// Só no build de desenvolvimento: troca a base (ambiente ou `.env.local`).
#[cfg(any(test, debug_assertions))]
pub const VARIAVEL_BASE: &str = "PAINEL_PASTA_BASE";

/// Onde o app guarda e procura as coisas.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct Pastas {
    base: PathBuf,
}

impl Pastas {
    pub fn nova(base: PathBuf) -> Self {
        Self { base }
    }

    /// A base é a pasta onde está o executável.
    pub fn do_executavel(executavel: &Path) -> Option<Self> {
        let pasta = executavel.parent()?;
        pasta.is_absolute().then(|| Self::nova(pasta.to_path_buf()))
    }

    /// A partir do `config.json` (`<base>/painel/config.json`).
    pub fn do_config(arquivo: &Path) -> Option<Self> {
        Some(Self::nova(arquivo.parent()?.parent()?.to_path_buf()))
    }

    pub fn servidor(&self) -> PathBuf {
        self.base.join(PASTA_SERVIDOR)
    }

    pub fn dados(&self) -> PathBuf {
        self.base.join(PASTA_DADOS)
    }

    pub fn config(&self) -> PathBuf {
        self.dados().join(ARQUIVO_CONFIG)
    }

    /// Caminho para gravar: relativo, com `/`, se ficar dentro da base; senão, como veio.
    pub fn para_gravar(&self, caminho: &str) -> String {
        let dentro = || {
            let base = self.base.canonicalize().ok()?;
            let real = Path::new(caminho).canonicalize().ok()?;
            let partes: Option<Vec<String>> = real
                .strip_prefix(&base)
                .ok()?
                .components()
                .map(|c| c.as_os_str().to_str().map(String::from))
                .collect();
            partes.filter(|p| !p.is_empty()).map(|p| p.join("/"))
        };
        dentro().unwrap_or_else(|| caminho.to_string())
    }

    /// Caminho para usar: junta à base o que foi gravado relativo. Absolutos e textos com `..`
    /// ficam como estão; a validação recusa os que não forem absolutos.
    pub fn para_usar(&self, gravado: &str) -> String {
        let caminho = Path::new(gravado);
        let simples = !gravado.is_empty()
            && caminho
                .components()
                .all(|c| matches!(c, Component::Normal(_)));
        if !simples {
            return gravado.to_string();
        }
        let mut inteiro = self.base.clone();
        inteiro.extend(caminho.components());
        inteiro.to_string_lossy().into_owned()
    }
}

/// Valor de [`VARIAVEL_BASE`] num `.env.local`, com ou sem aspas.
#[cfg(any(test, debug_assertions))]
pub fn base_do_env(texto: &str) -> Option<PathBuf> {
    texto
        .lines()
        .filter_map(|linha| linha.trim().split_once('='))
        .find(|(chave, _)| chave.trim() == VARIAVEL_BASE)
        .map(|(_, valor)| PathBuf::from(valor.trim().trim_matches(['"', '\''])))
        .filter(|p| p.is_absolute())
}

#[cfg(test)]
mod testes {
    use super::*;
    use std::fs;

    struct Temp(PathBuf);

    impl Temp {
        fn nova(nome: &str) -> Self {
            let pasta =
                std::env::temp_dir().join(format!("painel-pastas-{nome}-{}", std::process::id()));
            let _ = fs::remove_dir_all(&pasta);
            fs::create_dir_all(&pasta).unwrap();
            Temp(pasta)
        }
    }

    impl Drop for Temp {
        fn drop(&mut self) {
            let _ = fs::remove_dir_all(&self.0);
        }
    }

    #[test]
    fn tudo_fica_ao_lado_do_executavel() {
        let t = Temp::nova("lado");
        let pastas = Pastas::do_executavel(&t.0.join("Painel COBBLEVERSE.exe")).unwrap();
        assert_eq!(pastas.servidor(), t.0.join("servidor"));
        assert_eq!(pastas.dados(), t.0.join("painel"));
        assert_eq!(pastas.config(), t.0.join("painel").join("config.json"));
        assert_eq!(Pastas::do_config(&pastas.config()), Some(pastas));
        assert_eq!(Pastas::do_executavel(Path::new("painel.exe")), None);
    }

    #[test]
    fn grava_relativo_so_o_que_fica_dentro_da_base() {
        let t = Temp::nova("gravar");
        let base = t.0.join("base");
        let fora = t.0.join("base-outra");
        fs::create_dir_all(base.join("servidor/mods")).unwrap();
        fs::create_dir_all(&fora).unwrap();
        let pastas = Pastas::nova(base.clone());
        let texto = |p: &Path| p.to_string_lossy().into_owned();

        assert_eq!(pastas.para_gravar(&texto(&pastas.servidor())), "servidor");
        assert_eq!(
            pastas.para_gravar(&texto(&base.join("servidor").join("mods"))),
            "servidor/mods"
        );
        for igual in [
            texto(&fora),
            texto(&base),
            texto(&base.join("nao-existe")),
            String::new(),
        ] {
            assert_eq!(pastas.para_gravar(&igual), igual);
        }
    }

    #[test]
    fn usa_o_relativo_dentro_da_base_e_nao_aceita_subir() {
        let t = Temp::nova("usar");
        let pastas = Pastas::nova(t.0.clone());
        assert_eq!(
            PathBuf::from(pastas.para_usar("servidor/mods")),
            t.0.join("servidor").join("mods")
        );
        let absoluto = t.0.join("outro").to_string_lossy().into_owned();
        assert_eq!(pastas.para_usar(&absoluto), absoluto);
        for ruim in ["", "..", "../fora", "servidor/../../fora", "./servidor"] {
            assert_eq!(pastas.para_usar(ruim), ruim);
        }
    }

    #[test]
    fn le_a_base_do_env_local() {
        let t = Temp::nova("env");
        let base = t.0.to_string_lossy().into_owned();
        for texto in [
            format!("# nota\nOUTRA=1\nPAINEL_PASTA_BASE=\"{base}\"\n"),
            format!("PAINEL_PASTA_BASE = '{base}'\r\n"),
            format!("PAINEL_PASTA_BASE={base}"),
        ] {
            assert_eq!(base_do_env(&texto), Some(t.0.clone()), "{texto:?}");
        }
        for ruim in [
            "",
            "PAINEL_PASTA_BASE=",
            "PAINEL_PASTA_BASE=relativa",
            "#PAINEL_PASTA_BASE=/x",
        ] {
            assert_eq!(base_do_env(ruim), None, "{ruim:?}");
        }
    }
}
