//! Chance de captura dos chefes de raid por estrela (Cobblemon Raid Dens).
//!
//! Um arquivo por estrela, `config/cobblemonraiddens/tier_<one..seven>.json5`, com a chave
//! `"catch_rate"` de 0 a 1. O painel mostra e recebe porcentagens inteiras (0 a 100) e troca só o
//! número dessa linha: comentários, tabulação e as outras chaves ficam como estão.

use std::fs;
use std::path::Path;
use std::time::SystemTime;

use serde::{Deserialize, Serialize};

use crate::seguranca::caminho::resolver_dentro;
use crate::servidor::copia::gravar_com_copia;

/// Pasta dos arquivos de raid, relativa à pasta do servidor.
pub const PASTA: &str = "config/cobblemonraiddens";
/// Nome do arquivo de cada estrela, da 1 à 7.
pub const ARQUIVOS: [&str; 7] = [
    "tier_one.json5",
    "tier_two.json5",
    "tier_three.json5",
    "tier_four.json5",
    "tier_five.json5",
    "tier_six.json5",
    "tier_seven.json5",
];
const CHAVE: &str = "\"catch_rate\"";
const LEITURA_MAXIMA: u64 = 256 * 1024;

/// Chance de captura de uma estrela, em porcentagem inteira.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct ChanceRaid {
    pub estrelas: u8,
    pub porcentagem: u8,
}

fn relativo(estrelas: u8) -> Result<String, String> {
    let indice = usize::from(estrelas)
        .checked_sub(1)
        .filter(|i| *i < ARQUIVOS.len())
        .ok_or_else(|| String::from("As raids vão de 1 a 7 estrelas."))?;
    Ok(format!("{PASTA}/{}", ARQUIVOS[indice]))
}

fn ler_texto(base: &Path, relativo: &str) -> Result<String, String> {
    let caminho = resolver_dentro(base, relativo)?;
    let erro = || format!("Não foi possível ler {relativo}.");
    let meta = caminho.symlink_metadata().map_err(|_| erro())?;
    if !meta.is_file() || meta.len() > LEITURA_MAXIMA {
        return Err(erro());
    }
    fs::read_to_string(caminho).map_err(|_| erro())
}

/// Posição (início e fim) do número do `catch_rate` no texto, se a chave existir uma vez só,
/// fora de comentário.
fn posicao_do_numero(texto: &str) -> Option<(usize, usize)> {
    let mut achado = None;
    let mut inicio_linha = 0;
    for linha in texto.split_inclusive('\n') {
        let sem_espaco = linha.trim_start();
        if sem_espaco.starts_with(CHAVE) {
            if achado.is_some() {
                return None;
            }
            let depois_chave = inicio_linha + (linha.len() - sem_espaco.len()) + CHAVE.len();
            let resto = &texto[depois_chave..inicio_linha + linha.len()];
            let dois_pontos = resto.find(':')?;
            if !resto[..dois_pontos].trim().is_empty() {
                return None;
            }
            let valor = &resto[dois_pontos + 1..];
            let inicio = depois_chave + dois_pontos + 1 + (valor.len() - valor.trim_start().len());
            let tamanho = texto[inicio..]
                .find(|c: char| !(c.is_ascii_digit() || matches!(c, '.' | '-' | '+' | 'e' | 'E')))
                .unwrap_or(texto.len() - inicio);
            if tamanho == 0 {
                return None;
            }
            achado = Some((inicio, inicio + tamanho));
        }
        inicio_linha += linha.len();
    }
    achado
}

/// Porcentagem do `catch_rate` de um texto (0 a 1 vira 0 a 100, arredondado).
pub fn ler_porcentagem(texto: &str) -> Option<u8> {
    let (inicio, fim) = posicao_do_numero(texto)?;
    let valor: f64 = texto[inicio..fim].parse().ok()?;
    if !(0.0..=1.0).contains(&valor) {
        return None;
    }
    Some((valor * 100.0).round() as u8)
}

/// Texto com o `catch_rate` trocado pela porcentagem (gravada de 0 a 1).
pub fn aplicar(texto: &str, porcentagem: u8) -> Result<String, String> {
    if porcentagem > 100 {
        return Err("A chance de captura vai de 0 a 100%.".into());
    }
    let (inicio, fim) = posicao_do_numero(texto)
        .ok_or_else(|| String::from("O arquivo da raid não tem um catch_rate válido."))?;
    let valor = if porcentagem == 100 {
        "1.0".to_string()
    } else if porcentagem == 0 {
        "0.0".to_string()
    } else {
        format!("{:.2}", f64::from(porcentagem) / 100.0)
    };
    Ok(format!("{}{valor}{}", &texto[..inicio], &texto[fim..]))
}

