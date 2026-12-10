//! Entradas maliciosas compartilhadas com o front (`seguranca/entradas-maliciosas.json`).
//! Ver `docs/seguranca.md`. Só existe nos testes.

use serde_json::Value;

const JSON: &str = include_str!("../../../seguranca/entradas-maliciosas.json");

/// Itens de uma lista (ex.: `"comandos"`). Entra em pânico se a lista não existir, para o teste falhar alto.
pub fn maliciosas(lista: &str) -> Vec<String> {
    let dados: Value = serde_json::from_str(JSON).expect("entradas-maliciosas.json inválido");
    dados[lista]["itens"]
        .as_array()
        .unwrap_or_else(|| panic!("lista {lista} não existe em entradas-maliciosas.json"))
        .iter()
        .map(|v| v.as_str().expect("item que não é texto").to_string())
        .collect()
}

#[cfg(test)]
mod testes {
    use super::*;
    use crate::servidor::comando::normalizar;

    #[test]
    fn todas_as_listas_existem_e_tem_itens() {
        for lista in [
            "comandos",
            "nomesJogador",
            "idsJogo",
            "caminhos",
            "entradasZip",
            "textoServidor",
            "numeros",
            "urlsWebhook",
        ] {
            assert!(maliciosas(lista).len() > 5, "lista {lista} muito curta");
        }
    }

    #[test]
    fn normalizar_recusa_todos_os_comandos_maliciosos() {
        for comando in maliciosas("comandos") {
            assert!(normalizar(&comando).is_err(), "aceitou {comando:?}");
        }
    }

    #[test]
    #[should_panic(expected = "não existe")]
    fn lista_inexistente_falha_alto() {
        maliciosas("nao_existe");
    }
}
