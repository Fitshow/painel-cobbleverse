//! Comandos `listar_game_rules` (V) e `salvar_game_rules` (A) do datapack Servidor-Regras.

use std::collections::BTreeMap;
use std::fs;
use std::path::{Path, PathBuf};
use std::sync::Arc;
use std::time::{Duration, SystemTime};

use serde::Serialize;
use tauri::{AppHandle, State};

use crate::comandos::config::{arquivo, obter_em};
use crate::comandos::console::enviar_com;
use crate::comandos::historico::registrar;
use crate::comandos::servidor::mundo_e_porta;
use crate::seguranca::caminho::resolver_dentro;
use crate::seguranca::nivel;
use crate::servidor::comando::Comando;
use crate::servidor::copia::gravar_com_copia;
use crate::servidor::mods::pasta_datapacks;
use crate::servidor::processo::{Estado, Gerenciador, ja_rodando};
use crate::servidor::regras::{
    DATAPACK, GameRule, LIMITE_ZIP_BYTES, ValorRegra, aplicar_mcfunction, ler_mcfunction,
    mcfunction_do_zip, refazer_zip,
};

/// Quanto esperar a resposta do `reload`.
const ESPERA_RELOAD: Duration = Duration::from_secs(10);

/// O que mudou e se o servidor recarregou os datapacks.
#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ResultadoGameRules {
    pub alteradas: Vec<String>,
    /// `reload` enviado com o servidor ligado; desligado, vale no próximo início.
    pub recarregado: bool,
}

fn base(app: &AppHandle) -> Result<PathBuf, String> {
    let config = obter_em(&arquivo(app)?);
    if config.pasta_servidor.trim().is_empty() {
        return Err("Configure a pasta do servidor primeiro.".into());
    }
    Ok(PathBuf::from(config.pasta_servidor))
}

/// Caminho relativo do datapack, na pasta de datapacks que o servidor usa.
fn relativo_datapack(base: &Path) -> Result<String, String> {
    let (mundo, _) = mundo_e_porta(base);
    if mundo.contains(['/', '\\']) {
        return Err("O nome do mundo no server.properties é inválido.".into());
    }
    Ok(format!("{}/{DATAPACK}", pasta_datapacks(base, &mundo)))
}

fn ler_zip(base: &Path, relativo: &str) -> Result<Vec<u8>, String> {
    let caminho = resolver_dentro(base, relativo)?;
    let erro = || String::from("O datapack Servidor-Regras não foi encontrado no servidor.");
    let meta = caminho.symlink_metadata().map_err(|_| erro())?;
    if !meta.is_file() {
        return Err(erro());
    }
    if meta.len() > LIMITE_ZIP_BYTES {
        return Err("O datapack Servidor-Regras é grande demais.".into());
    }
    fs::read(caminho).map_err(|_| erro())
}

/// As game rules do datapack, na ordem do arquivo.
pub fn listar_em(base: &Path) -> Result<Vec<GameRule>, String> {
    let relativo = relativo_datapack(base)?;
    Ok(ler_mcfunction(&mcfunction_do_zip(&ler_zip(
        base, &relativo,
    )?)?))
}

/// Grava as mudanças no datapack (com cópia antes) e, com o servidor ligado, roda `reload`.
pub fn salvar_em(
    base: &Path,
    gerenciador: &Gerenciador,
    mudancas: &BTreeMap<String, ValorRegra>,
) -> Result<ResultadoGameRules, String> {
    let relativo = relativo_datapack(base)?;
    let zip = ler_zip(base, &relativo)?;
    let (texto, alteradas) = aplicar_mcfunction(&mcfunction_do_zip(&zip)?, mudancas)?;
    if alteradas.is_empty() {
        return Ok(ResultadoGameRules {
            alteradas,
            recarregado: false,
        });
    }
    let novo = refazer_zip(&zip, &texto)?;
    gravar_com_copia(base, &relativo, &novo, SystemTime::now())?;
    let (mundo, porta) = mundo_e_porta(base);
    let ligado = (gerenciador.tem_processo() && gerenciador.estado() == Estado::Online)
        || ja_rodando(base, &mundo, porta);
    let recarregado = ligado
        && Comando::livre("reload")
            .and_then(|c| enviar_com(gerenciador, &c, Some(base), ESPERA_RELOAD))
            .is_ok();
    Ok(ResultadoGameRules {
        alteradas,
        recarregado,
    })
}

