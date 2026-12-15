//! Regras da bandeja do Windows, sem Tauri: o que fazer ao fechar a janela, ao sair do painel e
//! o texto do item do servidor no menu. A escolha do "fechar" fica em `painel/preferencias.json`.
//!
//! Fechar a janela nunca derruba o servidor: ou esconde o painel na bandeja, ou pergunta, ou
//! segue para o "sair", que pergunta se deve parar o servidor quando ele está ligado.

use std::fs;
use std::path::Path;

use serde::{Deserialize, Serialize};

use crate::servidor::copia::gravar_atomico;
use crate::servidor::processo::Estado;

/// Arquivo das preferências do painel, dentro de `painel/`.
pub const ARQUIVO_PREFERENCIAS: &str = "preferencias.json";
/// Preferências maiores que isso são tratadas como corrompidas.
const LIMITE_PREFERENCIAS: u64 = 64 * 1024;

/// O que o usuário escolheu para o botão de fechar da janela.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "lowercase")]
pub enum AoFechar {
    /// Esconde a janela; o painel continua na bandeja.
    Bandeja,
    /// Sai do painel (com a pergunta de parar o servidor, se ele estiver ligado).
    Sair,
}

impl AoFechar {
    /// Só aceita os dois valores conhecidos, exatamente como o front manda.
    pub fn de_texto(texto: &str) -> Result<Self, String> {
        match texto {
            "bandeja" => Ok(Self::Bandeja),
            "sair" => Ok(Self::Sair),
            _ => Err("Escolha inválida para o fechar da janela.".into()),
        }
    }
}

/// Preferências guardadas pelo painel.
#[derive(Debug, Clone, Copy, Default, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Preferencias {
    #[serde(default)]
    pub ao_fechar: Option<AoFechar>,
}

/// O que fazer quando o usuário clica no X da janela.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum DecisaoFechar {
    Esconder,
    /// Primeira vez: a tela pergunta e pode guardar a escolha.
    Perguntar,
    Sair,
}

/// O que fazer ao sair do painel.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum DecisaoSair {
    Sair,
    /// O servidor está ligado pelo painel: a tela pergunta se deve pará-lo.
    PerguntarParar,
}

/// Item do servidor no menu da bandeja.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum ItemServidor {
    Iniciar,
    Parar,
    Aguardar,
}

impl ItemServidor {
    pub fn de_estado(estado: Estado) -> Self {
        match estado {
            Estado::Desligado | Estado::Travou => Self::Iniciar,
            Estado::Online | Estado::Iniciando => Self::Parar,
            Estado::Parando => Self::Aguardar,
        }
    }

    /// Texto e se o item fica habilitado.
    pub fn rotulo(self) -> (&'static str, bool) {
        match self {
            Self::Iniciar => ("Iniciar servidor", true),
            Self::Parar => ("Parar servidor…", true),
            Self::Aguardar => ("Parando o servidor…", false),
        }
    }
}

pub fn decidir_ao_fechar(preferencias: Preferencias) -> DecisaoFechar {
    match preferencias.ao_fechar {
        None => DecisaoFechar::Perguntar,
        Some(AoFechar::Bandeja) => DecisaoFechar::Esconder,
        Some(AoFechar::Sair) => DecisaoFechar::Sair,
    }
}

/// Com o servidor desligado (ou travado) sai na hora; senão pergunta. Um servidor ligado fora
/// do painel aparece como Desligado aqui e não depende do painel, então sair não o afeta.
pub fn decidir_ao_sair(estado: Estado) -> DecisaoSair {
    match estado {
        Estado::Desligado | Estado::Travou => DecisaoSair::Sair,
        Estado::Iniciando | Estado::Online | Estado::Parando => DecisaoSair::PerguntarParar,
    }
}

/// Lê as preferências; arquivo ausente, grande demais ou corrompido vale o padrão (perguntar).
pub fn ler(pasta_dados: &Path) -> Preferencias {
    let caminho = pasta_dados.join(ARQUIVO_PREFERENCIAS);
    let Ok(info) = fs::symlink_metadata(&caminho) else {
        return Preferencias::default();
    };
    if !info.is_file() || info.len() > LIMITE_PREFERENCIAS {
        return Preferencias::default();
    }
    fs::read_to_string(&caminho)
        .ok()
        .and_then(|texto| serde_json::from_str(&texto).ok())
        .unwrap_or_default()
}

/// Grava as preferências de forma atômica.
pub fn gravar(pasta_dados: &Path, preferencias: Preferencias) -> Result<(), String> {
    let json = serde_json::to_vec_pretty(&preferencias)
        .map_err(|_| String::from("Não foi possível guardar a escolha."))?;
    gravar_atomico(pasta_dados, ARQUIVO_PREFERENCIAS, &json)
}

#[cfg(test)]
mod testes {
    use super::*;
    use std::path::PathBuf;

    fn pasta(nome: &str) -> PathBuf {
        let pasta =
            std::env::temp_dir().join(format!("painel-bandeja-{nome}-{}", std::process::id()));
        let _ = fs::remove_dir_all(&pasta);
        fs::create_dir_all(&pasta).unwrap();
        pasta
    }

