//! Abrir um endereço ou uma pasta com o programa padrão do sistema, sem passar por um shell.

use std::ffi::OsStr;

/// Programa que abre endereços e pastas no sistema.
pub fn programa() -> &'static str {
    if cfg!(windows) {
        "explorer.exe"
    } else if cfg!(target_os = "macos") {
        "open"
    } else {
        "xdg-open"
    }
}

/// Abre `alvo` (já validado por quem chama) com o programa padrão.
pub fn abrir(alvo: &OsStr) -> Result<(), String> {
    std::process::Command::new(programa())
        .arg(alvo)
        .spawn()
        .map(|_| ())
        .map_err(|_| "Não foi possível abrir com o programa padrão do sistema.".into())
}

#[cfg(test)]
mod testes {
    use super::*;

    #[test]
    fn programa_do_sistema() {
        let esperado = if cfg!(windows) {
            "explorer.exe"
        } else if cfg!(target_os = "macos") {
            "open"
        } else {
            "xdg-open"
        };
        assert_eq!(programa(), esperado);
    }
}