/// As game rules do datapack Servidor-Regras.
#[tauri::command]
pub fn listar_game_rules(app: AppHandle) -> Result<Vec<GameRule>, String> {
    nivel::exigir("listar_game_rules")?;
    listar_em(&base(&app)?)
}

/// Grava as game rules (nível A): só as que já estão no datapack, com valor do mesmo tipo.
#[tauri::command]
pub async fn salvar_game_rules(
    app: AppHandle,
    gerenciador: State<'_, Arc<Gerenciador>>,
    mudancas: BTreeMap<String, ValorRegra>,
) -> Result<ResultadoGameRules, String> {
    nivel::exigir("salvar_game_rules")?;
    let gerenciador = Arc::clone(&gerenciador);
    let resultado = tauri::async_runtime::spawn_blocking(move || {
        salvar_em(&base(&app)?, &gerenciador, &mudancas)
    })
    .await
    .unwrap_or_else(|_| Err("Não foi possível salvar as game rules.".into()));
    let detalhe = resultado
        .as_ref()
        .map(|r| r.alteradas.join(", "))
        .unwrap_or_default();
    registrar("salvar_game_rules", &resultado, &detalhe);
    resultado
}

#[cfg(test)]
mod testes {
    use super::*;
    use std::io::{Cursor, Write};
    use zip::ZipWriter;
    use zip::write::SimpleFileOptions;

    use crate::servidor::processo::Ouvinte;

    struct Mudo;
    impl Ouvinte for Mudo {
        fn estado(&self, _: Estado) {}
    }

    const REGRAS: &str = "gamerule keepInventory true\ngamerule doMobSpawning false\n";

    fn servidor(nome: &str) -> PathBuf {
        let p = std::env::temp_dir().join(format!("painel-regras-{nome}-{}", std::process::id()));
        let _ = fs::remove_dir_all(&p);
        fs::create_dir_all(p.join("world/datapacks")).unwrap();
        fs::write(
            p.join("server.properties"),
            "server-port=0\nlevel-name=world\n",
        )
        .unwrap();
        let mut z = ZipWriter::new(Cursor::new(Vec::new()));
        z.start_file("pack.mcmeta", SimpleFileOptions::default())
            .unwrap();
        z.write_all(b"{}").unwrap();
        z.start_file(
            "data/servidor/function/regras.mcfunction",
            SimpleFileOptions::default(),
        )
        .unwrap();
        z.write_all(REGRAS.as_bytes()).unwrap();
        fs::write(
            p.join("world/datapacks").join(DATAPACK),
            z.finish().unwrap().into_inner(),
        )
        .unwrap();
        p
    }

    fn mapa(pares: &[(&str, ValorRegra)]) -> BTreeMap<String, ValorRegra> {
        pares.iter().map(|(n, v)| (n.to_string(), *v)).collect()
    }

    #[test]
    fn lista_e_grava_com_copia_sem_reload_com_servidor_desligado() {
        let base = servidor("grava");
        assert_eq!(listar_em(&base).unwrap().len(), 2);
        let g = Gerenciador::novo(Box::new(Mudo));
        let r = salvar_em(
            &base,
            &g,
            &mapa(&[("doMobSpawning", ValorRegra::Booleano(true))]),
        )
        .unwrap();
        assert_eq!(r.alteradas, ["doMobSpawning"]);
        assert!(!r.recarregado);
        let regras = listar_em(&base).unwrap();
        assert_eq!(regras[1].valor, ValorRegra::Booleano(true));
        assert!(base.join("backups/painel").is_dir());
        let nada = salvar_em(
            &base,
            &g,
            &mapa(&[("doMobSpawning", ValorRegra::Booleano(true))]),
        )
        .unwrap();
        assert!(nada.alteradas.is_empty());
        fs::remove_dir_all(base).unwrap();
    }

