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
}
