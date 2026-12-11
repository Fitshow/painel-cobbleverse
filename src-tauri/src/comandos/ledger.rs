//! Comando `buscar_ledger` (O): busca do Ledger por área ou jogador, num período.

use std::path::{Path, PathBuf};
use std::sync::Arc;
use std::time::Duration;

use serde::Serialize;
use tauri::{AppHandle, State};

use crate::comandos::config::{arquivo, obter_em};
use crate::comandos::console::enviar_com;
use crate::comandos::historico::registrar;
use crate::seguranca::nivel;
use crate::servidor::ledger::{AcaoLedger, FiltroLedger, ler_resultado, montar};
use crate::servidor::processo::Gerenciador;

/// A busca do Ledger consulta o banco do mod; pode levar alguns segundos.
const ESPERA: Duration = Duration::from_secs(10);

/// Comando enviado e linhas da resposta, como texto.
#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
pub struct ResultadoLedger {
    pub comando: String,
    pub linhas: Vec<String>,
}

pub fn buscar_em(
    gerenciador: &Gerenciador,
    pasta: Option<&Path>,
    filtro: &FiltroLedger,
    horas: u32,
    acoes: &[AcaoLedger],
) -> Result<ResultadoLedger, String> {
    let comando = montar(filtro, horas, acoes)?;
    let resposta = enviar_com(gerenciador, &comando, pasta, ESPERA)?;
    Ok(ResultadoLedger {
        comando: comando.as_str().to_string(),
        linhas: ler_resultado(&resposta),
    })
}

/// Busca do Ledger; o resultado volta como linhas de texto, sem formatação.
#[tauri::command]
pub async fn buscar_ledger(
    app: AppHandle,
    gerenciador: State<'_, Arc<Gerenciador>>,
    filtro: FiltroLedger,
    horas: u32,
    acoes: Vec<AcaoLedger>,
) -> Result<ResultadoLedger, String> {
    nivel::exigir("buscar_ledger")?;
    let pasta = arquivo(&app)
        .ok()
        .map(|a| obter_em(&a).pasta_servidor)
        .filter(|p| !p.trim().is_empty())
        .map(PathBuf::from);
    let gerenciador = Arc::clone(&gerenciador);
    let detalhe = match &filtro {
        FiltroLedger::Jogador { nome } => nome.clone(),
        FiltroLedger::Area { raio, .. } => format!("área, raio {raio}"),
    };
    let resultado = tauri::async_runtime::spawn_blocking(move || {
        buscar_em(&gerenciador, pasta.as_deref(), &filtro, horas, &acoes)
    })
    .await
    .unwrap_or_else(|_| Err("Não foi possível buscar no Ledger.".into()));
    registrar("buscar_ledger", &resultado, &detalhe);
    resultado
}

#[cfg(test)]
mod testes {
    use super::*;
    use crate::servidor::processo::{Estado, Ouvinte};

    struct Mudo;
    impl Ouvinte for Mudo {
        fn estado(&self, _: Estado) {}
    }

    #[test]
    fn parametro_invalido_nao_envia() {
        let g = Gerenciador::novo(Box::new(Mudo));
        let filtro = FiltroLedger::Jogador { nome: "a b".into() };
        assert!(buscar_em(&g, None, &filtro, 24, &[]).is_err());
        let filtro = FiltroLedger::Jogador {
            nome: "Fitshow".into(),
        };
        assert!(
            buscar_em(&g, None, &filtro, 24, &[])
                .unwrap_err()
                .contains("RCON")
        );
    }

    #[cfg(unix)]
    #[test]
    fn busca_com_servidor_falso() {
        use std::fs;
        use std::os::unix::fs::PermissionsExt;
        use std::process::{Command, Stdio};

        let pasta = std::env::temp_dir().join(format!("painel-ledger-{}", std::process::id()));
        let _ = fs::remove_dir_all(&pasta);
        fs::create_dir_all(&pasta).unwrap();
        let script = pasta.join("java-falso");
        fs::write(
            &script,
            "#!/bin/sh\necho '[20:10:00] [Server thread/INFO]: Done (1s)! For help, type \"help\"'\nwhile read l; do\n  [ \"$l\" = stop ] && exit 0\n  echo '[20:12:00] [Server thread/INFO]: §6----- Ledger -----'\n  echo '[20:12:00] [Server thread/INFO]: §f5m §bFitshow §cbroke §fminecraft:stone'\ndone\n",
        )
        .unwrap();
        fs::set_permissions(&script, fs::Permissions::from_mode(0o755)).unwrap();
        for _ in 0..100 {
            if Command::new(&script)
                .stdin(Stdio::null())
                .stdout(Stdio::null())
                .status()
                .is_ok()
            {
                break;
            }
            std::thread::sleep(Duration::from_millis(20));
        }
        let g = Gerenciador::novo(Box::new(Mudo));
        g.iniciar(&script, &[], &pasta, false).unwrap();
        assert!(g.aguardar_fora_de(Estado::Iniciando, Duration::from_secs(5)));
        let r = buscar_em(
            &g,
            Some(&pasta),
            &FiltroLedger::Jogador {
                nome: "Fitshow".into(),
            },
            24,
            &[AcaoLedger::QuebrouBloco],
        )
        .unwrap();
        assert_eq!(
            r.comando,
            "ledger search source:Fitshow action:block-break after:24h"
        );
        assert_eq!(
            r.linhas,
            ["----- Ledger -----", "5m Fitshow broke minecraft:stone"]
        );
        assert_eq!(g.parar(Duration::from_secs(5)), Ok(true));
        fs::remove_dir_all(&pasta).unwrap();
    }
}
