//! Teleportar, dar item e mudar o modo de jogo. Teleportar e dar item têm uma prévia (V) que
//! devolve o comando exato que o modal mostra, e o envio (A) monta o mesmo comando pelo mesmo
//! caminho. O modo de jogo vai direto, pelos botões da lista online.

use std::path::{Path, PathBuf};
use std::sync::Arc;

use serde::{Deserialize, Serialize};
use tauri::{AppHandle, State};

use crate::comandos::catalogo::{CacheCatalogo, buscar};
use crate::comandos::config::{arquivo, obter_em};
use crate::comandos::console::{ESPERA_RESPOSTA, enviar_com};
use crate::comandos::historico::registrar;
use crate::seguranca::nivel;
use crate::servidor::catalogo::{Cache, TipoCatalogo};
use crate::servidor::comando::{
    Comando, Coordenadas, ModoJogo, gamemode, give, tp_para_coordenadas, tp_para_jogador,
};
use crate::servidor::itens::{ESPACOS_INVENTARIO, espacos, tamanho_pilha};
use crate::servidor::processo::Gerenciador;
use crate::servidor::validacao::{IdJogo, NomeJogador};

/// Para onde teleportar: até outro jogador ou para coordenadas.
#[derive(Debug, Clone, PartialEq, Eq, Deserialize)]
#[serde(rename_all = "camelCase", tag = "tipo")]
pub enum Destino {
    Jogador { nome: String },
    Coordenadas { x: i32, y: i32, z: i32 },
}

/// Modo de jogo como o front manda; qualquer outro texto é recusado na leitura do JSON.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Deserialize)]
#[serde(rename_all = "lowercase")]
pub enum Modo {
    Aventura,
    Criativo,
    Sobrevivencia,
    Espectador,
}

impl From<Modo> for ModoJogo {
    fn from(modo: Modo) -> Self {
        match modo {
            Modo::Aventura => Self::Aventura,
            Modo::Criativo => Self::Criativo,
            Modo::Sobrevivencia => Self::Sobrevivencia,
            Modo::Espectador => Self::Espectador,
        }
    }
}

/// O que o modal mostra antes de enviar.
#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Previa {
    pub comando: String,
    /// Só no dar item: tamanho da pilha e espaços que a quantidade ocupa.
    pub pilha: Option<u32>,
    pub espacos: Option<u32>,
    /// Mais espaços que o inventário tem: o que sobrar cai no chão.
    pub passa_do_inventario: bool,
}

pub fn montar_teleporte(jogador: &str, destino: &Destino) -> Result<Comando, String> {
    let jogador = NomeJogador::novo(jogador)?;
    match destino {
        Destino::Jogador { nome } => tp_para_jogador(&jogador, &NomeJogador::novo(nome)?),
        Destino::Coordenadas { x, y, z } => tp_para_coordenadas(
            &jogador,
            Coordenadas {
                x: *x,
                y: *y,
                z: *z,
            },
        ),
    }
}

pub fn montar_modo_jogo(jogador: &str, modo: Modo) -> Result<Comando, String> {
    gamemode(modo.into(), &NomeJogador::novo(jogador)?)
}

/// Monta o `give` só com item que está no catálogo de itens.
pub fn montar_dar_item(
    jogador: &str,
    item: &str,
    quantidade: u32,
    catalogo_itens: &[String],
) -> Result<(Comando, Previa), String> {
    let jogador = NomeJogador::novo(jogador)?;
    let item = IdJogo::novo(item)?;
    if catalogo_itens
        .binary_search_by(|i| i.as_str().cmp(item.as_str()))
        .is_err()
    {
        return Err("Esse item não está no catálogo do servidor.".into());
    }
    let comando = give(&jogador, &item, quantidade)?;
    let pilha = tamanho_pilha(item.as_str());
    let ocupa = espacos(quantidade, pilha);
    let previa = Previa {
        comando: comando.as_str().to_string(),
        pilha: Some(pilha),
        espacos: Some(ocupa),
        passa_do_inventario: ocupa > ESPACOS_INVENTARIO,
    };
    Ok((comando, previa))
}