/// As chances das estrelas que existem no servidor, da 1 à 7.
pub fn ler(base: &Path) -> Result<Vec<ChanceRaid>, String> {
    let mut chances = Vec::new();
    for estrelas in 1..=ARQUIVOS.len() as u8 {
        let caminho = relativo(estrelas)?;
        let Ok(texto) = ler_texto(base, &caminho) else {
            continue;
        };
        let porcentagem = ler_porcentagem(&texto)
            .ok_or_else(|| format!("O {caminho} não tem um catch_rate entre 0 e 1."))?;
        chances.push(ChanceRaid {
            estrelas,
            porcentagem,
        });
    }
    if chances.is_empty() {
        return Err("Não há arquivos de raid em config/cobblemonraiddens.".into());
    }
    Ok(chances)
}

/// Grava as chances (com cópia antes de cada arquivo). Tudo é conferido antes de gravar.
/// Devolve as estrelas que mudaram.
pub fn salvar(base: &Path, chances: &[ChanceRaid], agora: SystemTime) -> Result<Vec<u8>, String> {
    if chances.is_empty() || chances.len() > ARQUIVOS.len() {
        return Err("Envie de 1 a 7 estrelas.".into());
    }
    let mut novos = Vec::new();
    for chance in chances {
        if novos.iter().any(|(e, _, _)| *e == chance.estrelas) {
            return Err("Estrela repetida.".into());
        }
        let caminho = relativo(chance.estrelas)?;
        let texto = ler_texto(base, &caminho)?;
        let novo = aplicar(&texto, chance.porcentagem)?;
        if ler_porcentagem(&texto) != Some(chance.porcentagem) {
            novos.push((chance.estrelas, caminho, novo));
        }
    }
    for (_, caminho, novo) in &novos {
        gravar_com_copia(base, caminho, novo.as_bytes(), agora)?;
    }
    Ok(novos.into_iter().map(|(e, _, _)| e).collect())
}

#[cfg(test)]
mod testes {
    use super::*;
    use crate::servidor::maliciosas::maliciosas;
    use std::path::PathBuf;
    use std::time::{Duration, UNIX_EPOCH};

    const TIER: &str = "{\n\t// Raids require key items. Default: false\n\t\"requires_key\": false,\n\t// The base catch rate of the raid boss. Default: 1.0\n\t\"catch_rate\": 0.8500000238418579\n}";

    fn agora() -> SystemTime {
        UNIX_EPOCH + Duration::from_secs(1_800_000_000)
    }

    fn servidor(nome: &str) -> PathBuf {
        let base = std::env::temp_dir().join(format!("painel-raids-{nome}-{}", std::process::id()));
        let _ = fs::remove_dir_all(&base);
        fs::create_dir_all(base.join(PASTA)).unwrap();
        for (i, arquivo) in ARQUIVOS.iter().enumerate() {
            let valor = format!("{}", 1.0 - i as f64 * 0.15);
            fs::write(
                base.join(PASTA).join(arquivo),
                TIER.replace("0.8500000238418579", &valor),
            )
            .unwrap();
        }
        base
    }

    #[test]
    fn le_a_porcentagem() {
        assert_eq!(ler_porcentagem(TIER), Some(85));
        assert_eq!(ler_porcentagem("{\n\"catch_rate\":1\n}"), Some(100));
        assert_eq!(ler_porcentagem("{\n  \"catch_rate\" : 0.0 \n}"), Some(0));
        assert_eq!(ler_porcentagem("{\n\"catch_rate\": 1.5\n}"), None);
        assert_eq!(ler_porcentagem("{\n\"catch_rate\": -0.1\n}"), None);
        assert_eq!(ler_porcentagem("{\n\"catch_rate\": \"x\"\n}"), None);
        assert_eq!(ler_porcentagem("// \"catch_rate\": 0.5\n{}"), None);
        assert_eq!(ler_porcentagem("{\n\"catch_rate\" x: 0.5\n}"), None);
        assert_eq!(
            ler_porcentagem("{\n\"catch_rate\": 0.5,\n\"catch_rate\": 0.6\n}"),
            None
        );
    }

