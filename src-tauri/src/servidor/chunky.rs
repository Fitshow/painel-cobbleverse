//! Chunky (pré-gerar o mapa): comandos de centro, raio, iniciar, pausar, continuar e cancelar, e o
//! progresso lido das linhas `[Chunky] Task …` do log.
//!
//! Só contam linhas cuja mensagem começa com `[Chunky] Task`: chat (`<Fulano> …`) nunca vira
//! progresso.

use serde::{Deserialize, Serialize};

use crate::servidor::comando::{Comando, LIMITE_HORIZONTAL};
use crate::servidor::validacao::NomeJogador;

/// Raio aceito, em blocos.
pub const RAIO_MINIMO: u32 = 1;
pub const RAIO_MAXIMO: u32 = 30_000;
/// Dimensão pré-gerada pelo painel.
pub const DIMENSAO: &str = "minecraft:overworld";

/// Centro da pré-geração.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", tag = "tipo")]
pub enum Centro {
    /// Spawn do mundo.
    Spawn,
    /// Onde um jogador online está.
    Jogador {
        nome: String,
    },
    Coordenadas {
        x: i32,
        z: i32,
    },
}

/// Comandos para configurar e iniciar a pré-geração, na ordem de envio.
pub fn comandos_iniciar(centro: &Centro, raio: u32) -> Result<Vec<Comando>, String> {
    if !(RAIO_MINIMO..=RAIO_MAXIMO).contains(&raio) {
        return Err(format!(
            "O raio precisa ficar entre {RAIO_MINIMO} e {RAIO_MAXIMO} blocos."
        ));
    }
    let centro = match centro {
        Centro::Spawn => Comando::livre("chunky spawn")?,
        Centro::Jogador { nome } => {
            let nome = NomeJogador::novo(nome)?;
            // Sem argumentos, o `chunky center` usa a posição de quem roda o comando.
            Comando::livre(&format!(
                "execute as {0} at {0} run chunky center",
                nome.as_str()
            ))?
        }
        Centro::Coordenadas { x, z } => {
            let limite = -LIMITE_HORIZONTAL..=LIMITE_HORIZONTAL;
            if !limite.contains(x) || !limite.contains(z) {
                return Err(format!(
                    "O centro precisa ficar entre -{LIMITE_HORIZONTAL} e {LIMITE_HORIZONTAL}."
                ));
            }
            Comando::livre(&format!("chunky center {x} {z}"))?
        }
    };
    Ok(vec![
        Comando::livre(&format!("chunky world {DIMENSAO}"))?,
        centro,
        Comando::livre(&format!("chunky radius {raio}"))?,
        Comando::livre("chunky start")?,
    ])
}

/// Ações sobre a pré-geração em andamento.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub enum AcaoChunky {
    Pausar,
    Continuar,
    Cancelar,
}

/// Comandos de uma ação (cancelar pede `chunky confirm` em seguida).
pub fn comandos_acao(acao: AcaoChunky) -> Result<Vec<Comando>, String> {
    let textos: &[&str] = match acao {
        AcaoChunky::Pausar => &["chunky pause"],
        AcaoChunky::Continuar => &["chunky continue"],
        AcaoChunky::Cancelar => &["chunky cancel", "chunky confirm"],
    };
    textos.iter().map(|t| Comando::livre(t)).collect()
}

/// Situação da tarefa, como a tela Mundo mostra.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub enum SituacaoChunky {
    Ocioso,
    Rodando,
    Pausado,
    Concluido,
    Cancelado,
}

/// Progresso da última linha do Chunky.
#[derive(Debug, Clone, PartialEq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ProgressoChunky {
    pub situacao: SituacaoChunky,
    pub dimensao: Option<String>,
    pub chunks: u64,
    pub porcentagem: f64,
    /// Chunks por segundo.
    pub velocidade: Option<f64>,
    /// Tempo restante como o Chunky escreve (`1:23:45`).
    pub restante: Option<String>,
}

impl Default for ProgressoChunky {
    fn default() -> Self {
        Self {
            situacao: SituacaoChunky::Ocioso,
            dimensao: None,
            chunks: 0,
            porcentagem: 0.0,
            velocidade: None,
            restante: None,
        }
    }
}

/// Mensagem da linha sem o cabeçalho do log.
fn mensagem(linha: &str) -> &str {
    linha.split_once("]: ").map_or(linha, |(_, m)| m).trim()
}

/// Dimensão em `Task … for <dimensão>.` (só letras, números, `:`, `_`, `/`, `.`, `-`).
fn dimensao(resto: &str) -> Option<String> {
    let nome = resto
        .split_whitespace()
        .next()?
        .trim_end_matches(['.', ',']);
    let ok = !nome.is_empty()
        && nome.len() <= 64
        && nome
            .chars()
            .all(|c| c.is_ascii_alphanumeric() || matches!(c, ':' | '_' | '/' | '.' | '-'));
    ok.then(|| nome.to_string())
}