fn so_comando(comando: &Comando) -> Previa {
    Previa {
        comando: comando.as_str().to_string(),
        pilha: None,
        espacos: None,
        passa_do_inventario: false,
    }
}

fn pasta(app: &AppHandle) -> Result<PathBuf, String> {
    Ok(PathBuf::from(obter_em(&arquivo(app)?).pasta_servidor))
}

fn itens(app: &AppHandle, cache: &CacheCatalogo) -> Result<Vec<String>, String> {
    let pasta = pasta(app)?;
    let mut cache: std::sync::MutexGuard<'_, Cache> =
        cache.0.lock().unwrap_or_else(|e| e.into_inner());
    Ok(buscar(&mut cache, &pasta, TipoCatalogo::Item))
}

async fn enviar_e_registrar(
    nome: &'static str,
    app: &AppHandle,
    gerenciador: &Arc<Gerenciador>,
    comando: Result<Comando, String>,
) -> Result<String, String> {
    let comando = match comando {
        Ok(c) => c,
        Err(erro) => {
            let resultado = Err(erro);
            registrar::<()>(nome, &resultado, "pedido recusado");
            return resultado.map(|()| String::new());
        }
    };
    let pasta = pasta(app).ok();
    let texto = comando.as_str().to_string();
    let gerenciador = Arc::clone(gerenciador);
    let resultado = tauri::async_runtime::spawn_blocking(move || {
        enviar_com(
            &gerenciador,
            &comando,
            pasta.as_deref().map(Path::new),
            ESPERA_RESPOSTA,
        )
    })
    .await
    .map_err(|_| String::from("Não foi possível enviar o comando."))
    .and_then(|r| r);
    registrar(nome, &resultado, &texto);
    resultado
}

/// Comando que o modal Teleportar mostra.
#[tauri::command]
pub fn previa_teleporte(jogador: String, destino: Destino) -> Result<Previa, String> {
    nivel::exigir("previa_teleporte")?;
    montar_teleporte(&jogador, &destino).map(|c| so_comando(&c))
}

/// Teleporta um jogador até outro ou para coordenadas.
#[tauri::command]
pub async fn teleportar(
    app: AppHandle,
    gerenciador: State<'_, Arc<Gerenciador>>,
    jogador: String,
    destino: Destino,
) -> Result<String, String> {
    nivel::exigir("teleportar")?;
    let comando = montar_teleporte(&jogador, &destino);
    enviar_e_registrar("teleportar", &app, &gerenciador, comando).await
}

/// Comando, pilha e espaços que o modal Dar item mostra.
#[tauri::command]
pub fn previa_dar_item(
    app: AppHandle,
    cache: State<'_, CacheCatalogo>,
    jogador: String,
    item: String,
    quantidade: u32,
) -> Result<Previa, String> {
    nivel::exigir("previa_dar_item")?;
    let itens = itens(&app, &cache)?;
    montar_dar_item(&jogador, &item, quantidade, &itens).map(|(_, p)| p)
}

/// Dá um item do catálogo a um jogador.
#[tauri::command]
pub async fn dar_item(
    app: AppHandle,
    gerenciador: State<'_, Arc<Gerenciador>>,
    cache: State<'_, CacheCatalogo>,
    jogador: String,
    item: String,
    quantidade: u32,
) -> Result<String, String> {
    nivel::exigir("dar_item")?;
    let comando = itens(&app, &cache)
        .and_then(|itens| montar_dar_item(&jogador, &item, quantidade, &itens))
        .map(|(c, _)| c);
    enviar_e_registrar("dar_item", &app, &gerenciador, comando).await
}