    fn com(ao_fechar: Option<AoFechar>) -> Preferencias {
        Preferencias { ao_fechar }
    }

    #[test]
    fn primeira_vez_pergunta_e_depois_segue_a_escolha_salva() {
        assert_eq!(decidir_ao_fechar(com(None)), DecisaoFechar::Perguntar);
        assert_eq!(
            decidir_ao_fechar(com(Some(AoFechar::Bandeja))),
            DecisaoFechar::Esconder
        );
        assert_eq!(
            decidir_ao_fechar(com(Some(AoFechar::Sair))),
            DecisaoFechar::Sair
        );
    }

    #[test]
    fn sair_com_o_servidor_ligado_pergunta_antes() {
        for estado in [Estado::Iniciando, Estado::Online, Estado::Parando] {
            assert_eq!(
                decidir_ao_sair(estado),
                DecisaoSair::PerguntarParar,
                "{estado:?}"
            );
        }
        for estado in [Estado::Desligado, Estado::Travou] {
            assert_eq!(decidir_ao_sair(estado), DecisaoSair::Sair, "{estado:?}");
        }
    }

    #[test]
    fn fechar_nunca_derruba_o_servidor() {
        // Nenhuma combinação de escolha e estado leva direto a sair com o servidor ligado.
        let ligado = [Estado::Iniciando, Estado::Online, Estado::Parando];
        for escolha in [None, Some(AoFechar::Bandeja), Some(AoFechar::Sair)] {
            for estado in ligado {
                let sai_direto = decidir_ao_fechar(com(escolha)) == DecisaoFechar::Sair
                    && decidir_ao_sair(estado) == DecisaoSair::Sair;
                assert!(!sai_direto, "{escolha:?} {estado:?}");
            }
        }
    }

    #[test]
    fn item_do_menu_acompanha_o_estado() {
        assert_eq!(
            ItemServidor::de_estado(Estado::Desligado).rotulo(),
            ("Iniciar servidor", true)
        );
        assert_eq!(
            ItemServidor::de_estado(Estado::Travou),
            ItemServidor::Iniciar
        );
        assert_eq!(ItemServidor::de_estado(Estado::Online), ItemServidor::Parar);
        assert_eq!(
            ItemServidor::de_estado(Estado::Iniciando),
            ItemServidor::Parar
        );
        assert_eq!(
            ItemServidor::de_estado(Estado::Parando).rotulo(),
            ("Parando o servidor…", false)
        );
    }

    #[test]
    fn so_aceita_as_escolhas_conhecidas() {
        assert_eq!(AoFechar::de_texto("bandeja"), Ok(AoFechar::Bandeja));
        assert_eq!(AoFechar::de_texto("sair"), Ok(AoFechar::Sair));
        for ruim in [
            "",
            "Bandeja",
            "SAIR",
            " sair",
            "sair\n",
            "parar",
            "../sair",
            "bandeja;sair",
        ] {
            assert!(AoFechar::de_texto(ruim).is_err(), "aceitou {ruim:?}");
        }
    }

    #[test]
    fn recusa_entradas_maliciosas() {
        use crate::servidor::maliciosas::maliciosas;
        for lista in ["comandos", "caminhos", "textoServidor", "numeros"] {
            for entrada in maliciosas(lista) {
                assert!(AoFechar::de_texto(&entrada).is_err(), "aceitou {entrada:?}");
            }
        }
    }

    #[test]
    fn grava_e_le_a_escolha() {
        let pasta = pasta("grava");
        assert_eq!(ler(&pasta), Preferencias::default());
        gravar(&pasta, com(Some(AoFechar::Bandeja))).unwrap();
        assert_eq!(ler(&pasta), com(Some(AoFechar::Bandeja)));
        let texto = fs::read_to_string(pasta.join(ARQUIVO_PREFERENCIAS)).unwrap();
        assert!(texto.contains("\"aoFechar\": \"bandeja\""), "{texto}");
        gravar(&pasta, com(Some(AoFechar::Sair))).unwrap();
        assert_eq!(ler(&pasta), com(Some(AoFechar::Sair)));
        fs::remove_dir_all(pasta).unwrap();
    }

    #[test]
    fn arquivo_corrompido_ou_estranho_volta_a_perguntar() {
        let pasta = pasta("corrompido");
        let arquivo = pasta.join(ARQUIVO_PREFERENCIAS);
        for conteudo in [
            "",
            "{",
            "null",
            "{\"aoFechar\":\"explodir\"}",
            "{\"aoFechar\":1}",
            "[]",
        ] {
            fs::write(&arquivo, conteudo).unwrap();
            assert_eq!(ler(&pasta), Preferencias::default(), "{conteudo:?}");
        }
        fs::write(&arquivo, "{\"outra\":true}").unwrap();
        assert_eq!(ler(&pasta), Preferencias::default());
        fs::write(&arquivo, " ".repeat(70 * 1024)).unwrap();
        assert_eq!(ler(&pasta), Preferencias::default());
        fs::remove_file(&arquivo).unwrap();
        fs::create_dir(&arquivo).unwrap();
        assert_eq!(ler(&pasta), Preferencias::default());
        fs::remove_dir_all(pasta).unwrap();
    }
}
