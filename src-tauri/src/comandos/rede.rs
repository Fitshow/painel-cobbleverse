//! Endereços de rede para a barra lateral (IP da Radmin e da rede local).

use crate::seguranca::nivel;
use crate::servidor::rede::{self, EnderecosRede};

/// IP da Radmin (26.x) e IP local do PC.
#[tauri::command]
pub fn enderecos_rede() -> Result<EnderecosRede, String> {
    nivel::exigir("enderecos_rede")?;
    Ok(rede::descobrir())
}

#[cfg(test)]
mod testes {
    use super::*;

    #[test]
    fn responde_sem_quebrar() {
        assert!(enderecos_rede().is_ok());
    }
}
