//! Busca do Ledger pelo console: por área (em volta de coordenadas) ou por jogador, num período,
//! com ações opcionais. A resposta volta como linhas de texto, sem formatação.

use serde::{Deserialize, Serialize};

use crate::servidor::comando::{ALTURA_MAXIMA, ALTURA_MINIMA, Comando, LIMITE_HORIZONTAL};
use crate::servidor::validacao::NomeJogador;

pub const RAIO_MAXIMO: u32 = 100;
pub const HORAS_MAXIMAS: u32 = 720;
const LINHAS_MAXIMAS: usize = 200;
const TAMANHO_MAXIMO_LINHA: usize = 300;

/// Onde ou quem procurar.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", tag = "tipo")]
pub enum FiltroLedger {
    /// Em volta de um ponto do Overworld.
    Area {
        x: i32,
        y: i32,
        z: i32,
        raio: u32,
    },
    Jogador {
        nome: String,
    },
}

/// Ações do Ledger que a tela oferece.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub enum AcaoLedger {
    QuebrouBloco,
    ColocouBloco,
    TirouItem,
    PosItem,
    MatouEntidade,
}

impl AcaoLedger {
    fn id(self) -> &'static str {
        match self {
            Self::QuebrouBloco => "block-break",
            Self::ColocouBloco => "block-place",
            Self::TirouItem => "item-remove",
            Self::PosItem => "item-insert",
            Self::MatouEntidade => "entity-kill",
        }
    }
}

/// Monta `ledger search …`. Área: `execute in minecraft:overworld positioned x y z run …` com
/// `range:`; jogador: `source:`. Período: `after:<h>h`.
pub fn montar(filtro: &FiltroLedger, horas: u32, acoes: &[AcaoLedger]) -> Result<Comando, String> {
    if !(1..=HORAS_MAXIMAS).contains(&horas) {
        return Err(format!(
            "O período precisa ficar entre 1 e {HORAS_MAXIMAS} horas."
        ));
    }
    let mut parametros = Vec::new();
    for acao in acoes {
        let p = format!("action:{}", acao.id());
        if !parametros.contains(&p) {
            parametros.push(p);
        }
    }
    parametros.push(format!("after:{horas}h"));
    match filtro {
        FiltroLedger::Area { x, y, z, raio } => {
            let horizontal = -LIMITE_HORIZONTAL..=LIMITE_HORIZONTAL;
            if !horizontal.contains(x)
                || !horizontal.contains(z)
                || !(ALTURA_MINIMA..=ALTURA_MAXIMA).contains(y)
            {
                return Err("As coordenadas estão fora do mundo.".into());
            }
            if !(1..=RAIO_MAXIMO).contains(raio) {
                return Err(format!(
                    "O raio precisa ficar entre 1 e {RAIO_MAXIMO} blocos."
                ));
            }
            parametros.insert(0, format!("range:{raio}"));
            Comando::livre(&format!(
                "execute in minecraft:overworld positioned {x} {y} {z} run ledger search {}",
                parametros.join(" ")
            ))
        }
        FiltroLedger::Jogador { nome } => {
            let nome = NomeJogador::novo(nome)?;
            parametros.insert(0, format!("source:{}", nome.as_str()));
            Comando::livre(&format!("ledger search {}", parametros.join(" ")))
        }
    }
}

/// Tira os códigos de cor `§x` e os caracteres de controle.
fn sem_formatacao(texto: &str) -> String {
    let mut saida = String::with_capacity(texto.len());
    let mut chars = texto.chars();
    while let Some(c) = chars.next() {
        if c == '§' {
            chars.next();
        } else if !c.is_control() {
            saida.push(c);
        }
    }
    saida
}

/// Linhas da resposta como texto: sem cabeçalho do log, sem cor, sem linhas vazias, limitadas.
pub fn ler_resultado(resposta: &str) -> Vec<String> {
    resposta
        .lines()
        .map(|l| sem_formatacao(l.split_once("]: ").map_or(l, |(_, m)| m)))
        .map(|l| l.trim().to_string())
        .filter(|l| !l.is_empty())
        .map(|l| l.chars().take(TAMANHO_MAXIMO_LINHA).collect())
        .take(LINHAS_MAXIMAS)
        .collect()
}

#[cfg(test)]
mod testes {
    use super::*;
    use crate::servidor::maliciosas::maliciosas;

    #[test]
    fn monta_a_busca_por_area_e_por_jogador() {
        let area = montar(
            &FiltroLedger::Area {
                x: -100,
                y: 64,
                z: 200,
                raio: 10,
            },
            24,
            &[
                AcaoLedger::QuebrouBloco,
                AcaoLedger::QuebrouBloco,
                AcaoLedger::ColocouBloco,
            ],
        )
        .unwrap();
        assert_eq!(
            area.as_str(),
            "execute in minecraft:overworld positioned -100 64 200 run ledger search range:10 action:block-break action:block-place after:24h"
        );
        let jogador = montar(
            &FiltroLedger::Jogador {
                nome: "Fitshow".into(),
            },
            1,
            &[],
        )
        .unwrap();
        assert_eq!(jogador.as_str(), "ledger search source:Fitshow after:1h");
    }

    #[test]
    fn le_as_linhas_de_resultado() {
        let resposta = "[12:00:00] [Server thread/INFO]: §6----- Ledger -----\n[12:00:00] [Server thread/INFO]: §f5m §bFitshow §cbroke §fminecraft:stone §7(12, 64, -30)\n\n[12:00:00] [Server thread/INFO]: Page 1/3";
        assert_eq!(
            ler_resultado(resposta),
            [
                "----- Ledger -----",
                "5m Fitshow broke minecraft:stone (12, 64, -30)",
                "Page 1/3"
            ]
        );
        let muitas = "x\n".repeat(500);
        assert_eq!(ler_resultado(&muitas).len(), LINHAS_MAXIMAS);
        assert_eq!(
            ler_resultado(&"a".repeat(1000))[0].chars().count(),
            TAMANHO_MAXIMO_LINHA
        );
    }

    #[test]
    fn seguranca_parametros_validados() {
        let area = |x, y, z, raio| FiltroLedger::Area { x, y, z, raio };
        for filtro in [
            area(30_000_001, 64, 0, 10),
            area(0, 321, 0, 10),
            area(0, -65, 0, 10),
            area(0, 64, 0, 0),
            area(0, 64, 0, 101),
        ] {
            assert!(montar(&filtro, 24, &[]).is_err(), "{filtro:?}");
        }
        for horas in [0, HORAS_MAXIMAS + 1] {
            assert!(
                montar(
                    &FiltroLedger::Jogador {
                        nome: "Fitshow".into()
                    },
                    horas,
                    &[]
                )
                .is_err()
            );
        }
        for nome in maliciosas("nomesJogador") {
            assert!(montar(&FiltroLedger::Jogador { nome }, 24, &[]).is_err());
        }
        assert!(serde_json::from_value::<AcaoLedger>(serde_json::json!("rollback")).is_err());
    }

    #[test]
    fn seguranca_resultado_tratado_como_texto() {
        for texto in maliciosas("textoServidor") {
            for linha in ler_resultado(&texto) {
                assert!(!linha.chars().any(char::is_control));
                assert!(!linha.contains('§'));
            }
        }
        assert_eq!(ler_resultado("§k§lofuscado\u{1b}[31m"), ["ofuscado[31m"]);
    }
}
