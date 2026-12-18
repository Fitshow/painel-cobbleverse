//! Regras do servidor de Minecraft que não dependem do Tauri (testáveis em qualquer SO).

pub mod agenda;
pub mod amigos;
pub mod avisos_spawn;
pub mod backups;
pub mod bandeja;
pub mod bluemap;
pub mod catalogo;
pub mod chunky;
pub mod comando;
pub mod config;
pub mod copia;
pub mod discord;
pub mod historico;
pub mod https;
pub mod itens;
pub mod jogadores_online;
pub mod ledger;
pub mod listas;
pub mod listas_arquivo;
pub mod localizar;
pub mod log;
pub mod log_vivo;
pub mod metricas;
pub mod mods;
pub mod novo_mod;
pub mod pastas;
pub mod processo;
pub mod propriedades;
pub mod raids;
pub mod rcon;
pub mod rede;
pub mod regras;
pub mod resetar;
pub mod restaurar;
pub mod resumo;
pub mod sessoes;
pub mod spark;
pub mod textile;
pub mod time_pokemon;
pub mod validacao;
pub mod vigia;

#[cfg(test)]
pub mod maliciosas;
