//! Comandos `listar_pacotes` (V) e `alternar_pacote` (A) de mods e datapacks.

use std::collections::BTreeSet;
use std::fs;
use std::path::{Path, PathBuf};
use std::sync::Arc;

use tauri::{AppHandle, State};

use crate::comandos::config::{arquivo, obter_em};
use crate::comandos::historico::registrar;
use crate::comandos::servidor::mundo_e_porta;
use crate::seguranca::nivel;
use crate::servidor::mods::{Pacote, TipoPacote, listar, mover, nomes_atuais};
use crate::servidor::processo::{Gerenciador, ja_rodando};

/// Arquivo da lista base, ao lado da configuração do painel.
const ARQUIVO_BASE: &str = "mods-base.json";
const LEITURA_MAXIMA: u64 = 1024 * 1024;

fn base(app: &AppHandle) -> Result<PathBuf, String> {
    let config = obter_em(&arquivo(app)?);
    if config.pasta_servidor.trim().is_empty() {
        return Err("Configure a pasta do servidor primeiro.".into());
    }
    Ok(PathBuf::from(config.pasta_servidor))
}

/// Lista base gravada; na primeira vez, grava o que está instalado agora (o modpack).
pub fn lista_base(
    caminho: &Path,
    servidor: &Path,
    mundo: &str,
) -> Result<BTreeSet<String>, String> {
    let lida = fs::metadata(caminho)
        .ok()
        .filter(|m| m.is_file() && m.len() <= LEITURA_MAXIMA)
        .and_then(|_| fs::read_to_string(caminho).ok())
        .and_then(|t| serde_json::from_str::<BTreeSet<String>>(&t).ok());
    if let Some(lista) = lida {
        return Ok(lista);
    }
    let atual = nomes_atuais(servidor, mundo)?;
    if let Some(pasta) = caminho.parent() {
        let _ = fs::create_dir_all(pasta);
    }
    let json = serde_json::to_string_pretty(&atual).map_err(|e| e.to_string())?;
    fs::write(caminho, json)
        .map_err(|_| String::from("Não foi possível gravar a lista base dos mods."))?;
    Ok(atual)
}

/// Liga ou desliga: só com o servidor desligado, inclusive fora do painel.
pub fn alternar_em(
    servidor: &Path,
    gerenciador: &Gerenciador,
    tipo: TipoPacote,
    arquivo: &str,
    ligar: bool,
) -> Result<(), String> {
    let (mundo, porta) = mundo_e_porta(servidor);
    if gerenciador.tem_processo() || ja_rodando(servidor, &mundo, porta) {
        return Err("Desligue o servidor antes de ligar ou desligar mods e datapacks.".into());
    }
    mover(servidor, &mundo, tipo, arquivo, ligar)
}

/// Mods e datapacks, ligados e desligados, com origem e o que o cliente também precisa.
#[tauri::command]
pub fn listar_pacotes(app: AppHandle) -> Result<Vec<Pacote>, String> {
    nivel::exigir("listar_pacotes")?;
    let servidor = base(&app)?;
    let (mundo, _) = mundo_e_porta(&servidor);
    let caminho_base = arquivo(&app)?.with_file_name(ARQUIVO_BASE);
    let lista = lista_base(&caminho_base, &servidor, &mundo)?;
    listar(&servidor, &mundo, &lista)
}

/// Liga ou desliga um mod ou datapack (nível A).
#[tauri::command]
pub fn alternar_pacote(
    app: AppHandle,
    gerenciador: State<'_, Arc<Gerenciador>>,
    tipo: TipoPacote,
    arquivo: String,
    ligar: bool,
) -> Result<(), String> {
    nivel::exigir("alternar_pacote")?;
    let resultado = base(&app).and_then(|s| alternar_em(&s, &gerenciador, tipo, &arquivo, ligar));
    let detalhe = format!("{} {arquivo}", if ligar { "ligar" } else { "desligar" });
    registrar("alternar_pacote", &resultado, &detalhe);
    resultado
}

#[cfg(test)]
mod testes {
    use super::*;
    use crate::servidor::mods::Origem;
    use crate::servidor::processo::{Estado, Ouvinte};

    struct Mudo;
    impl Ouvinte for Mudo {
        fn estado(&self, _: Estado) {}
    }

    fn pasta(nome: &str) -> PathBuf {
        let p = std::env::temp_dir().join(format!("painel-cmd-mods-{nome}-{}", std::process::id()));
        let _ = fs::remove_dir_all(&p);
        fs::create_dir_all(p.join("mods")).unwrap();
        p
    }

    #[test]
    fn lista_base_gravada_na_primeira_vez() {
        let s = pasta("base");
        fs::write(s.join("mods/cobblemon.jar"), b"jar").unwrap();
        let caminho = s.join("app/mods-base.json");
        let primeira = lista_base(&caminho, &s, "world").unwrap();
        assert!(primeira.contains("cobblemon.jar"));
        fs::write(s.join("mods/novo.jar"), b"jar").unwrap();
        let segunda = lista_base(&caminho, &s, "world").unwrap();
        assert_eq!(segunda, primeira);
        let lista = listar(&s, "world", &segunda).unwrap();
        let novo = lista.iter().find(|p| p.arquivo == "novo.jar").unwrap();
        assert_eq!(novo.origem, Origem::Servidor);
        fs::remove_dir_all(s).unwrap();
    }

    #[test]
    fn mover_e_desfazer_com_servidor_desligado() {
        let s = pasta("mover");
        fs::write(s.join("server.properties"), "server-port=0\n").unwrap();
        fs::write(s.join("mods/chunky.jar"), b"jar").unwrap();
        let g = Gerenciador::novo(Box::new(Mudo));
        alternar_em(&s, &g, TipoPacote::Mod, "chunky.jar", false).unwrap();
        assert!(s.join("mods_removidos/chunky.jar").exists());
        alternar_em(&s, &g, TipoPacote::Mod, "chunky.jar", true).unwrap();
        assert!(s.join("mods/chunky.jar").exists());
        fs::remove_dir_all(s).unwrap();
    }

    #[test]
    fn seguranca_servidor_ligado_bloqueia() {
        let s = pasta("ligado");
        let ouvindo = std::net::TcpListener::bind("127.0.0.1:0").unwrap();
        let porta = ouvindo.local_addr().unwrap().port();
        fs::write(
            s.join("server.properties"),
            format!("server-port={porta}\n"),
        )
        .unwrap();
        fs::write(s.join("mods/chunky.jar"), b"jar").unwrap();
        let g = Gerenciador::novo(Box::new(Mudo));
        let erro = alternar_em(&s, &g, TipoPacote::Mod, "chunky.jar", false).unwrap_err();
        assert!(erro.contains("Desligue o servidor"));
        assert!(s.join("mods/chunky.jar").exists());
        drop(ouvindo);
        fs::remove_dir_all(s).unwrap();
    }
}
