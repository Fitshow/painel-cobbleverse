//! Comando `status_bluemap` (V): o mapa responde, quais mapas, renderização e endereços.

use std::path::PathBuf;
use std::sync::Arc;
use std::time::Duration;

use tauri::{AppHandle, State};

use crate::comandos::config::{arquivo, obter_em};
use crate::comandos::console::enviar_com;
use crate::comandos::sistema;
use crate::seguranca::nivel;
use crate::servidor::bluemap::{self, Renderizacao, StatusBlueMap, endereco, ler_renderizacao};
use crate::servidor::comando::Comando;
use crate::servidor::processo::Gerenciador;
use crate::servidor::rede;

/// Quanto esperar a resposta do comando `bluemap`.
const ESPERA: Duration = Duration::from_secs(2);

/// Monta o status: `mapas` vem da consulta HTTP; a renderização, do comando `bluemap` se o
/// servidor responder (pelo processo ou pelo RCON). Sem o mod ligado, nada foi consultado.
pub fn montar(
    instalado: bool,
    mapas: Option<Vec<String>>,
    resposta_bluemap: Option<String>,
    radmin: Option<String>,
) -> StatusBlueMap {
    let (renderizacao, tarefas) = resposta_bluemap
        .as_deref()
        .map_or((Renderizacao::Desconhecido, None), ler_renderizacao);
    StatusBlueMap {
        instalado,
        respondendo: mapas.is_some(),
        mapas: mapas.unwrap_or_default(),
        renderizacao,
        tarefas,
        endereco_local: endereco("127.0.0.1"),
        endereco_amigos: radmin.as_deref().map(endereco),
    }
}

/// Status do BlueMap. Acessa só `127.0.0.1:8100`; nenhuma URL vem do front.
#[tauri::command]
pub async fn status_bluemap(
    app: AppHandle,
    gerenciador: State<'_, Arc<Gerenciador>>,
) -> Result<StatusBlueMap, String> {
    nivel::exigir("status_bluemap")?;
    let gerenciador = Arc::clone(&gerenciador);
    tauri::async_runtime::spawn_blocking(move || {
        let pasta = arquivo(&app)
            .ok()
            .map(|a| obter_em(&a).pasta_servidor)
            .filter(|p| !p.trim().is_empty())
            .map(PathBuf::from);
        // Com o mod desligado, o comando `bluemap` só encheria o console de "Unknown command".
        let instalado = pasta.as_deref().is_none_or(bluemap::instalado);
        let (mapas, resposta) = if instalado {
            let resposta = Comando::livre("bluemap")
                .ok()
                .and_then(|c| enviar_com(&gerenciador, &c, pasta.as_deref(), ESPERA).ok());
            (bluemap::consultar(), resposta)
        } else {
            (None, None)
        };
        Ok(montar(instalado, mapas, resposta, rede::descobrir().radmin))
    })
    .await
    .unwrap_or_else(|_| Err("Não foi possível consultar o BlueMap.".into()))
}

/// Abre o BlueMap local (`http://127.0.0.1:8100`) no navegador. O endereço é fixo no Rust.
#[tauri::command]
pub fn abrir_bluemap() -> Result<(), String> {
    nivel::exigir("abrir_bluemap")?;
    sistema::abrir(endereco("127.0.0.1").as_ref())
}

#[cfg(test)]
mod testes {
    use super::*;

    #[test]
    fn monta_o_status_com_e_sem_mapa() {
        let s = montar(
            true,
            Some(vec!["world".into()]),
            Some("Render-Threads are running!\n3 tasks are currently pending.".into()),
            Some("26.10.20.30".into()),
        );
        assert!(s.respondendo);
        assert_eq!(s.renderizacao, Renderizacao::Renderizando);
        assert_eq!(s.tarefas, Some(3));
        assert_eq!(s.endereco_local, "http://127.0.0.1:8100");
        assert_eq!(
            s.endereco_amigos.as_deref(),
            Some("http://26.10.20.30:8100")
        );
        let fora = montar(true, None, None, None);
        assert!(!fora.respondendo);
        assert!(fora.mapas.is_empty());
        assert_eq!(fora.renderizacao, Renderizacao::Desconhecido);
        assert_eq!(fora.endereco_amigos, None);
        assert_eq!(
            serde_json::to_value(&fora).unwrap()["enderecoLocal"],
            "http://127.0.0.1:8100"
        );
        let desligado = montar(false, None, None, None);
        assert!(!desligado.instalado);
        assert_eq!(
            serde_json::to_value(&desligado).unwrap()["instalado"],
            false
        );
    }
}