    #[test]
    fn usa_a_pasta_datapacks_da_raiz_se_existir() {
        let base = servidor("raiz");
        fs::create_dir_all(base.join("datapacks")).unwrap();
        fs::rename(
            base.join("world/datapacks").join(DATAPACK),
            base.join("datapacks").join(DATAPACK),
        )
        .unwrap();
        let g = Gerenciador::novo(Box::new(Mudo));
        salvar_em(
            &base,
            &g,
            &mapa(&[("doMobSpawning", ValorRegra::Booleano(true))]),
        )
        .unwrap();
        assert_eq!(
            listar_em(&base).unwrap()[1].valor,
            ValorRegra::Booleano(true)
        );
        assert!(!base.join("world/datapacks").join(DATAPACK).exists());
        fs::remove_dir_all(base).unwrap();
    }

    #[test]
    fn sem_datapack_e_erro_claro() {
        let base = servidor("sem");
        fs::remove_file(base.join("world/datapacks").join(DATAPACK)).unwrap();
        assert!(listar_em(&base).unwrap_err().contains("não foi encontrado"));
        fs::write(base.join("server.properties"), "level-name=../fora\n").unwrap();
        assert!(listar_em(&base).is_err());
        fs::remove_dir_all(base).unwrap();
    }

    #[test]
    fn datapack_no_limite_e_lido_e_um_byte_a_mais_e_grande_demais() {
        let base = servidor("limite");
        let caminho = base.join("world/datapacks").join(DATAPACK);
        fs::write(&caminho, vec![0u8; LIMITE_ZIP_BYTES as usize]).unwrap();
        let erro = listar_em(&base).unwrap_err();
        assert!(!erro.contains("grande demais"), "{erro}");
        fs::write(&caminho, vec![0u8; LIMITE_ZIP_BYTES as usize + 1]).unwrap();
        assert_eq!(
            listar_em(&base).unwrap_err(),
            "O datapack Servidor-Regras é grande demais."
        );
        fs::remove_dir_all(base).unwrap();
    }

    #[test]
    fn seguranca_regra_desconhecida_nao_grava_nada() {
        let base = servidor("seguranca");
        let antes = fs::read(base.join("world/datapacks").join(DATAPACK)).unwrap();
        let g = Gerenciador::novo(Box::new(Mudo));
        for mudanca in [
            mapa(&[("doDaylightCycle", ValorRegra::Booleano(false))]),
            mapa(&[("keepInventory", ValorRegra::Numero(1))]),
            mapa(&[
                ("doMobSpawning", ValorRegra::Booleano(true)),
                ("naoExiste", ValorRegra::Booleano(true)),
            ]),
        ] {
            assert!(salvar_em(&base, &g, &mudanca).is_err());
        }
        assert_eq!(
            fs::read(base.join("world/datapacks").join(DATAPACK)).unwrap(),
            antes
        );
        assert!(!base.join("backups").exists());
        fs::remove_dir_all(base).unwrap();
    }

    #[cfg(unix)]
    #[test]
    fn com_servidor_ligado_roda_reload() {
        use std::os::unix::fs::PermissionsExt;
        use std::process::{Command, Stdio};

        let base = servidor("reload");
        let script = base.join("java-falso");
        fs::write(
            &script,
            "#!/bin/sh\necho '[20:10:00] [Server thread/INFO]: Done (1s)! For help, type \"help\"'\nwhile read l; do\n  [ \"$l\" = stop ] && exit 0\n  echo \"[20:12:00] [Server thread/INFO]: ok $l\"\ndone\n",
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
        g.iniciar(&script, &[], &base, false).unwrap();
        assert!(g.aguardar_fora_de(Estado::Iniciando, Duration::from_secs(5)));
        let r = salvar_em(
            &base,
            &g,
            &mapa(&[("keepInventory", ValorRegra::Booleano(false))]),
        )
        .unwrap();
        assert!(r.recarregado);
        assert_eq!(g.parar(Duration::from_secs(5)), Ok(true));
        fs::remove_dir_all(base).unwrap();
    }
}
