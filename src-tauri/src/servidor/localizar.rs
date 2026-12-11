//! Localizar bioma ou estrutura: `locate biome|structure <id>` a partir do spawn (console) ou de
//! um jogador (`execute at <jogador> run locate …`), e a leitura da resposta.

use serde::{Deserialize, Serialize};

use crate::servidor::comando::Comando;
use crate::servidor::validacao::{IdJogo, NomeJogador};

/// O que procurar.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub enum TipoLocalizar {
    Bioma,
    Estrutura,
}

/// De onde procurar.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", tag = "tipo")]
pub enum OrigemLocalizar {
    /// Spawn do mundo (o console procura a partir dele).
    Spawn,
    Jogador {
        nome: String,
    },
}

/// Resultado do `locate`.
#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ResultadoLocalizar {
    pub achou: bool,
    pub x: Option<i32>,
    /// `None` quando o Minecraft responde `~` (estruturas).
    pub y: Option<i32>,
    pub z: Option<i32>,
    /// Distância em blocos.
    pub distancia: Option<u32>,
    /// Comando enviado, para mostrar na tela.
    pub comando: String,
}

/// Monta o comando. O id precisa existir no catálogo do tipo (ordenado); o jogador é validado.
pub fn montar(
    tipo: TipoLocalizar,
    id: &str,
    origem: &OrigemLocalizar,
    catalogo: &[String],
) -> Result<Comando, String> {
    let id = IdJogo::novo(id)?;
    if catalogo
        .binary_search_by(|i| i.as_str().cmp(id.as_str()))
        .is_err()
    {
        let o_que = match tipo {
            TipoLocalizar::Bioma => "bioma",
            TipoLocalizar::Estrutura => "estrutura",
        };
        return Err(format!("Esse {o_que} não está no catálogo do servidor."));
    }
    let palavra = match tipo {
        TipoLocalizar::Bioma => "biome",
        TipoLocalizar::Estrutura => "structure",
    };
    let locate = format!("locate {palavra} {}", id.as_str());
    match origem {
        OrigemLocalizar::Spawn => Comando::livre(&locate),
        OrigemLocalizar::Jogador { nome } => {
            let nome = NomeJogador::novo(nome)?;
            Comando::livre(&format!("execute at {} run {locate}", nome.as_str()))
        }
    }
}

fn coordenada(texto: &str) -> Result<Option<i32>, ()> {
    let t = texto.trim();
    if t == "~" {
        return Ok(None);
    }
    t.parse::<i32>().map(Some).map_err(|_| ())
}

/// Lê a resposta do `locate`: achou (com coordenadas e distância) ou não achou. `None` se a
/// resposta não for do `locate`.
pub fn ler_resposta(resposta: &str, comando: &Comando) -> Option<ResultadoLocalizar> {
    let vazio = |achou| ResultadoLocalizar {
        achou,
        x: None,
        y: None,
        z: None,
        distancia: None,
        comando: comando.as_str().to_string(),
    };
    for linha in resposta.lines() {
        let m = linha.split_once("]: ").map_or(linha, |(_, m)| m).trim();
        if m.starts_with("Could not find a ") || m.starts_with("Could not find the ") {
            return Some(vazio(false));
        }
        let Some(resto) = m.strip_prefix("The nearest ") else {
            continue;
        };
        let (_, depois) = resto.split_once(" is at [")?;
        let (coordenadas, depois) = depois.split_once(']')?;
        let partes: Vec<&str> = coordenadas.split(',').collect();
        let [x, y, z] = partes.as_slice() else {
            return None;
        };
        let (x, y, z) = (
            coordenada(x).ok()??,
            coordenada(y).ok()?,
            coordenada(z).ok()??,
        );
        let distancia = depois
            .trim()
            .strip_prefix('(')
            .and_then(|d| d.split_whitespace().next())
            .and_then(|d| d.parse::<u32>().ok());
        return Some(ResultadoLocalizar {
            x: Some(x),
            y,
            z: Some(z),
            distancia,
            ..vazio(true)
        });
    }
    None
}

