//! Comando `localizar` (O): `locate biome|structure` a partir do spawn ou de um jogador.

use std::path::PathBuf;
use std::sync::Arc;
use std::time::Duration;

use tauri::{AppHandle, State};

use crate::comandos::catalogo::{CacheCatalogo, buscar};
use crate::comandos::config::{arquivo, obter_em};
use crate::comandos::console::enviar_com;
use crate::comandos::historico::registrar;
use crate::seguranca::nivel;
use crate::servidor::catalogo::TipoCatalogo;
use crate::servidor::localizar::{
    OrigemLocalizar, ResultadoLocalizar, TipoLocalizar, ler_resposta, montar,
};
use crate::servidor::processo::Gerenciador;

/// Procurar estrutura longe pode levar alguns segundos.
const ESPERA: Duration = Duration::from_secs(10);

/// Monta, envia e lê a resposta.
pub fn localizar_em(
    gerenciador: &Gerenciador,
    pasta: Option<&std::path::Path>,
    tipo: TipoLocalizar,
    id: &str,
    origem: &OrigemLocalizar,
    catalogo: &[String],
) -> Result<ResultadoLocalizar, String> {
    let comando = montar(tipo, id, origem, catalogo)?;
    let resposta = enviar_com(gerenciador, &comando, pasta, ESPERA)?;
    ler_resposta(&resposta, &comando)
        .ok_or_else(|| "O servidor não respondeu ao locate a tempo. Veja o console.".into())
}

/// Localiza um bioma ou estrutura do catálogo.
#[tauri::command]
pub async fn localizar(
    app: AppHandle,
    cache: State<'_, CacheCatalogo>,
    gerenciador: State<'_, Arc<Gerenciador>>,
    tipo: TipoLocalizar,
    id: String,
    origem: OrigemLocalizar,
) -> Result<ResultadoLocalizar, String> {
    nivel::exigir("localizar")?;
    let pasta = PathBuf::from(obter_em(&arquivo(&app)?).pasta_servidor);
    let catalogo = {
        let mut cache = cache.0.lock().unwrap_or_else(|e| e.into_inner());
        let tipo_catalogo = match tipo {
            TipoLocalizar::Bioma => TipoCatalogo::Bioma,
            TipoLocalizar::Estrutura => TipoCatalogo::Estrutura,
        };
        buscar(&mut cache, &pasta, tipo_catalogo)
    };
    let gerenciador = Arc::clone(&gerenciador);
    let detalhe = id.clone();
    let resultado = tauri::async_runtime::spawn_blocking(move || {
        localizar_em(&gerenciador, Some(&pasta), tipo, &id, &origem, &catalogo)
    })
    .await
    .unwrap_or_else(|_| Err("Não foi possível localizar.".into()));
    registrar("localizar", &resultado, &detalhe);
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
    fn id_fora_do_catalogo_nao_envia_nada() {
        let g = Gerenciador::novo(Box::new(Mudo));
        let erro = localizar_em(
            &g,
            None,
            TipoLocalizar::Bioma,
            "minecraft:plains",
            &OrigemLocalizar::Spawn,
            &[],
        )
        .unwrap_err();
        assert!(erro.contains("catálogo"));
    }

    #[cfg(unix)]
    #[test]
    fn localiza_com_servidor_falso() {
        use std::fs;
        use std::os::unix::fs::PermissionsExt;
        use std::process::{Command, Stdio};

        let pasta = std::env::temp_dir().join(format!("painel-localizar-{}", std::process::id()));
        let _ = fs::remove_dir_all(&pasta);
        fs::create_dir_all(&pasta).unwrap();
        let script = pasta.join("java-falso");
        fs::write(
            &script,
            "#!/bin/sh\necho '[20:10:00] [Server thread/INFO]: Done (1s)! For help, type \"help\"'\nwhile read l; do\n  [ \"$l\" = stop ] && exit 0\n  case \"$l\" in\n    *biome*) echo '[20:12:00] [Server thread/INFO]: The nearest minecraft:plains is at [-123, 64, 456] (482 blocks away)';;\n    *) echo '[20:12:00] [Server thread/INFO]: Could not find a structure of type \"x\" nearby';;\n  esac\ndone\n",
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
        let catalogo = vec![
            "minecraft:plains".to_string(),
            "minecraft:village".to_string(),
        ];
        let achou = localizar_em(
            &g,
            Some(&pasta),
            TipoLocalizar::Bioma,
            "minecraft:plains",
            &OrigemLocalizar::Spawn,
            &catalogo,
        )
        .unwrap();
        assert_eq!(
            (achou.x, achou.z, achou.distancia),
            (Some(-123), Some(456), Some(482))
        );
        let nao = localizar_em(
            &g,
            Some(&pasta),
            TipoLocalizar::Estrutura,
            "minecraft:village",
            &OrigemLocalizar::Jogador {
                nome: "Fitshow".into(),
            },
            &catalogo,
        )
        .unwrap();
        assert!(!nao.achou);
        assert_eq!(
            nao.comando,
            "execute at Fitshow run locate structure minecraft:village"
        );
        assert_eq!(g.parar(Duration::from_secs(5)), Ok(true));
        fs::remove_dir_all(&pasta).unwrap();
    }
}