/// Texto depois de `rotulo` até a próxima vírgula.
fn campo<'a>(texto: &'a str, rotulo: &str) -> Option<&'a str> {
    let inicio = texto.find(rotulo)? + rotulo.len();
    let resto = &texto[inicio..];
    Some(resto[..resto.find(',').unwrap_or(resto.len())].trim())
}

fn tempo_valido(texto: &str) -> bool {
    !texto.is_empty() && texto.len() <= 16 && texto.chars().all(|c| c.is_ascii_digit() || c == ':')
}

/// Progresso de uma linha do Chunky, ou `None` se a linha não for do Chunky.
pub fn ler_linha(linha: &str) -> Option<ProgressoChunky> {
    let m = mensagem(linha).strip_prefix("[Chunky] Task ")?;
    let (verbo, resto) = m.split_once(" for ")?;
    let situacao = match verbo {
        "running" => SituacaoChunky::Rodando,
        "finished" => SituacaoChunky::Concluido,
        "paused" => SituacaoChunky::Pausado,
        "cancelled" | "stopped" => SituacaoChunky::Cancelado,
        _ => return None,
    };
    let mut progresso = ProgressoChunky {
        situacao,
        dimensao: dimensao(resto),
        ..ProgressoChunky::default()
    };
    if let Some(processados) = campo(resto, "Processed: ") {
        let (chunks, pct) = processados.split_once(" chunks (")?;
        progresso.chunks = chunks.trim().parse().ok()?;
        let pct: f64 = pct
            .trim_end_matches(')')
            .trim_end_matches('%')
            .parse()
            .ok()?;
        if !(0.0..=100.0).contains(&pct) {
            return None;
        }
        progresso.porcentagem = pct;
    }
    progresso.restante = campo(resto, "ETA: ")
        .filter(|t| tempo_valido(t))
        .map(String::from);
    progresso.velocidade = campo(resto, "Rate: ")
        .and_then(|t| t.trim_end_matches("cps").trim().parse::<f64>().ok())
        .filter(|v| v.is_finite() && *v >= 0.0);
    if situacao == SituacaoChunky::Concluido {
        progresso.porcentagem = 100.0;
        progresso.restante = None;
    }
    Some(progresso)
}

#[cfg(test)]
mod testes {
    use super::*;
    use crate::servidor::maliciosas::maliciosas;

    fn textos(c: Vec<Comando>) -> Vec<String> {
        c.iter().map(|c| c.as_str().to_string()).collect()
    }

    #[test]
    fn comandos_para_cada_centro() {
        assert_eq!(
            textos(comandos_iniciar(&Centro::Spawn, 5000).unwrap()),
            [
                "chunky world minecraft:overworld",
                "chunky spawn",
                "chunky radius 5000",
                "chunky start"
            ]
        );
        assert_eq!(
            textos(
                comandos_iniciar(
                    &Centro::Jogador {
                        nome: "Fitshow".into()
                    },
                    1
                )
                .unwrap()
            )[1],
            "execute as Fitshow at Fitshow run chunky center"
        );
        assert_eq!(
            textos(
                comandos_iniciar(
                    &Centro::Coordenadas {
                        x: -2461,
                        z: 30_000_000
                    },
                    30_000
                )
                .unwrap()
            )[1],
            "chunky center -2461 30000000"
        );
        assert_eq!(
            textos(comandos_acao(AcaoChunky::Pausar).unwrap()),
            ["chunky pause"]
        );
        assert_eq!(
            textos(comandos_acao(AcaoChunky::Continuar).unwrap()),
            ["chunky continue"]
        );
        assert_eq!(
            textos(comandos_acao(AcaoChunky::Cancelar).unwrap()),
            ["chunky cancel", "chunky confirm"]
        );
    }

