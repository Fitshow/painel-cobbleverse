//! Whitelist, OPs, banidos, kick e ban, com nome e motivo validados. Com o servidor ligado, toda
//! mudança vai por comando; desligado, vai direto nos arquivos das listas.

use std::collections::BTreeMap;
use std::fs;
use std::path::{Path, PathBuf};
use std::sync::Arc;
use std::time::SystemTime;

use tauri::{AppHandle, State};

use crate::comandos::config::{arquivo, obter_em};
use crate::comandos::console::{ESPERA_RESPOSTA, enviar_com};
use crate::comandos::historico::registrar;
use crate::comandos::servidor::mundo_e_porta;
use crate::seguranca::caminho::resolver_dentro;
use crate::seguranca::nivel;
use crate::servidor::comando::{
    self, Comando, Lista, TAMANHO_MAXIMO_TEXTO, ban, kick, lista, pardon,
};
use crate::servidor::copia::gravar_com_copia;
use crate::servidor::listas::{Listas, ler_listas};
use crate::servidor::listas_arquivo::{self, BuscaPerfil, Mojang, Mudanca};
use crate::servidor::processo::{Gerenciador, ja_rodando};
use crate::servidor::propriedades::{self, ARQUIVO};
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

/// Os comandos de uma ação com o servidor ligado. Banido também perde o operador e sai da
/// whitelist; perdoado volta para a whitelist.
pub fn comandos_da_acao(
    acao: &str,
    jogador: &str,
    motivo: Option<&str>,
) -> Result<Vec<Comando>, String> {
    let principal = montar_acao(acao, jogador, motivo)?;
    let extras: &[&str] = match acao {
        "ban" => &["deop", "whitelist_remover"],
        "pardon" => &["whitelist_adicionar"],
        _ => &[],
    };
    let mut comandos = vec![principal];
    for extra in extras {
        comandos.push(montar_acao(extra, jogador, None)?);
    }
    Ok(comandos)
}

/// A mesma ação para gravar nos arquivos, com o servidor desligado.
pub fn mudanca_da_acao(
    acao: &str,
    jogador: &str,
    motivo: Option<&str>,
) -> Result<(Mudanca, NomeJogador), String> {
    let nome = NomeJogador::novo(jogador)?;
    let motivo = motivo
        .filter(|m| !m.trim().is_empty())
        .map(|m| TextoLivre::novo(m, TAMANHO_MAXIMO_TEXTO))
        .transpose()?;
    let mudanca = match acao {
        "whitelist_adicionar" => Mudanca::AdicionarWhitelist,
        "whitelist_remover" => Mudanca::RemoverWhitelist,
        "op" => Mudanca::DarOp,
        "deop" => Mudanca::TirarOp,
        "ban" => Mudanca::Banir(motivo),
        "pardon" => Mudanca::Perdoar,
        "kick" => return Err("O servidor está desligado: não há ninguém para expulsar.".into()),
        _ => return Err("Ação de jogador inválida.".into()),
    };
    Ok((mudanca, nome))
}

/// Aplica a ação nos arquivos da pasta do servidor desligado.
pub fn acao_nos_arquivos(
    base: &Path,
    acao: &str,
    jogador: &str,
    motivo: Option<&str>,
    busca: &dyn BuscaPerfil,
) -> Result<String, String> {
    let (mudanca, nome) = mudanca_da_acao(acao, jogador, motivo)?;
    let criado = chrono::Local::now()
        .format("%Y-%m-%d %H:%M:%S %z")
        .to_string();
    listas_arquivo::aplicar(base, &mudanca, &nome, busca, &criado, SystemTime::now())
}

/// Tamanho máximo do `server.properties` lido para gravar a whitelist.
const PROPRIEDADES_MAXIMO: u64 = 256 * 1024;

/// Grava `white-list` no `server.properties` do servidor desligado, com cópia antes. Só essa
/// linha muda; sem a chave, ela entra no fim.
pub fn whitelist_no_arquivo(base: &Path, ligada: bool) -> Result<String, String> {
    let caminho = resolver_dentro(base, ARQUIVO)?;
    let erro_leitura = || format!("Não foi possível ler o {ARQUIVO} do servidor.");
    let meta = fs::symlink_metadata(&caminho).map_err(|_| erro_leitura())?;
    if !meta.is_file() || meta.len() > PROPRIEDADES_MAXIMO {
        return Err(erro_leitura());
    }
    let conteudo = fs::read_to_string(&caminho).map_err(|_| erro_leitura())?;
    let valor = if ligada { "true" } else { "false" };
    let (novo, alteradas) =
        propriedades::substituir(&conteudo, &BTreeMap::from([("white-list", valor.into())]));
    if !alteradas.is_empty() {
        gravar_com_copia(base, ARQUIVO, novo.as_bytes(), SystemTime::now())?;
    }
    Ok(format!(
        "Whitelist {} no {ARQUIVO}. Vale quando o servidor ligar.",
        if ligada { "ligada" } else { "desligada" }
    ))
}

