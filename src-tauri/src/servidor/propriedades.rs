use std::collections::BTreeMap;
use std::fs;
use std::path::Path;

use crate::seguranca::caminho::resolver_dentro;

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
/// O arquivo passa pela guarda de caminhos com o nome fixo, para que o frontend não consiga
/// pedir a leitura de um caminho arbitrário. Os erros não mostram caminhos internos.
pub fn ler_da_pasta(pasta: &Path) -> Result<BTreeMap<String, String>, String> {
    let caminho = resolver_dentro(pasta, ARQUIVO)?;
    let conteudo = fs::read_to_string(&caminho)
        .map_err(|_| format!("Não foi possível ler o {ARQUIVO} do servidor."))?;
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
        assert!(erro.contains("não foi encontrada"));
        assert!(!erro.contains("/caminho"));
    }

    #[test]
    fn erro_de_leitura_nao_mostra_o_caminho() {
        let pasta = std::env::temp_dir().join(format!("painel-sem-arquivo-{}", std::process::id()));
        fs::create_dir_all(&pasta).unwrap();
        let erro = ler_da_pasta(&pasta).unwrap_err();
        assert_eq!(
            erro,
            "Não foi possível ler o server.properties do servidor."
        );
        fs::remove_dir_all(&pasta).unwrap();
    }

    #[cfg(unix)]
    #[test]
    fn recusa_server_properties_que_e_link_para_fora() {
        let pasta = std::env::temp_dir().join(format!("painel-link-props-{}", std::process::id()));
        let fora = std::env::temp_dir().join(format!("painel-link-fora-{}", std::process::id()));
        fs::create_dir_all(&pasta).unwrap();
        fs::create_dir_all(&fora).unwrap();
        fs::write(fora.join("segredo"), "rcon.password=x\n").unwrap();
        std::os::unix::fs::symlink(fora.join("segredo"), pasta.join(ARQUIVO)).unwrap();
        assert!(ler_da_pasta(&pasta).is_err());
        fs::remove_dir_all(&pasta).unwrap();
        fs::remove_dir_all(&fora).unwrap();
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