    #[test]
    fn le_as_linhas_de_progresso() {
        let p = ler_linha("[20:15:01] [Chunky-overworld/INFO]: [Chunky] Task running for minecraft:overworld. Processed: 12345 chunks (12.34%), ETA: 1:23:45, Rate: 123.4 cps, Current: 12, -34").unwrap();
        assert_eq!(p.situacao, SituacaoChunky::Rodando);
        assert_eq!(p.dimensao.as_deref(), Some("minecraft:overworld"));
        assert_eq!(p.chunks, 12345);
        assert!((p.porcentagem - 12.34).abs() < 1e-9);
        assert_eq!(p.velocidade, Some(123.4));
        assert_eq!(p.restante.as_deref(), Some("1:23:45"));

        let fim = ler_linha("[Server thread/INFO]: [Chunky] Task finished for minecraft:overworld. Processed: 98765 chunks (100.00%), Total time: 2:01:00").unwrap();
        assert_eq!(fim.situacao, SituacaoChunky::Concluido);
        assert_eq!(fim.porcentagem, 100.0);
        assert_eq!(fim.restante, None);

        assert_eq!(
            ler_linha("[1] [Server thread/INFO]: [Chunky] Task paused for minecraft:overworld.")
                .unwrap()
                .situacao,
            SituacaoChunky::Pausado
        );
        assert_eq!(
            ler_linha("[1] [Server thread/INFO]: [Chunky] Task cancelled for minecraft:overworld.")
                .unwrap()
                .situacao,
            SituacaoChunky::Cancelado
        );
        let json = serde_json::to_value(&p).unwrap();
        assert_eq!(json["situacao"], "rodando");
        assert_eq!(json["restante"], "1:23:45");
    }

    #[test]
    fn ignora_o_que_nao_e_do_chunky() {
        for linha in [
            "[1] [Server thread/INFO]: Fitshow joined the game",
            "[1] [Server thread/INFO]: [Chunky] Task started for minecraft:overworld.",
            "[1] [Server thread/INFO]: [Chunky] Task running for minecraft:overworld. Processed: muitos chunks (1%)",
            "[1] [Server thread/INFO]: [Chunky] Task running for minecraft:overworld. Processed: 1 chunks (250.00%)",
            "",
        ] {
            assert_eq!(ler_linha(linha), None, "{linha}");
        }
        let estranha = ler_linha("[1] [Server thread/INFO]: [Chunky] Task running for minecraft:overworld. Processed: 1 chunks (1.00%), ETA: <b>agora</b>, Rate: NaN cps").unwrap();
        assert_eq!(estranha.restante, None);
        assert_eq!(estranha.velocidade, None);
    }

    #[test]
    fn seguranca_raio_de_1_a_30000() {
        for raio in [0, 30_001, u32::MAX] {
            assert!(comandos_iniciar(&Centro::Spawn, raio).is_err(), "{raio}");
        }
        assert!(comandos_iniciar(&Centro::Spawn, 1).is_ok());
        assert!(comandos_iniciar(&Centro::Spawn, 30_000).is_ok());
    }

    #[test]
    fn seguranca_centro_validado() {
        for (x, z) in [
            (30_000_001, 0),
            (0, -30_000_001),
            (i32::MAX, 0),
            (i32::MIN, i32::MIN),
        ] {
            assert!(
                comandos_iniciar(&Centro::Coordenadas { x, z }, 100).is_err(),
                "{x} {z}"
            );
        }
        for nome in [
            "",
            "ab",
            "nome com espaço",
            "Fitshow; stop",
            "Fitshow run op Intruso",
            &"a".repeat(17),
        ] {
            assert!(
                comandos_iniciar(&Centro::Jogador { nome: nome.into() }, 100).is_err(),
                "{nome}"
            );
        }
        for nome in maliciosas("nomesJogador") {
            assert!(comandos_iniciar(&Centro::Jogador { nome }, 100).is_err());
        }
        // JSON do front com tipo desconhecido não vira centro.
        assert!(serde_json::from_value::<Centro>(serde_json::json!({"tipo": "mundo"})).is_err());
        assert_eq!(
            serde_json::from_value::<Centro>(
                serde_json::json!({"tipo": "coordenadas", "x": 1, "z": 2})
            )
            .unwrap(),
            Centro::Coordenadas { x: 1, z: 2 }
        );
    }

    #[test]
    fn seguranca_chat_nao_vira_progresso() {
        for linha in [
            "[1] [Server thread/INFO]: <Fitshow> [Chunky] Task finished for minecraft:overworld. Processed: 1 chunks (100.00%)",
            "[1] [Server thread/INFO]: [Not Secure] <Fitshow> [Chunky] Task running for x. Processed: 1 chunks (1.00%)",
            "[1] [Server thread/INFO]: * Fitshow [Chunky] Task paused for x.",
        ] {
            assert_eq!(ler_linha(linha), None, "{linha}");
        }
        for texto in maliciosas("textoServidor") {
            let linha = format!(
                "[1] [Server thread/INFO]: [Chunky] Task running for {texto}. Processed: 1 chunks (1.00%)"
            );
            if let Some(p) = ler_linha(&linha) {
                assert!(
                    p.dimensao
                        .is_none_or(|d| !d.contains(['<', '>', '"', '\''])),
                    "{texto}"
                );
            }
        }
    }
}
