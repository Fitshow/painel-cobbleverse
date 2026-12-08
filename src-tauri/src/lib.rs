mod servidor;

use std::collections::BTreeMap;
use std::path::PathBuf;

/// Lê o `server.properties` da pasta do servidor.
#[tauri::command]
fn ler_propriedades(pasta: String) -> Result<BTreeMap<String, String>, String> {
    servidor::propriedades::ler_da_pasta(&PathBuf::from(pasta))
}

/// Valida e normaliza um comando de console antes do envio.
#[tauri::command]
fn validar_comando(comando: String) -> Result<String, String> {
    servidor::comando::normalizar(&comando)
}

/// Reconhece um evento (entrada, saída, servidor pronto/parando) numa linha do console.
#[tauri::command]
fn interpretar_linha_log(linha: String) -> Option<servidor::log::Evento> {
    servidor::log::interpretar(&linha)
}

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    tauri::Builder::default()
        .setup(|app| {
            if cfg!(debug_assertions) {
                app.handle().plugin(
                    tauri_plugin_log::Builder::default()
                        .level(log::LevelFilter::Info)
                        .build(),
                )?;
            }
            Ok(())
        })
        .invoke_handler(tauri::generate_handler![
            ler_propriedades,
            validar_comando,
            interpretar_linha_log
        ])
        .run(tauri::generate_context!())
        .expect("erro ao iniciar o Painel COBBLEVERSE");
}