/// Muda o modo de jogo de um jogador online pelo console.
#[tauri::command]
pub async fn definir_modo_jogo(
    app: AppHandle,
    gerenciador: State<'_, Arc<Gerenciador>>,
    jogador: String,
    modo: Modo,
) -> Result<String, String> {
    nivel::exigir("definir_modo_jogo")?;
    let comando = montar_modo_jogo(&jogador, modo);
    enviar_e_registrar("definir_modo_jogo", &app, &gerenciador, comando).await
}

#[cfg(test)]
mod testes {
    use super::*;
    use crate::servidor::comando::{ALTURA_MAXIMA, ALTURA_MINIMA, LIMITE_HORIZONTAL};

    fn catalogo() -> Vec<String> {
        let mut c: Vec<String> = [
            "minecraft:shears",
            "minecraft:diamond",
            "cobblemon:poke_ball",
        ]
        .map(String::from)
        .to_vec();
        c.sort();
        c
    }

    #[test]
    fn monta_os_teleportes() {
        let ate = Destino::Jogador {
            nome: "Fulano1".into(),
        };
        assert_eq!(
            montar_teleporte("Visitante", &ate).unwrap().as_str(),
            "tp Visitante Fulano1"
        );
        let coords = Destino::Coordenadas {
            x: -120,
            y: 64,
            z: 3500,
        };
        assert_eq!(
            montar_teleporte("Visitante", &coords).unwrap().as_str(),
            "tp Visitante -120 64 3500"
        );
    }

    #[test]
    fn coordenadas_dentro_do_mundo() {
        let em = |x, y, z| montar_teleporte("Fulano1", &Destino::Coordenadas { x, y, z });
        assert!(em(LIMITE_HORIZONTAL, ALTURA_MAXIMA, -LIMITE_HORIZONTAL).is_ok());
        assert!(em(0, ALTURA_MINIMA, 0).is_ok());
        assert_eq!(
            (LIMITE_HORIZONTAL, ALTURA_MINIMA, ALTURA_MAXIMA),
            (30_000_000, -64, 320)
        );
        assert!(em(LIMITE_HORIZONTAL + 1, 64, 0).is_err());
        assert!(em(0, 64, -LIMITE_HORIZONTAL - 1).is_err());
        assert!(em(0, ALTURA_MINIMA - 1, 0).is_err());
        assert!(em(0, ALTURA_MAXIMA + 1, 0).is_err());
        assert!(em(i32::MIN, 64, 0).is_err());
    }

    #[test]
    fn monta_o_give_com_pilha_e_espacos() {
        let (comando, previa) =
            montar_dar_item("Visitante", "minecraft:shears", 36, &catalogo()).unwrap();
        assert_eq!(comando.as_str(), "give Visitante minecraft:shears 36");
        assert_eq!(
            previa,
            Previa {
                comando: "give Visitante minecraft:shears 36".into(),
                pilha: Some(1),
                espacos: Some(36),
                passa_do_inventario: false,
            }
        );
        let (_, muitas) =
            montar_dar_item("Visitante", "minecraft:shears", 37, &catalogo()).unwrap();
        assert!(muitas.passa_do_inventario);
        let (_, bolas) =
            montar_dar_item("Fulano1", "cobblemon:poke_ball", 2304, &catalogo()).unwrap();
        assert_eq!((bolas.pilha, bolas.espacos), (Some(64), Some(36)));
        assert!(!bolas.passa_do_inventario);
    }

    #[test]
    fn previa_e_envio_dao_o_mesmo_comando() {
        let (comando, previa) =
            montar_dar_item("Fulano1", "minecraft:diamond", 5, &catalogo()).unwrap();
        assert_eq!(previa.comando, comando.as_str());
        let destino = Destino::Coordenadas { x: 1, y: 2, z: 3 };
        assert_eq!(
            previa_teleporte("Fulano1".into(), destino.clone())
                .unwrap()
                .comando,
            montar_teleporte("Fulano1", &destino).unwrap().as_str()
        );
    }

