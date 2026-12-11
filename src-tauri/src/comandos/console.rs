//! Comando do console: envia ao servidor pela entrada do processo (quando o painel o iniciou)
//! ou, como reserva, pelo RCON em 127.0.0.1 (quando ele já rodava fora do painel).

use std::path::Path;
use std::sync::Arc;
use std::time::Duration;

use tauri::{AppHandle, State};

use crate::comandos::config::{arquivo, obter_em};
use crate::comandos::historico::registrar;
use crate::seguranca::nivel;
use crate::servidor::comando::Comando;
use crate::servidor::log::classificar;
use crate::servidor::processo::Gerenciador;
use crate::servidor::propriedades;
use crate::servidor::rcon::{PORTA_PADRAO, Rcon};

/// Quanto esperar pela primeira linha da resposta, e o silêncio que encerra a resposta.
pub const ESPERA_RESPOSTA: Duration = Duration::from_secs(5);
pub const SILENCIO_RESPOSTA: Duration = Duration::from_millis(300);

/// Envia um comando já validado pelo caminho disponível e devolve a resposta em texto limpo.
///
/// A senha do RCON é lida do `server.properties` só aqui, na hora do uso, e nunca volta em
/// erro nem em resposta.
pub fn enviar_com(
    gerenciador: &Gerenciador,
    comando: &Comando,
    pasta_servidor: Option<&Path>,
    espera: Duration,
) -> Result<String, String> {
    let linhas = if gerenciador.tem_processo() {
        gerenciador.enviar(comando, espera, SILENCIO_RESPOSTA, false)?
    } else {
        let pasta = pasta_servidor
            .ok_or_else(|| String::from("Configure a pasta do servidor para usar o RCON."))?;
        vec![pelo_rcon(pasta, comando, espera)?]
    };
    Ok(linhas
        .iter()
        .map(|l| classificar(l).texto)
        .collect::<Vec<_>>()
        .join("\n"))
}

fn pelo_rcon(pasta: &Path, comando: &Comando, espera: Duration) -> Result<String, String> {
    let props = propriedades::ler_da_pasta(pasta)?;
    if props.get("enable-rcon").map(String::as_str) != Some("true") {
        return Err("O servidor não foi iniciado pelo painel e o RCON está desligado.".into());
    }
    let porta = props
        .get("rcon.port")
        .and_then(|p| p.parse().ok())
        .unwrap_or(PORTA_PADRAO);
    let senha = props.get("rcon.password").map(String::as_str).unwrap_or("");
    Rcon::conectar(porta, senha, espera)?.comando(comando)
}

/// Console livre: o texto passa por `normalizar` antes de sair daqui.
#[tauri::command]
pub async fn enviar_comando(
    app: AppHandle,
    gerenciador: State<'_, Arc<Gerenciador>>,
    comando: String,
) -> Result<String, String> {
    nivel::exigir("enviar_comando")?;
    let comando = match Comando::livre(&comando) {
        Ok(c) => c,
        Err(erro) => {
            let resultado = Err(erro);
            registrar::<()>("enviar_comando", &resultado, "comando recusado");
            return resultado.map(|()| String::new());
        }
    };
    let pasta = arquivo(&app)
        .ok()
        .map(|a| obter_em(&a).pasta_servidor)
        .filter(|p| !p.is_empty());
    let gerenciador = Arc::clone(&gerenciador);
    let texto = comando.as_str().to_string();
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
    registrar("enviar_comando", &resultado, &texto);
    resultado
}

#[cfg(test)]
mod testes {
    use super::*;
    use crate::servidor::processo::{Estado, Ouvinte};
    use crate::servidor::rcon::{Pacote, TIPO_RESPOSTA, codificar, ler};
    use std::fs;
    use std::io::Write;
    use std::net::TcpListener;
    use std::path::PathBuf;
    use std::thread;

    const SENHA: &str = "Rc0n-senha-forte-7Hq2xP";

    struct Mudo;
    impl Ouvinte for Mudo {
        fn estado(&self, _: Estado) {}
    }

    /// RCON falso que aceita só a senha certa e responde `list` e `save-all`.
    fn rcon_falso() -> u16 {
        let ouvinte = TcpListener::bind("127.0.0.1:0").unwrap();
        let porta = ouvinte.local_addr().unwrap().port();
        thread::spawn(move || {
            for conexao in ouvinte.incoming().take(8) {
                let mut c = conexao.unwrap();
                thread::spawn(move || {
                    while let Ok(p) = ler(&mut c) {
                        let (id, corpo) = match (p.tipo, p.corpo.as_slice()) {
                            (3, s) if s == SENHA.as_bytes() => (p.id, String::new()),
                            (3, _) => (-1, String::new()),
                            (_, b"list") => {
                                (p.id, "There are 0 of a max of 10 players online:".into())
                            }
                            (_, b"save-all") => (p.id, "Saved the game".into()),
                            (_, outro) => (p.id, format!("eco {}", String::from_utf8_lossy(outro))),
                        };
                        let resposta = Pacote {
                            id,
                            tipo: if p.tipo == 3 { 2 } else { TIPO_RESPOSTA },
                            corpo: corpo.into_bytes(),
                        };
                        if c.write_all(&codificar(&resposta)).is_err() {
                            break;
                        }
                    }
                });
            }
        });
        porta
    }

