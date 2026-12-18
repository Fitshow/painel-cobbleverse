//! Comandos `acesso_amigos` (V): IPs, teste das portas pela Radmin e a mensagem para os amigos;
//! `salvar_mensagem_amigos` (A): título e recado da mensagem.

use std::path::PathBuf;

use serde::Serialize;
use tauri::{AppHandle, Manager};

use crate::comandos::config::{arquivo, obter_em};
use crate::comandos::historico::registrar;
use crate::comandos::mods::lista_base;
use crate::comandos::servidor::mundo_e_porta;
use crate::seguranca::nivel;
use crate::servidor::amigos::{
    self, ModCliente, TestePorta, TextosAmigos, detalhes, porta_aberta, testar, validar_textos,
};
use crate::servidor::mods::{Pacote, TipoPacote, listar};
use crate::servidor::pastas::Pastas;
use crate::servidor::rede::{self, EnderecosRede};
use crate::servidor::resumo;

/// O que a tela Rede e Acesso mostra.
#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct AcessoAmigos {
    pub enderecos: EnderecosRede,
    pub portas: Vec<TestePorta>,
    /// Porta do jogo do `server.properties` (25565 quando não há).
    pub porta_jogo: u16,
    /// Meio da mensagem, montado agora com o IP, o COBBLEVERSE e os mods da pasta do servidor.
    pub detalhes: String,
    /// Título e recado escritos pelo usuário.
    pub textos: TextosAmigos,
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

fn pasta_dados(app: &AppHandle) -> Option<PathBuf> {
    app.try_state::<Pastas>().map(|p| p.dados())
}

/// IPs do PC, porta do jogo e 8100 testadas pelo IP da Radmin e a mensagem pronta para colar.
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
        let (versao, mods, porta) = match &pasta {
            Some(servidor) => {
                let (mundo, porta) = mundo_e_porta(servidor);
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
                    Some(porta),
                )
            }
            None => (None, Vec::new(), None),
        };
        let porta_jogo = amigos::porta_do_jogo(porta);
        Ok(AcessoAmigos {
            portas: testar(&enderecos, porta_jogo, porta_aberta),
            porta_jogo,
            detalhes: detalhes(&enderecos, porta_jogo, versao.as_deref(), &mods),
            textos: pasta_dados(&app)
                .map(|p| amigos::ler_textos(&p))
                .unwrap_or_default(),
            enderecos,
        })
    })
    .await
    .unwrap_or_else(|_| Err("Não foi possível montar o acesso dos amigos.".into()))
}

/// Valida e grava o título e o recado em `pasta`.
pub fn salvar_textos_em(
    pasta: Option<&std::path::Path>,
    titulo: &str,
    recado: &str,
) -> Result<TextosAmigos, String> {
    let textos = validar_textos(titulo, recado)?;
    let pasta = pasta.ok_or_else(|| String::from("Não achei a pasta de dados do painel."))?;
    amigos::gravar_textos(pasta, &textos)?;
    Ok(textos)
}

/// Guarda o título e o recado da mensagem para os amigos. O texto não vai para o histórico.
#[tauri::command]
pub fn salvar_mensagem_amigos(
    app: AppHandle,
    titulo: String,
    recado: String,
) -> Result<TextosAmigos, String> {
    nivel::exigir("salvar_mensagem_amigos")?;
    let resultado = salvar_textos_em(pasta_dados(&app).as_deref(), &titulo, &recado);
    registrar("salvar_mensagem_amigos", &resultado, "");
    resultado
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
    fn salva_os_textos_e_le_de_volta() {
        let pasta = std::env::temp_dir().join(format!("painel-cmd-amigos-{}", std::process::id()));
        let _ = std::fs::remove_dir_all(&pasta);
        std::fs::create_dir_all(&pasta).unwrap();
        let salvo = salvar_textos_em(Some(&pasta), " Servidor da galera ", "Chega mais").unwrap();
        assert_eq!(salvo.titulo, "Servidor da galera");
        assert_eq!(amigos::ler_textos(&pasta), salvo);
        assert!(salvar_textos_em(Some(&pasta), "", "x").is_err());
        assert!(salvar_textos_em(Some(&pasta), "a\u{1b}b", "").is_err());
        assert_eq!(amigos::ler_textos(&pasta), salvo);
        assert!(salvar_textos_em(None, "Oi", "").is_err());
        let json = serde_json::to_value(AcessoAmigos {
            enderecos: EnderecosRede {
                radmin: None,
                local: None,
            },
            portas: Vec::new(),
            porta_jogo: 25566,
            detalhes: "x".into(),
            textos: salvo,
        })
        .unwrap();
        assert_eq!(json["textos"]["recado"], "Chega mais");
        assert_eq!(json["portaJogo"], 25566);
        std::fs::remove_dir_all(pasta).unwrap();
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