    #[test]
    fn recusa_item_fora_do_catalogo_quantidade_e_seletores() {
        let c = catalogo();
        let erro = montar_dar_item("Fulano1", "minecraft:command_block", 1, &c).unwrap_err();
        assert!(erro.contains("catálogo"));
        assert!(montar_dar_item("Fulano1", "minecraft:diamond", 0, &c).is_err());
        assert!(montar_dar_item("Fulano1", "minecraft:diamond", 2304, &c).is_ok());
        assert!(montar_dar_item("Fulano1", "minecraft:diamond", 2305, &c).is_err());
        for alvo in [
            "@a",
            "@e",
            "@e[type=player]",
            "@p",
            "Fulano1\nstop",
            "Fit show",
        ] {
            assert!(
                montar_dar_item(alvo, "minecraft:diamond", 1, &c).is_err(),
                "{alvo:?}"
            );
            let ate = Destino::Jogador { nome: alvo.into() };
            assert!(montar_teleporte("Fulano1", &ate).is_err(), "{alvo:?}");
            assert!(montar_teleporte(alvo, &ate).is_err(), "{alvo:?}");
        }
        for item in [
            "minecraft:../x",
            "diamond",
            "minecraft:diamond 64",
            "MINECRAFT:DIAMOND",
        ] {
            assert!(montar_dar_item("Fulano1", item, 1, &c).is_err(), "{item:?}");
        }
    }

    #[test]
    fn monta_os_quatro_modos_de_jogo() {
        for (modo, esperado) in [
            (Modo::Aventura, "gamemode adventure Fulano1"),
            (Modo::Criativo, "gamemode creative Fulano1"),
            (Modo::Sobrevivencia, "gamemode survival Fulano1"),
            (Modo::Espectador, "gamemode spectator Fulano1"),
        ] {
            assert_eq!(
                montar_modo_jogo("Fulano1", modo).unwrap().as_str(),
                esperado
            );
        }
    }

    #[test]
    fn modo_de_jogo_recusa_nomes_maliciosos() {
        use crate::servidor::maliciosas::maliciosas;
        for nome in maliciosas("nomesJogador") {
            assert!(montar_modo_jogo(&nome, Modo::Criativo).is_err(), "{nome:?}");
        }
    }

    #[test]
    fn modo_vem_do_json_do_front_e_recusa_o_resto() {
        for (texto, modo) in [
            ("aventura", Modo::Aventura),
            ("criativo", Modo::Criativo),
            ("sobrevivencia", Modo::Sobrevivencia),
            ("espectador", Modo::Espectador),
        ] {
            assert_eq!(
                serde_json::from_str::<Modo>(&format!("\"{texto}\"")).unwrap(),
                modo
            );
        }
        for invalido in [
            r#""creative""#,
            r#""Criativo""#,
            r#""criativo spectator""#,
            r#""criativo\nstop""#,
            r#""""#,
            "1",
            "null",
            r#"{"modo":"criativo"}"#,
        ] {
            assert!(
                serde_json::from_str::<Modo>(invalido).is_err(),
                "{invalido}"
            );
        }
    }

    #[test]
    fn destino_vem_do_json_do_front() {
        let jogador: Destino =
            serde_json::from_str(r#"{"tipo":"jogador","nome":"Fulano1"}"#).unwrap();
        assert_eq!(
            jogador,
            Destino::Jogador {
                nome: "Fulano1".into()
            }
        );
        let coords: Destino =
            serde_json::from_str(r#"{"tipo":"coordenadas","x":1,"y":-64,"z":3}"#).unwrap();
        assert_eq!(coords, Destino::Coordenadas { x: 1, y: -64, z: 3 });
        assert!(
            serde_json::from_str::<Destino>(r#"{"tipo":"coordenadas","x":1.5,"y":0,"z":0}"#)
                .is_err()
        );
        assert!(serde_json::from_str::<Destino>(r#"{"tipo":"seletor","alvo":"@a"}"#).is_err());
        let json = serde_json::to_value(so_comando(&montar_teleporte("Fulano1", &coords).unwrap()))
            .unwrap();
        assert_eq!(json["passaDoInventario"], false);
    }
}