    #[test]
    fn aplica_so_no_numero() {
        let novo = aplicar(TIER, 40).unwrap();
        assert_eq!(novo, TIER.replace("0.8500000238418579", "0.40"));
        assert!(
            aplicar(TIER, 100)
                .unwrap()
                .contains("\"catch_rate\": 1.0\n}")
        );
        assert!(aplicar(TIER, 0).unwrap().contains("\"catch_rate\": 0.0\n}"));
        assert!(aplicar(TIER, 101).is_err());
        assert!(aplicar("{\n}", 50).is_err());
        let com_virgula = "{\n\t\"catch_rate\": 0.7,\n\t\"x\": 1\n}";
        assert_eq!(
            aplicar(com_virgula, 25).unwrap(),
            "{\n\t\"catch_rate\": 0.25,\n\t\"x\": 1\n}"
        );
    }

    #[test]
    fn le_e_grava_os_arquivos() {
        let base = servidor("grava");
        let lidas = ler(&base).unwrap();
        assert_eq!(
            lidas.iter().map(|c| c.porcentagem).collect::<Vec<_>>(),
            vec![100, 85, 70, 55, 40, 25, 10]
        );
        let mudou = salvar(
            &base,
            &[
                ChanceRaid {
                    estrelas: 1,
                    porcentagem: 100,
                },
                ChanceRaid {
                    estrelas: 7,
                    porcentagem: 15,
                },
            ],
            agora(),
        )
        .unwrap();
        assert_eq!(mudou, vec![7]);
        assert_eq!(ler(&base).unwrap()[6].porcentagem, 15);
        let texto = fs::read_to_string(base.join(PASTA).join("tier_seven.json5")).unwrap();
        assert!(texto.contains("// The base catch rate"));
        assert!(texto.contains("\"catch_rate\": 0.15\n"));
        assert!(base.join("backups/painel").is_dir());
        fs::remove_dir_all(base).unwrap();
    }

    #[test]
    fn seguranca_porcentagem_e_estrela_fora_do_limite() {
        let base = servidor("limites");
        let antes = fs::read_to_string(base.join(PASTA).join("tier_one.json5")).unwrap();
        for ruim in [
            vec![ChanceRaid {
                estrelas: 0,
                porcentagem: 50,
            }],
            vec![ChanceRaid {
                estrelas: 8,
                porcentagem: 50,
            }],
            vec![
                ChanceRaid {
                    estrelas: 2,
                    porcentagem: 50,
                },
                ChanceRaid {
                    estrelas: 1,
                    porcentagem: 101,
                },
            ],
            vec![
                ChanceRaid {
                    estrelas: 1,
                    porcentagem: 50,
                },
                ChanceRaid {
                    estrelas: 1,
                    porcentagem: 60,
                },
            ],
            vec![],
        ] {
            assert!(salvar(&base, &ruim, agora()).is_err(), "{ruim:?}");
        }
        assert_eq!(
            fs::read_to_string(base.join(PASTA).join("tier_one.json5")).unwrap(),
            antes
        );
        assert_eq!(ler(&base).unwrap()[1].porcentagem, 85);
        for numero in maliciosas("numeros") {
            let json = format!("{{\"estrelas\":1,\"porcentagem\":{numero}}}");
            if let Ok(c) = serde_json::from_str::<ChanceRaid>(&json) {
                assert!(c.porcentagem <= 100 || salvar(&base, &[c], agora()).is_err());
            }
        }
        assert!(
            serde_json::from_str::<ChanceRaid>(r#"{"estrelas":1,"porcentagem":50,"x":1}"#).is_err()
        );
        fs::remove_dir_all(base).unwrap();
    }

    #[test]
    fn falta_de_arquivo_ou_arquivo_quebrado() {
        let base = servidor("faltando");
        fs::remove_file(base.join(PASTA).join("tier_seven.json5")).unwrap();
        assert_eq!(ler(&base).unwrap().len(), 6);
        assert!(
            salvar(
                &base,
                &[ChanceRaid {
                    estrelas: 7,
                    porcentagem: 10
                }],
                agora()
            )
            .is_err()
        );
        fs::write(base.join(PASTA).join("tier_two.json5"), "{}").unwrap();
        assert!(ler(&base).is_err());
        fs::remove_dir_all(base.join(PASTA)).unwrap();
        assert!(ler(&base).is_err());
        fs::remove_dir_all(base).unwrap();
    }
}