    fn pasta(nome: &str, props: &str) -> PathBuf {
        let p = std::env::temp_dir().join(format!("painel-console-{nome}-{}", std::process::id()));
        let _ = fs::remove_dir_all(&p);
        fs::create_dir_all(&p).unwrap();
        fs::write(p.join("server.properties"), props).unwrap();
        p
    }

    fn cmd(t: &str) -> Comando {
        Comando::livre(t).unwrap()
    }

    #[test]
    fn list_say_e_save_all_pelo_rcon() {
        let porta = rcon_falso();
        let p = pasta(
            "rcon",
            &format!("enable-rcon=true\nrcon.port={porta}\nrcon.password={SENHA}\n"),
        );
        let g = Gerenciador::novo(Box::new(Mudo));
        let espera = Duration::from_secs(2);
        assert!(
            enviar_com(&g, &cmd("list"), Some(&p), espera)
                .unwrap()
                .contains("players online")
        );
        assert_eq!(
            enviar_com(&g, &cmd("save-all"), Some(&p), espera).unwrap(),
            "Saved the game"
        );
        assert_eq!(
            enviar_com(&g, &cmd("say oi"), Some(&p), espera).unwrap(),
            "eco say oi"
        );
        fs::remove_dir_all(p).unwrap();
    }

    #[test]
    fn senha_nunca_aparece_em_nenhuma_saida() {
        let porta = rcon_falso();
        let g = Gerenciador::novo(Box::new(Mudo));
        let espera = Duration::from_millis(500);
        let fechada = TcpListener::bind("127.0.0.1:0")
            .unwrap()
            .local_addr()
            .unwrap()
            .port();
        let mut saidas = Vec::new();
        for (nome, props) in [
            (
                "errada",
                format!("enable-rcon=true\nrcon.port={porta}\nrcon.password=errada-{SENHA}\n"),
            ),
            (
                "certa",
                format!("enable-rcon=true\nrcon.port={porta}\nrcon.password={SENHA}\n"),
            ),
            (
                "fechada",
                format!("enable-rcon=true\nrcon.port={fechada}\nrcon.password={SENHA}\n"),
            ),
            (
                "desligado",
                format!("enable-rcon=false\nrcon.password={SENHA}\n"),
            ),
            ("vazia", "enable-rcon=true\nrcon.password=\n".to_string()),
        ] {
            let p = pasta(nome, &props);
            for c in ["list", "say teste", "save-all"] {
                saidas.push(format!("{:?}", enviar_com(&g, &cmd(c), Some(&p), espera)));
            }
            fs::remove_dir_all(p).unwrap();
        }
        assert!(saidas.iter().any(|s| s.contains("recusou")));
        assert!(saidas.iter().any(|s| s.contains("Saved the game")));
        for saida in &saidas {
            assert!(!saida.contains(SENHA), "a senha vazou em {saida}");
        }
    }

    #[test]
    fn sem_processo_e_sem_pasta_explica_o_que_falta() {
        let g = Gerenciador::novo(Box::new(Mudo));
        let erro = enviar_com(&g, &cmd("list"), None, Duration::from_millis(100)).unwrap_err();
        assert!(erro.contains("pasta do servidor"));
    }

    #[cfg(unix)]
    #[test]
    fn com_processo_do_painel_usa_a_entrada_do_processo() {
        use std::os::unix::fs::PermissionsExt;
        let p = pasta("stdin", "enable-rcon=false\n");
        let script = p.join("java-falso");
        fs::write(&script, "#!/bin/sh\necho '[20:10:00] [Server thread/INFO]: Done (1s)! For help, type \"help\"'\nwhile read l; do [ \"$l\" = stop ] && exit 0; echo \"[20:12:00] [Server thread/INFO]: §aresposta $l\"; done\n").unwrap();
        fs::set_permissions(&script, fs::Permissions::from_mode(0o755)).unwrap();
        for _ in 0..100 {
            if std::process::Command::new(&script)
                .stdin(std::process::Stdio::null())
                .stdout(std::process::Stdio::null())
                .status()
                .is_ok()
            {
                break;
            }
            thread::sleep(Duration::from_millis(20));
        }
        let g = Gerenciador::novo(Box::new(Mudo));
        g.iniciar(&script, &[], &p, false).unwrap();
        assert!(g.aguardar_fora_de(Estado::Iniciando, Duration::from_secs(5)));
        assert_eq!(
            enviar_com(&g, &cmd("list"), Some(&p), Duration::from_secs(3)).unwrap(),
            "resposta list"
        );
        assert_eq!(g.parar(Duration::from_secs(5)), Ok(true));
        fs::remove_dir_all(p).unwrap();
    }
}
