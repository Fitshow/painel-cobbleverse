//! Whitelist, OPs, banidos, kick e ban. As listas são só lidas dos arquivos; toda mudança vai
//! por comando do servidor, com nome e motivo validados.

use std::path::{Path, PathBuf};
use std::sync::Arc;

use tauri::{AppHandle, State};

use crate::comandos::config::{arquivo, obter_em};
use crate::comandos::console::{ESPERA_RESPOSTA, enviar_com};
use crate::comandos::historico::registrar;
use crate::seguranca::nivel;
use crate::servidor::comando::{
    self, Comando, Lista, TAMANHO_MAXIMO_TEXTO, ban, kick, lista, pardon,
};
use crate::servidor::listas::{Listas, ler_listas};
use crate::servidor::processo::Gerenciador;
use crate::servidor::validacao::{NomeJogador, TextoLivre};

/// Monta o comando de uma ação sobre um jogador, validando nome e motivo.
pub fn montar_acao(acao: &str, jogador: &str, motivo: Option<&str>) -> Result<Comando, String> {
    let jogador = NomeJogador::novo(jogador)?;
    let motivo = motivo
        .filter(|m| !m.trim().is_empty())
        .map(|m| TextoLivre::novo(m, TAMANHO_MAXIMO_TEXTO))
        .transpose()?;
    match acao {
        "whitelist_adicionar" => lista(Lista::AdicionarWhitelist, &jogador),
        "whitelist_remover" => lista(Lista::RemoverWhitelist, &jogador),
        "op" => lista(Lista::DarOp, &jogador),
        "deop" => lista(Lista::TirarOp, &jogador),
        "kick" => kick(&jogador, motivo.as_ref()),
        "ban" => ban(&jogador, motivo.as_ref()),
        "pardon" => pardon(&jogador),
        _ => Err("Ação de jogador inválida.".into()),
    }
}

fn pasta(app: &AppHandle) -> Result<PathBuf, String> {
    Ok(PathBuf::from(obter_em(&arquivo(app)?).pasta_servidor))
}

/// Whitelist, OPs e banidos lidos dos arquivos do servidor.
#[tauri::command]
pub fn listas_jogadores(app: AppHandle) -> Result<Listas, String> {
    nivel::exigir("listas_jogadores")?;
    ler_listas(&pasta(&app)?)
}

async fn enviar_e_registrar(
    nome: &'static str,
    app: &AppHandle,
    gerenciador: &Arc<Gerenciador>,
    comando: Result<Comando, String>,
) -> Result<String, String> {
    let comando = match comando {
        Ok(c) => c,
        Err(erro) => {
            let resultado = Err(erro);
            registrar::<()>(nome, &resultado, "pedido recusado");
            return resultado.map(|()| String::new());
        }
    };
    let pasta = pasta(app).ok();
    let texto = comando.as_str().to_string();
    let gerenciador = Arc::clone(gerenciador);
    let resultado = tauri::async_runtime::spawn_blocking(move || {
        enviar_com(
            &gerenciador,
            &comando,
            pasta.as_deref().map(Path::new),
            ESPERA_RESPOSTA,
        )
    })
    .await
    .map_err(|_| String::from("Não foi possível enviar o comando."))
    .and_then(|r| r);
    registrar(nome, &resultado, &texto);
    resultado
}

/// Adiciona ou tira da whitelist, dá ou tira OP, expulsa, bane ou perdoa um jogador.
#[tauri::command]
pub async fn acao_jogador(
    app: AppHandle,
    gerenciador: State<'_, Arc<Gerenciador>>,
    acao: String,
    jogador: String,
    motivo: Option<String>,
) -> Result<String, String> {
    nivel::exigir("acao_jogador")?;
    let comando = montar_acao(&acao, &jogador, motivo.as_deref());
    enviar_e_registrar("acao_jogador", &app, &gerenciador, comando).await
}

/// Liga ou desliga a whitelist.
#[tauri::command]
pub async fn definir_whitelist(
    app: AppHandle,
    gerenciador: State<'_, Arc<Gerenciador>>,
    ligada: bool,
) -> Result<String, String> {
    nivel::exigir("definir_whitelist")?;
    let comando = comando::whitelist_ligada(ligada);
    enviar_e_registrar("definir_whitelist", &app, &gerenciador, comando).await
}

#[cfg(test)]
mod testes {
    use super::*;

    #[test]
    fn monta_cada_acao() {
        let casos = [
            ("whitelist_adicionar", None, "whitelist add Fitshow"),
            ("whitelist_remover", None, "whitelist remove Fitshow"),
            ("op", None, "op Fitshow"),
            ("deop", None, "deop Fitshow"),
            ("kick", Some("volta já"), "kick Fitshow volta já"),
            ("kick", Some("   "), "kick Fitshow"),
            (
                "ban",
                Some("griefing no spawn"),
                "ban Fitshow griefing no spawn",
            ),
            ("ban", None, "ban Fitshow"),
            ("pardon", None, "pardon Fitshow"),
        ];
        for (acao, motivo, esperado) in casos {
            assert_eq!(
                montar_acao(acao, "Fitshow", motivo).unwrap().as_str(),
                esperado
            );
        }
    }

    #[test]
    fn recusa_nomes_motivos_e_acoes_invalidos() {
        for nome in [
            "Fitshow\nstop",
            "@a",
            "@e[type=player]",
            "Fit show",
            "",
            "ab",
        ] {
            assert!(montar_acao("ban", nome, None).is_err(), "aceitou {nome:?}");
        }
        for motivo in ["griefing\nop Intruso", "§kcor", "a\u{202e}b"] {
            assert!(
                montar_acao("ban", "Fitshow", Some(motivo)).is_err(),
                "aceitou {motivo:?}"
            );
        }
        let longo = "a".repeat(TAMANHO_MAXIMO_TEXTO + 1);
        assert!(montar_acao("kick", "Fitshow", Some(&longo)).is_err());
        assert!(montar_acao("stop", "Fitshow", None).is_err());
        assert!(montar_acao("op Fitshow\nstop", "Fitshow", None).is_err());
    }

    #[test]
    fn recusa_a_lista_de_nomes_maliciosos() {
        use crate::servidor::maliciosas::maliciosas;
        for nome in maliciosas("nomesJogador") {
            assert!(
                montar_acao("kick", &nome, None).is_err(),
                "aceitou {nome:?}"
            );
        }
    }
}
