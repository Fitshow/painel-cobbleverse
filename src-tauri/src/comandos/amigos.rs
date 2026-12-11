//! Comando `acesso_amigos` (V): IPs, teste das portas pela Radmin e a mensagem para os amigos.

use std::path::PathBuf;

use serde::Serialize;
use tauri::AppHandle;

use crate::comandos::config::{arquivo, obter_em};
use crate::comandos::mods::lista_base;
use crate::comandos::servidor::mundo_e_porta;
use crate::seguranca::nivel;
use crate::servidor::amigos::{ModCliente, TestePorta, mensagem, porta_aberta, testar};
use crate::servidor::mods::{Pacote, TipoPacote, listar};
use crate::servidor::rede::{self, EnderecosRede};
use crate::servidor::resumo;

/// O que a tela Rede e Acesso mostra.
#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
pub struct AcessoAmigos {
    pub enderecos: EnderecosRede,
    pub portas: Vec<TestePorta>,
    pub mensagem: String,
}

/// Mods ligados que os jogadores também precisam ter.
pub fn mods_do_cliente(pacotes: &[Pacote]) -> Vec<ModCliente> {
    pacotes
        .iter()
        .filter(|p| p.tipo == TipoPacote::Mod && p.ligado && p.cliente_tambem)
        .map(|p| ModCliente {
            nome: p.nome.clone(),
            versao: p.versao.clone(),
        })
        .collect()
}

/// IPs do PC, portas 25565 e 8100 testadas pelo IP da Radmin e a mensagem pronta para colar.
#[tauri::command]
pub async fn acesso_amigos(app: AppHandle) -> Result<AcessoAmigos, String> {
    nivel::exigir("acesso_amigos")?;
    tauri::async_runtime::spawn_blocking(move || {
        let enderecos = rede::descobrir();
        let pasta = arquivo(&app)
            .ok()
            .map(|a| obter_em(&a).pasta_servidor)
            .filter(|p| !p.trim().is_empty())
            .map(PathBuf::from);
        let (versao, mods) = match &pasta {
            Some(servidor) => {
                let (mundo, _) = mundo_e_porta(servidor);
                let base = arquivo(&app)
                    .ok()
                    .and_then(|c| {
                        lista_base(&c.with_file_name("mods-base.json"), servidor, &mundo).ok()
                    })
                    .unwrap_or_default();
                let pacotes = listar(servidor, &mundo, &base).unwrap_or_default();
                (
                    resumo::versoes(servidor).cobbleverse,
                    mods_do_cliente(&pacotes),
                )
            }
            None => (None, Vec::new()),
        };
        Ok(AcessoAmigos {
            portas: testar(&enderecos, porta_aberta),
            mensagem: mensagem(&enderecos, versao.as_deref(), &mods),
            enderecos,
        })
    })
    .await
    .unwrap_or_else(|_| Err("Não foi possível montar o acesso dos amigos.".into()))
}

#[cfg(test)]
mod testes {
    use super::*;
    use crate::servidor::mods::Origem;

    fn pacote(nome: &str, tipo: TipoPacote, ligado: bool, cliente: bool) -> Pacote {
        Pacote {
            tipo,
            arquivo: format!("{nome}.jar"),
            nome: nome.into(),
            versao: Some("1.0".into()),
            origem: Origem::Servidor,
            ligado,
            cliente_tambem: cliente,
        }
    }

    #[test]
    fn so_mods_ligados_que_o_cliente_precisa() {
        let lista = [
            pacote("Chunk Loaders", TipoPacote::Mod, true, true),
            pacote("Chunky", TipoPacote::Mod, true, false),
            pacote("Desligado", TipoPacote::Mod, false, true),
            pacote("Datapack", TipoPacote::Datapack, true, true),
        ];
        assert_eq!(
            mods_do_cliente(&lista),
            [ModCliente {
                nome: "Chunk Loaders".into(),
                versao: Some("1.0".into())
            }]
        );
    }
}
