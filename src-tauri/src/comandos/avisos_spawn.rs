//! Comandos dos avisos de spawn: ler (V) e salvar (A) as categorias e as cores.

use std::fs;
use std::path::Path;
use std::time::SystemTime;

use tauri::AppHandle;

use crate::comandos::backups::base;
use crate::comandos::historico::registrar;
use crate::comandos::servidor::mundo_e_porta;
use crate::seguranca::caminho::resolver_dentro;
use crate::seguranca::nivel;
use crate::servidor::avisos_spawn::{
    self, ARQUIVO_CONFIG, CategoriaAviso, DATAPACK, LIMITE_CONFIG_BYTES, LIMITE_ZIP_BYTES,
};
use crate::servidor::copia::{gravar_atomico, gravar_com_copia};
use crate::servidor::mods::pasta_datapacks;

/// Aviso devolvido ao salvar: o mod e o datapack são lidos ao iniciar.
pub const AVISO_PROXIMO_INICIO: &str = "Salvo. Vale no próximo início do servidor.";

fn relativo_datapack(base: &Path) -> Result<String, String> {
    let (mundo, _) = mundo_e_porta(base);
    if mundo.contains(['/', '\\']) {
        return Err("O nome do mundo no server.properties é inválido.".into());
    }
    Ok(format!("{}/{DATAPACK}", pasta_datapacks(base, &mundo)))
}

/// Lê um arquivo comum (não link) de até `limite` bytes; `None` se não existir.
fn ler_arquivo(base: &Path, relativo: &str, limite: u64) -> Result<Option<Vec<u8>>, String> {
    let caminho = resolver_dentro(base, relativo)?;
    let Ok(meta) = caminho.symlink_metadata() else {
        return Ok(None);
    };
    if !meta.is_file() || meta.len() > limite {
        return Err(format!("Não foi possível ler {relativo}."));
    }
    fs::read(caminho)
        .map(Some)
        .map_err(|_| format!("Não foi possível ler {relativo}."))
}

fn ler_config(base: &Path) -> Result<String, String> {
    let bytes = ler_arquivo(base, ARQUIVO_CONFIG, LIMITE_CONFIG_BYTES)?
        .ok_or_else(|| format!("O {ARQUIVO_CONFIG} não existe no servidor."))?;
    String::from_utf8(bytes).map_err(|_| format!("O {ARQUIVO_CONFIG} não é texto."))
}

/// Categorias e cores lidas do servidor.
pub fn obter_em(base: &Path) -> Result<Vec<CategoriaAviso>, String> {
    let config = ler_config(base)?;
    let datapack = ler_arquivo(base, &relativo_datapack(base)?, LIMITE_ZIP_BYTES)?;
    avisos_spawn::ler(&config, datapack.as_deref())
}

/// Grava as categorias (no `spawn_notification.json`) e as cores (no datapack), com cópia antes.
/// Tudo é montado e conferido antes de gravar; se a segunda gravação falhar, a primeira volta.
pub fn salvar_em(base: &Path, categorias: &[CategoriaAviso]) -> Result<String, String> {
    avisos_spawn::validar(categorias)?;
    let config = ler_config(base)?;
    let novo_config = avisos_spawn::aplicar_config(&config, categorias)?;
    let relativo = relativo_datapack(base)?;
    let quer_cor = categorias.iter().any(|c| c.cor.is_some());
    let novo_datapack = match ler_arquivo(base, &relativo, LIMITE_ZIP_BYTES)? {
        Some(zip) if quer_cor => avisos_spawn::aplicar_cores(&zip, categorias)?,
        None if quer_cor => {
            return Err(format!(
                "O datapack {DATAPACK} não foi encontrado no servidor."
            ));
        }
        _ => None,
    };
    let agora = SystemTime::now();
    if let Some(zip) = &novo_datapack {
        gravar_com_copia(base, &relativo, zip, agora)?;
    }
    if let Some(texto) = &novo_config
        && let Err(erro) = gravar_com_copia(base, ARQUIVO_CONFIG, texto.as_bytes(), agora)
    {
        if novo_datapack.is_some()
            && let Ok(Some(antigo)) = ler_copia_do_datapack(base, &relativo, agora)
        {
            let _ = gravar_atomico(base, &relativo, &antigo);
        }
        return Err(erro);
    }
    Ok(match (novo_config.is_some(), novo_datapack.is_some()) {
        (false, false) => "nada mudou".into(),
        (true, false) => "categorias".into(),
        (false, true) => "cores".into(),
        (true, true) => "categorias e cores".into(),
    })
}

/// A cópia do datapack feita agora pelo `gravar_com_copia`.
fn ler_copia_do_datapack(
    base: &Path,
    relativo: &str,
    agora: SystemTime,
) -> Result<Option<Vec<u8>>, String> {
    let copia = format!(
        "{}/{}/{relativo}",
        crate::servidor::copia::PASTA_COPIAS,
        crate::servidor::copia::carimbo(agora)
    );
    ler_arquivo(base, &copia, LIMITE_ZIP_BYTES)
}

/// Categorias de aviso de spawn, ligadas ou não, com a cor do rótulo.
#[tauri::command]
pub fn obter_avisos_spawn(app: AppHandle) -> Result<Vec<CategoriaAviso>, String> {
    nivel::exigir("obter_avisos_spawn")?;
    obter_em(&base(&app)?)
}