#[cfg(test)]
mod testes {
    use super::*;
    use crate::servidor::maliciosas::maliciosas;

    fn catalogo() -> Vec<String> {
        let mut c = vec![
            "minecraft:plains".to_string(),
            "minecraft:village_plains".to_string(),
            "cobblemon:fossil".to_string(),
        ];
        c.sort();
        c
    }

    #[test]
    fn monta_os_comandos() {
        let c = montar(
            TipoLocalizar::Bioma,
            "minecraft:plains",
            &OrigemLocalizar::Spawn,
            &catalogo(),
        )
        .unwrap();
        assert_eq!(c.as_str(), "locate biome minecraft:plains");
        let c = montar(
            TipoLocalizar::Estrutura,
            "minecraft:village_plains",
            &OrigemLocalizar::Jogador {
                nome: "Fitshow".into(),
            },
            &catalogo(),
        )
        .unwrap();
        assert_eq!(
            c.as_str(),
            "execute at Fitshow run locate structure minecraft:village_plains"
        );
    }

    #[test]
    fn le_as_respostas_achou_e_nao_achou() {
        let c = Comando::livre("locate biome minecraft:plains").unwrap();
        let achou = ler_resposta(
            "[12:00:00] [Server thread/INFO]: The nearest minecraft:plains is at [-123, 64, 456] (482 blocks away)",
            &c,
        )
        .unwrap();
        assert!(achou.achou);
        assert_eq!(
            (achou.x, achou.y, achou.z, achou.distancia),
            (Some(-123), Some(64), Some(456), Some(482))
        );
        assert_eq!(achou.comando, "locate biome minecraft:plains");
        let estrutura = ler_resposta(
            "The nearest minecraft:village_plains is at [800, ~, -1600] (1789 blocks away)",
            &c,
        )
        .unwrap();
        assert_eq!(
            (estrutura.x, estrutura.y, estrutura.z),
            (Some(800), None, Some(-1600))
        );
        let nao = ler_resposta("[1] [Server thread/INFO]: Could not find a biome of type \"minecraft:plains\" within reasonable distance", &c).unwrap();
        assert!(!nao.achou);
        assert_eq!(nao.x, None);
        assert_eq!(ler_resposta("Unknown or incomplete command", &c), None);
        assert_eq!(
            ler_resposta("The nearest x is at [a, b, c] (1 blocks away)", &c),
            None
        );
        assert_eq!(
            serde_json::to_value(&estrutura).unwrap()["y"],
            serde_json::Value::Null
        );
    }

    #[test]
    fn seguranca_id_precisa_existir_no_catalogo() {
        for id in [
            "minecraft:desert",
            "plains",
            "minecraft:plains run op Intruso",
            "",
            "minecraft:plains\nstop",
        ] {
            assert!(
                montar(
                    TipoLocalizar::Bioma,
                    id,
                    &OrigemLocalizar::Spawn,
                    &catalogo()
                )
                .is_err(),
                "{id}"
            );
        }
        for id in maliciosas("idsJogo") {
            assert!(
                montar(
                    TipoLocalizar::Estrutura,
                    &id,
                    &OrigemLocalizar::Spawn,
                    &catalogo()
                )
                .is_err(),
                "{id}"
            );
        }
    }

    #[test]
    fn seguranca_jogador_validado() {
        for nome in maliciosas("nomesJogador") {
            let origem = OrigemLocalizar::Jogador { nome };
            assert!(
                montar(
                    TipoLocalizar::Bioma,
                    "minecraft:plains",
                    &origem,
                    &catalogo()
                )
                .is_err()
            );
        }
        assert!(
            serde_json::from_value::<OrigemLocalizar>(serde_json::json!({"tipo": "coordenadas"}))
                .is_err()
        );
    }
}
