//! Catálogo de ids para o autocompletar (itens, biomas e estruturas).

use std::path::PathBuf;
use std::sync::Mutex;

use tauri::{AppHandle, State};

use crate::comandos::config::{arquivo, obter_em};
use crate::seguranca::nivel;
use crate::servidor::catalogo::{Cache, TipoCatalogo};
use crate::servidor::propriedades;

/// Catálogo guardado entre as chamadas.
#[derive(Default)]
pub struct CacheCatalogo(pub Mutex<Cache>);

/// Ids do tipo pedido (`item`, `bioma` ou `estrutura`), em ordem alfabética.
#[tauri::command]
pub async fn catalogo(
    app: AppHandle,
    cache: State<'_, CacheCatalogo>,
    tipo: String,
) -> Result<Vec<String>, String> {
    nivel::exigir("catalogo")?;
    let tipo = TipoCatalogo::de_texto(&tipo)?;
    let pasta = PathBuf::from(obter_em(&arquivo(&app)?).pasta_servidor);
    let mut cache = cache.0.lock().unwrap_or_else(|e| e.into_inner());
    Ok(buscar(&mut cache, &pasta, tipo))
}

/// Lê o `level-name` do `server.properties` e consulta o cache.
pub fn buscar(cache: &mut Cache, pasta: &std::path::Path, tipo: TipoCatalogo) -> Vec<String> {
    let mundo = propriedades::ler_da_pasta(pasta)
        .ok()
        .and_then(|p| p.get("level-name").cloned())
        .filter(|m| !m.is_empty())
        .unwrap_or_else(|| "world".into());
    cache.obter(pasta, &mundo, tipo)
}

#[cfg(test)]
mod testes {
    use super::*;
    use crate::servidor::catalogo::testes::zip_de_teste;
    use std::fs;

    #[test]
    fn usa_o_level_name_do_server_properties() {
        let base = std::env::temp_dir().join(format!("painel-cmd-catalogo-{}", std::process::id()));
        let _ = fs::remove_dir_all(&base);
        fs::create_dir_all(base.join("Mundo1/datapacks")).unwrap();
        fs::write(base.join("server.properties"), "level-name=Mundo1\n").unwrap();
        fs::write(
            base.join("Mundo1/datapacks/p.zip"),
            zip_de_teste(&["data/p/worldgen/structure/torre.json"]),
        )
        .unwrap();
        let mut cache = Cache::default();
        assert_eq!(
            buscar(&mut cache, &base, TipoCatalogo::Estrutura),
            ["p:torre"]
        );
        fs::remove_dir_all(base).unwrap();
    }

    #[test]
    fn pasta_inexistente_da_lista_vazia() {
        let mut cache = Cache::default();
        assert!(
            buscar(
                &mut cache,
                std::path::Path::new("/nao/existe"),
                TipoCatalogo::Item
            )
            .is_empty()
        );
    }
}
