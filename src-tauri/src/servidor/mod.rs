//! Regras do servidor de Minecraft que não dependem do Tauri (testáveis em qualquer SO).

pub mod comando;
pub mod copia;
pub mod log;
pub mod propriedades;
pub mod validacao;

#[cfg(test)]
pub mod maliciosas;
