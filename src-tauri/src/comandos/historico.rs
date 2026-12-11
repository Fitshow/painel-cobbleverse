//! Histórico de ações: `registrar` (chamado pelos comandos que agem) e `listar_historico`.

use crate::seguranca::nivel::{self, Nivel};
use crate::servidor::historico::{self, Registro, Resultado};

/// Registra o resultado de um comando de nível O ou A no histórico do app.
///
/// Comandos de nível V só leem e não entram no histórico. O detalhe é mascarado antes de
/// gravar; em caso de erro, a mensagem do erro vai junto.
pub fn registrar<T>(acao: &str, resultado: &Result<T, String>, detalhe: &str) {
    let Some(nivel) = nivel::nivel_de(acao).filter(|n| *n != Nivel::V) else {
        return;
    };
    match resultado {
        Ok(_) => historico::registrar(acao, nivel, Resultado::Sucesso, detalhe),
        Err(erro) => {
            let detalhe = if detalhe.is_empty() {
                erro.clone()
            } else {
                format!("{detalhe} · {erro}")
            };
            historico::registrar(acao, nivel, Resultado::Erro, &detalhe);
        }
    }
}

/// As últimas ações do painel, da mais nova para a mais antiga (limite de 1 a 1000).
#[tauri::command]
pub fn listar_historico(limite: u32) -> Result<Vec<Registro>, String> {
    nivel::exigir("listar_historico")?;
    Ok(historico::listar(limite as usize))
}

#[cfg(test)]
mod testes {
    use super::*;

    #[test]
    fn listar_sem_historico_ligado_e_vazio() {
        assert_eq!(listar_historico(10), Ok(vec![]));
    }

    #[test]
    fn registrar_nao_quebra_sem_historico_ligado() {
        registrar::<()>("salvar_config", &Err("pasta inválida".into()), "");
        registrar("iniciar_servidor", &Ok(()), "");
        registrar("estado_servidor", &Ok(()), "");
        registrar("desconhecido", &Ok(()), "");
    }
}
