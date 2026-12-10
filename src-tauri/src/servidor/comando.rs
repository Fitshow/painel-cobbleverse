/// Tamanho máximo aceito para um comando de console.
pub const TAMANHO_MAXIMO: usize = 256;

/// Normaliza um comando antes de mandá-lo ao console do servidor.
///
/// Remove a barra inicial e espaços nas pontas e recusa quebras de linha e outros
/// caracteres de controle, que permitiriam enfiar vários comandos em um só envio.
pub fn normalizar(comando: &str) -> Result<String, String> {
    let limpo = comando.trim();
    let limpo = limpo.strip_prefix('/').unwrap_or(limpo).trim();
    if limpo.is_empty() {
        return Err("Digite um comando.".into());
    }
    if limpo.chars().any(char::is_control) {
        return Err("O comando não pode ter quebras de linha nem caracteres de controle.".into());
    }
    if limpo.chars().count() > TAMANHO_MAXIMO {
        return Err(format!("O comando passa de {TAMANHO_MAXIMO} caracteres."));
    }
    Ok(limpo.to_string())
}

#[cfg(test)]
mod testes {
    use super::*;

    #[test]
    fn tira_barra_e_espacos() {
        assert_eq!(normalizar("  /list ").unwrap(), "list");
        assert_eq!(
            normalizar("give ViviEluxy minecraft:shears 72").unwrap(),
            "give ViviEluxy minecraft:shears 72"
        );
    }

    #[test]
    fn recusa_vazio() {
        assert!(normalizar("   ").is_err());
        assert!(normalizar("/").is_err());
    }

    #[test]
    fn recusa_varios_comandos_em_um() {
        assert!(normalizar("say oi\nstop").is_err());
        assert!(normalizar("say oi\rstop").is_err());
    }

    #[test]
    fn recusa_comando_longo() {
        assert!(normalizar(&"a".repeat(TAMANHO_MAXIMO + 1)).is_err());
        assert!(normalizar(&"a".repeat(TAMANHO_MAXIMO)).is_ok());
    }

    mod propriedades {
        use super::*;
        use proptest::prelude::*;

        proptest! {
            /// R1: nenhuma saída aceita contém quebra de linha ou caractere de controle.
            #[test]
            fn saida_nunca_tem_quebra_de_linha(entrada in any::<String>()) {
                if let Ok(saida) = normalizar(&entrada) {
                    prop_assert!(!saida.contains('\n') && !saida.contains('\r'));
                    prop_assert!(!saida.chars().any(char::is_control));
                }
            }

            /// A saída aceita nunca é vazia, não começa com `/` nem espaço e respeita o limite.
            #[test]
            fn saida_aceita_respeita_o_formato(entrada in any::<String>()) {
                if let Ok(saida) = normalizar(&entrada) {
                    prop_assert!(!saida.is_empty());
                    prop_assert!(!saida.starts_with('/'));
                    prop_assert_eq!(saida.trim(), saida.as_str());
                    prop_assert!(saida.chars().count() <= TAMANHO_MAXIMO);
                }
            }

            /// Normalizar duas vezes dá o mesmo resultado (exceto `//x`, que perde só uma barra por vez).
            #[test]
            fn normalizar_e_idempotente(entrada in "[a-zA-Z0-9_:. ]{1,64}") {
                if let Ok(saida) = normalizar(&entrada) {
                    prop_assert_eq!(normalizar(&saida), Ok(saida.clone()));
                }
            }

            /// Uma quebra de linha ou caractere de controle no meio do comando faz ele ser recusado.
            #[test]
            fn quebra_de_linha_no_meio_e_recusada(
                antes in "[a-z][a-z ]{0,19}",
                quebra in prop::sample::select(vec!['\n', '\r', '\u{0}', '\u{1b}', '\u{85}']),
                depois in "[a-z]{1,20}",
            ) {
                let entrada = format!("{antes}{quebra}{depois}");
                prop_assert!(normalizar(&entrada).is_err());
            }
        }
    }
}