/// Grava as categorias e cores dos avisos de spawn (nível A).
#[tauri::command]
pub fn salvar_avisos_spawn(
    app: AppHandle,
    categorias: Vec<CategoriaAviso>,
) -> Result<String, String> {
    nivel::exigir("salvar_avisos_spawn")?;
    let resultado = base(&app).and_then(|b| salvar_em(&b, &categorias));
    let detalhe = resultado.clone().unwrap_or_default();
    registrar("salvar_avisos_spawn", &resultado, &detalhe);
    resultado.map(|_| AVISO_PROXIMO_INICIO.into())
}

#[cfg(test)]
mod testes {
    use super::*;
    use crate::servidor::avisos_spawn::testes::{CONFIG, datapack};
    use crate::servidor::maliciosas::maliciosas;
    use std::path::PathBuf;

    fn servidor(nome: &str) -> PathBuf {
        let base =
            std::env::temp_dir().join(format!("painel-cmd-avisos-{nome}-{}", std::process::id()));
        let _ = fs::remove_dir_all(&base);
        fs::create_dir_all(base.join("config")).unwrap();
        fs::create_dir_all(base.join("datapacks")).unwrap();
        fs::write(base.join("server.properties"), "level-name=world\n").unwrap();
        fs::write(base.join(ARQUIVO_CONFIG), CONFIG).unwrap();
        fs::write(base.join("datapacks").join(DATAPACK), datapack()).unwrap();
        base
    }

    fn cat(id: &str, ligada: bool, cor: Option<&str>) -> CategoriaAviso {
        CategoriaAviso {
            id: id.into(),
            ligada,
            cor: cor.map(String::from),
        }
    }

    #[test]
    fn le_e_grava_categorias_e_cores() {
        let base = servidor("grava");
        let lidas = obter_em(&base).unwrap();
        assert_eq!(lidas[1], cat("legendary", true, Some("6")));
        assert_eq!(
            salvar_em(&base, &[cat("legendary", true, Some("6"))]).unwrap(),
            "nada mudou"
        );
        assert_eq!(
            salvar_em(
                &base,
                &[
                    cat("legendary", false, Some("c")),
                    cat("alpha", true, Some("e"))
                ]
            )
            .unwrap(),
            "categorias e cores"
        );
        let depois = obter_em(&base).unwrap();
        assert_eq!(depois[1], cat("legendary", false, Some("c")));
        assert_eq!(depois[6], cat("alpha", true, Some("e")));
        assert_eq!(
            salvar_em(&base, &[cat("shiny", false, None)]).unwrap(),
            "categorias"
        );
        assert_eq!(
            salvar_em(&base, &[cat("mythical", true, Some("1"))]).unwrap(),
            "cores"
        );
        assert!(base.join("backups/painel").is_dir());
        fs::remove_dir_all(base).unwrap();
    }

    #[test]
    fn sem_datapack_so_liga_e_desliga() {
        let base = servidor("sem-datapack");
        fs::remove_file(base.join("datapacks").join(DATAPACK)).unwrap();
        assert!(obter_em(&base).unwrap().iter().all(|c| c.cor.is_none()));
        assert!(salvar_em(&base, &[cat("legendary", true, Some("c"))]).is_err());
        assert_eq!(
            salvar_em(&base, &[cat("legendary", false, None)]).unwrap(),
            "categorias"
        );
        fs::remove_file(base.join(ARQUIVO_CONFIG)).unwrap();
        assert!(obter_em(&base).is_err());
        fs::remove_dir_all(base).unwrap();
    }

    #[test]
    fn seguranca_entrada_ruim_nao_grava_nada() {
        let base = servidor("seguranca");
        let antes = fs::read(base.join(ARQUIVO_CONFIG)).unwrap();
        let zip_antes = fs::read(base.join("datapacks").join(DATAPACK)).unwrap();
        for caminho in maliciosas("caminhos") {
            assert!(salvar_em(&base, &[cat(&caminho, false, None)]).is_err());
        }
        assert!(salvar_em(&base, &[cat("legendary", false, Some("z"))]).is_err());
        assert!(salvar_em(&base, &[cat("shiny", true, Some("c"))]).is_err());
        assert_eq!(fs::read(base.join(ARQUIVO_CONFIG)).unwrap(), antes);
        assert_eq!(
            fs::read(base.join("datapacks").join(DATAPACK)).unwrap(),
            zip_antes
        );
        fs::write(base.join("server.properties"), "level-name=../fora\n").unwrap();
        fs::remove_dir_all(base.join("datapacks")).unwrap();
        assert!(obter_em(&base).is_err());
        fs::remove_dir_all(base).unwrap();
    }

    #[test]
    fn config_grande_demais_ou_nao_texto() {
        let base = servidor("grande");
        fs::write(
            base.join(ARQUIVO_CONFIG),
            vec![b' '; LIMITE_CONFIG_BYTES as usize + 1],
        )
        .unwrap();
        assert_eq!(
            obter_em(&base).unwrap_err(),
            format!("Não foi possível ler {ARQUIVO_CONFIG}.")
        );
        fs::write(base.join(ARQUIVO_CONFIG), [0xff, 0xfe]).unwrap();
        assert!(obter_em(&base).is_err());
        fs::remove_dir_all(base).unwrap();
    }

    #[test]
    fn config_no_limite_e_lida() {
        let base = servidor("limite");
        let antes = obter_em(&base).unwrap();
        let mut config = fs::read_to_string(base.join(ARQUIVO_CONFIG)).unwrap();
        config.push_str(&" ".repeat(LIMITE_CONFIG_BYTES as usize - config.len()));
        fs::write(base.join(ARQUIVO_CONFIG), config).unwrap();
        assert_eq!(obter_em(&base).unwrap(), antes);
        fs::remove_dir_all(base).unwrap();
    }
}
