use std::collections::BTreeMap;
use std::fs;
use std::path::Path;

/// Nome fixo do arquivo lido dentro da pasta do servidor.
pub const ARQUIVO: &str = "server.properties";

/// Interpreta o conteúdo de um `server.properties` (formato chave=valor, `#` para comentários).
pub fn interpretar(conteudo: &str) -> BTreeMap<String, String> {
    conteudo
        .lines()
        .map(str::trim)
        .filter(|linha| !linha.is_empty() && !linha.starts_with('#') && !linha.starts_with('!'))
        .filter_map(|linha| {
            let (chave, valor) = linha.split_once('=')?;
            Some((chave.trim().to_string(), valor.trim().replace("\\:", ":")))
        })
        .collect()
}

/// Lê o `server.properties` da pasta informada.
///
/// Só aceita uma pasta existente e sempre junta o nome fixo do arquivo, para que o
/// frontend não consiga pedir a leitura de um caminho arbitrário.
pub fn ler_da_pasta(pasta: &Path) -> Result<BTreeMap<String, String>, String> {
    if !pasta.is_dir() {
        return Err(format!("Pasta não encontrada: {}", pasta.display()));
    }
    let caminho = pasta.join(ARQUIVO);
    let conteudo = fs::read_to_string(&caminho)
        .map_err(|e| format!("Não foi possível ler {}: {e}", caminho.display()))?;
    Ok(interpretar(&conteudo))
}

#[cfg(test)]
mod testes {
    use super::*;

    #[test]
    fn ignora_comentarios_e_linhas_vazias() {
        let mapa = interpretar("#Minecraft server properties\n\nmotd=Oi\n! outro\n");
        assert_eq!(mapa.len(), 1);
        assert_eq!(mapa["motd"], "Oi");
    }

    #[test]
    fn mantem_sinal_de_igual_no_valor_e_desfaz_escape() {
        let mapa = interpretar("motd=a=b\nlevel-seed=\nresource-pack=https\\://x");
        assert_eq!(mapa["motd"], "a=b");
        assert_eq!(mapa["level-seed"], "");
        assert_eq!(mapa["resource-pack"], "https://x");
    }

    #[test]
    fn recusa_pasta_inexistente() {
        let erro = ler_da_pasta(Path::new("/caminho/que/nao/existe")).unwrap_err();
        assert!(erro.contains("Pasta não encontrada"));
    }

    #[test]
    fn le_arquivo_da_pasta() {
        let pasta = std::env::temp_dir().join(format!("painel-teste-{}", std::process::id()));
        fs::create_dir_all(&pasta).unwrap();
        fs::write(pasta.join(ARQUIVO), "difficulty=normal\n").unwrap();
        let mapa = ler_da_pasta(&pasta).unwrap();
        assert_eq!(mapa["difficulty"], "normal");
        fs::remove_dir_all(&pasta).unwrap();
    }
}