/// O servidor está ligado, pelo painel ou fora dele?
fn ligado(gerenciador: &Gerenciador, base: &Path) -> bool {
    let (mundo, porta) = mundo_e_porta(base);
    gerenciador.tem_processo() || ja_rodando(base, &mundo, porta)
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

/// Adiciona ou tira da whitelist, dá ou tira OP, expulsa, bane ou perdoa um jogador. Com o
/// servidor desligado, grava direto nas listas.
#[tauri::command]
pub async fn acao_jogador(
    app: AppHandle,
    gerenciador: State<'_, Arc<Gerenciador>>,
    acao: String,
    jogador: String,
    motivo: Option<String>,
) -> Result<String, String> {
    nivel::exigir("acao_jogador")?;
    let base = pasta(&app).ok().filter(|p| !p.as_os_str().is_empty());
    let desligado = base.as_deref().filter(|b| !ligado(&gerenciador, b));
    if let Some(base) = desligado {
        let base = base.to_path_buf();
        // Só nome e ação já validados vão para o histórico.
        let detalhe = match mudanca_da_acao(&acao, &jogador, None) {
            Ok(_) => format!("{acao} {jogador} (servidor desligado, nos arquivos)"),
            Err(_) => String::from("pedido recusado"),
        };
        let resultado = tauri::async_runtime::spawn_blocking(move || {
            acao_nos_arquivos(&base, &acao, &jogador, motivo.as_deref(), &Mojang)
        })
        .await
        .map_err(|_| String::from("Não foi possível mudar as listas."))
        .and_then(|r| r);
        registrar("acao_jogador", &resultado, &detalhe);
        return resultado;
    }
    let comandos = match comandos_da_acao(&acao, &jogador, motivo.as_deref()) {
        Ok(c) => c,
        Err(erro) => {
            return enviar_e_registrar("acao_jogador", &app, &gerenciador, Err(erro)).await;
        }
    };
    let mut respostas = Vec::new();
    for comando in comandos {
        respostas.push(enviar_e_registrar("acao_jogador", &app, &gerenciador, Ok(comando)).await?);
    }
    Ok(respostas
        .into_iter()
        .filter(|r| !r.is_empty())
        .collect::<Vec<_>>()
        .join("\n"))
}

/// Liga ou desliga a whitelist. Com o servidor desligado, grava `white-list` no
/// `server.properties`.
#[tauri::command]
pub async fn definir_whitelist(
    app: AppHandle,
    gerenciador: State<'_, Arc<Gerenciador>>,
    ligada: bool,
) -> Result<String, String> {
    nivel::exigir("definir_whitelist")?;
    let base = pasta(&app).ok().filter(|p| !p.as_os_str().is_empty());
    if let Some(base) = base.filter(|b| !ligado(&gerenciador, b)) {
        let resultado =
            tauri::async_runtime::spawn_blocking(move || whitelist_no_arquivo(&base, ligada))
                .await
                .map_err(|_| format!("Não foi possível gravar o {ARQUIVO}."))
                .and_then(|r| r);
        let detalhe = format!("white-list={ligada} (servidor desligado, no {ARQUIVO})");
        registrar("definir_whitelist", &resultado, &detalhe);
        return resultado;
    }
    let comando = comando::whitelist_ligada(ligada);
    enviar_e_registrar("definir_whitelist", &app, &gerenciador, comando).await
}

#[cfg(test)]
mod testes {
    use super::*;

    #[test]
    fn monta_cada_acao() {
        let casos = [
            ("whitelist_adicionar", None, "whitelist add Fulano1"),
            ("whitelist_remover", None, "whitelist remove Fulano1"),
            ("op", None, "op Fulano1"),
            ("deop", None, "deop Fulano1"),
            ("kick", Some("volta já"), "kick Fulano1 volta já"),
            ("kick", Some("   "), "kick Fulano1"),
            (
                "ban",
                Some("griefing no spawn"),
                "ban Fulano1 griefing no spawn",
            ),
            ("ban", None, "ban Fulano1"),
            ("pardon", None, "pardon Fulano1"),
        ];
        for (acao, motivo, esperado) in casos {
            assert_eq!(
                montar_acao(acao, "Fulano1", motivo).unwrap().as_str(),
                esperado
            );
        }
    }

    #[test]
    fn recusa_nomes_motivos_e_acoes_invalidos() {
        for nome in [
            "Fulano1\nstop",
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
                montar_acao("ban", "Fulano1", Some(motivo)).is_err(),
                "aceitou {motivo:?}"
            );
        }
        let longo = "a".repeat(TAMANHO_MAXIMO_TEXTO + 1);
        assert!(montar_acao("kick", "Fulano1", Some(&longo)).is_err());
        assert!(montar_acao("stop", "Fulano1", None).is_err());
        assert!(montar_acao("op Fulano1\nstop", "Fulano1", None).is_err());
    }

    #[test]
    fn ban_e_pardon_ligados_levam_operador_e_whitelist_junto() {
        let textos = |acao: &str| -> Vec<String> {
            comandos_da_acao(acao, "Fulano1", Some("grief"))
                .unwrap()
                .iter()
                .map(|c| c.as_str().to_string())
                .collect()
        };
        assert_eq!(
            textos("ban"),
            [
                "ban Fulano1 grief",
                "deop Fulano1",
                "whitelist remove Fulano1"
            ]
        );
        assert_eq!(
            textos("pardon"),
            ["pardon Fulano1", "whitelist add Fulano1"]
        );
        assert_eq!(textos("op"), ["op Fulano1"]);
        assert!(comandos_da_acao("ban", "Fulano1\nstop", None).is_err());
    }

    #[test]
    fn desligado_grava_nos_arquivos_e_recusa_kick() {
        use crate::servidor::listas_arquivo::Perfil;
        struct SemRede;
        impl BuscaPerfil for SemRede {
            fn buscar(&self, _: &NomeJogador) -> Result<Option<Perfil>, String> {
                Ok(Some(Perfil {
                    uuid: "069a79f4-44e9-4726-a5be-fca90e38aaf5".into(),
                    nome: "Fulano1".into(),
                }))
            }
        }
        let p = std::env::temp_dir().join(format!("painel-acao-arquivos-{}", std::process::id()));
        let _ = std::fs::remove_dir_all(&p);
        std::fs::create_dir_all(&p).unwrap();
        let texto = acao_nos_arquivos(&p, "ban", "Fulano1", Some("grief"), &SemRede).unwrap();
        assert_eq!(texto, "Fulano1 banido. Vale quando o servidor ligar.");
        let banidos = std::fs::read_to_string(p.join("banned-players.json")).unwrap();
        assert!(banidos.contains("\"reason\": \"grief\""));
        let erro = acao_nos_arquivos(&p, "kick", "Fulano1", None, &SemRede).unwrap_err();
        assert!(erro.contains("desligado"));
        assert!(acao_nos_arquivos(&p, "stop", "Fulano1", None, &SemRede).is_err());
        assert!(acao_nos_arquivos(&p, "ban", "Fulano1", Some("a\nop x"), &SemRede).is_err());
        std::fs::remove_dir_all(p).unwrap();
    }

    #[test]
    fn recusa_a_lista_de_nomes_maliciosos() {
        use crate::servidor::maliciosas::maliciosas;
        for nome in maliciosas("nomesJogador") {
            assert!(
                montar_acao("kick", &nome, None).is_err(),
                "aceitou {nome:?}"
            );
            assert!(
                mudanca_da_acao("ban", &nome, None).is_err(),
                "aceitou {nome:?}"
            );
        }
    }

    fn pasta_props(nome: &str, conteudo: &str) -> PathBuf {
        let p = std::env::temp_dir().join(format!("painel-wl-{nome}-{}", std::process::id()));
        let _ = fs::remove_dir_all(&p);
        fs::create_dir_all(&p).unwrap();
        fs::write(p.join(ARQUIVO), conteudo).unwrap();
        p
    }

    fn copias(base: &Path) -> usize {
        fs::read_dir(base.join(crate::servidor::copia::PASTA_COPIAS))
            .map(|d| d.count())
            .unwrap_or(0)
    }

    #[test]
    fn cada_acao_vira_a_mudanca_certa_nos_arquivos() {
        let casos = [
            ("whitelist_adicionar", Mudanca::AdicionarWhitelist),
            ("whitelist_remover", Mudanca::RemoverWhitelist),
            ("op", Mudanca::DarOp),
            ("deop", Mudanca::TirarOp),
            ("pardon", Mudanca::Perdoar),
            ("ban", Mudanca::Banir(None)),
        ];
        for (acao, esperada) in casos {
            let (mudanca, nome) = mudanca_da_acao(acao, "Fulano1", None).unwrap();
            assert_eq!(mudanca, esperada, "{acao}");
            assert_eq!(nome.as_str(), "Fulano1");
        }
        let (ban, _) = mudanca_da_acao("ban", "Fulano1", Some("griefing")).unwrap();
        assert!(matches!(ban, Mudanca::Banir(Some(m)) if m.as_str() == "griefing"));
    }

    #[test]
    fn ligado_pelo_painel_ou_fora_dele() {
        struct Mudo;
        impl crate::servidor::processo::Ouvinte for Mudo {
            fn estado(&self, _: crate::servidor::processo::Estado) {}
        }
        let g = Gerenciador::novo(Box::new(Mudo));
        let p = pasta_props("ligado", "server-port=0\n");
        assert!(!ligado(&g, &p), "sem processo e sem ninguém na porta");
        let ouvindo = std::net::TcpListener::bind("127.0.0.1:0").unwrap();
        let porta = ouvindo.local_addr().unwrap().port();
        fs::write(p.join(ARQUIVO), format!("server-port={porta}\n")).unwrap();
        assert!(ligado(&g, &p), "ligado fora do painel");
        fs::remove_dir_all(p).unwrap();
    }

    #[test]
    fn whitelist_desligado_aceita_arquivo_no_limite() {
        let mut conteudo = String::from("white-list=false\n#");
        conteudo.push_str(&"x".repeat(256 * 1024 - conteudo.len()));
        let p = pasta_props("limite", &conteudo);
        assert!(whitelist_no_arquivo(&p, true).is_ok());
        assert!(
            fs::read_to_string(p.join(ARQUIVO))
                .unwrap()
                .starts_with("white-list=true\n")
        );
        fs::remove_dir_all(p).unwrap();
    }

    #[test]
    fn whitelist_desligado_muda_so_a_linha_white_list() {
        let original = "#Minecraft server properties\r\nmotd=Servidor \\u00e9 nosso\r\nwhite-list=false\r\nrcon.password=segredo\r\nmax-players=5\r\n";
        let p = pasta_props("linha", original);
        let texto = whitelist_no_arquivo(&p, true).unwrap();
        assert!(texto.contains("ligada"), "{texto}");
        let novo = fs::read_to_string(p.join(ARQUIVO)).unwrap();
        assert_eq!(
            novo,
            original.replace("white-list=false", "white-list=true")
        );
        assert_eq!(copias(&p), 1, "cópia antes de gravar");
        // Sem mudança, nem grava nem copia de novo.
        whitelist_no_arquivo(&p, true).unwrap();
        assert_eq!(copias(&p), 1);
        whitelist_no_arquivo(&p, false).unwrap();
        assert_eq!(fs::read_to_string(p.join(ARQUIVO)).unwrap(), original);
        fs::remove_dir_all(p).unwrap();
    }

    #[test]
    fn whitelist_desligado_sem_a_chave_acrescenta_no_fim() {
        let p = pasta_props("sem-chave", "motd=oi\n");
        whitelist_no_arquivo(&p, true).unwrap();
        assert_eq!(
            fs::read_to_string(p.join(ARQUIVO)).unwrap(),
            "motd=oi\nwhite-list=true\n"
        );
        fs::remove_dir_all(p).unwrap();
    }

    #[test]
    fn whitelist_desligado_recusa_arquivo_grande_ou_ausente() {
        let p = pasta_props("grande", &"x".repeat(300 * 1024));
        assert!(whitelist_no_arquivo(&p, true).is_err());
        fs::remove_file(p.join(ARQUIVO)).unwrap();
        let erro = whitelist_no_arquivo(&p, true).unwrap_err();
        assert!(
            !erro.contains(&*p.to_string_lossy()),
            "não mostra o caminho: {erro}"
        );
        assert_eq!(copias(&p), 0);
        fs::remove_dir_all(p).unwrap();
    }

    #[cfg(unix)]
    #[test]
    fn whitelist_desligado_nao_segue_link() {
        let p = pasta_props("link", "");
        let fora = pasta_props("link-fora", "white-list=false\n");
        fs::remove_file(p.join(ARQUIVO)).unwrap();
        std::os::unix::fs::symlink(fora.join(ARQUIVO), p.join(ARQUIVO)).unwrap();
        assert!(whitelist_no_arquivo(&p, true).is_err());
        assert_eq!(
            fs::read_to_string(fora.join(ARQUIVO)).unwrap(),
            "white-list=false\n"
        );
        fs::remove_dir_all(p).unwrap();
        fs::remove_dir_all(fora).unwrap();
    }
}
