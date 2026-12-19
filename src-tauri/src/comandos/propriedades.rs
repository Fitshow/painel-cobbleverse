//! Comando `salvar_propriedades` (A): grava no `server.properties` só as chaves permitidas e diz
//! quais mudanças só valem depois de reiniciar.

use std::collections::BTreeMap;
use std::fs;
use std::path::{Path, PathBuf};
use std::sync::Arc;
use std::time::{Duration, SystemTime};

use serde::Serialize;
use tauri::{AppHandle, State};

use crate::comandos::config::{arquivo, obter_em};
use crate::comandos::console::enviar_com;
use crate::comandos::historico::registrar;
use crate::comandos::servidor::mundo_e_porta;
use crate::seguranca::caminho::resolver_dentro;
use crate::seguranca::nivel;
use crate::servidor::comando::Comando;
use crate::servidor::copia::gravar_com_copia;
use crate::servidor::processo::{Estado, Gerenciador, ja_rodando};
use crate::servidor::propriedades::{ARQUIVO, aplicar, comando_ao_vivo, regra};

/// Quanto esperar a resposta de um comando aplicado ao vivo.
const ESPERA_AO_VIVO: Duration = Duration::from_secs(2);
/// Tamanho máximo do `server.properties` lido para gravar.
const LEITURA_MAXIMA: u64 = 256 * 1024;

/// O que mudou e o que só vale depois de reiniciar o servidor.
#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ResultadoPropriedades {
    pub alteradas: Vec<String>,
    pub precisa_reiniciar: Vec<String>,
}

fn base(app: &AppHandle) -> Result<PathBuf, String> {
    let config = obter_em(&arquivo(app)?);
    if config.pasta_servidor.trim().is_empty() {
        return Err("Configure a pasta do servidor primeiro.".into());
    }
    Ok(PathBuf::from(config.pasta_servidor))
}

/// Grava as mudanças com cópia antes. Com o servidor ligado pelo painel, aplica na hora o que
/// tem comando (dificuldade e modo padrão); o resto, com o servidor ligado, só vale ao reiniciar.
pub fn salvar_em(
    base: &Path,
    gerenciador: &Gerenciador,
    mudancas: &BTreeMap<String, String>,
) -> Result<ResultadoPropriedades, String> {
    let caminho = resolver_dentro(base, ARQUIVO)?;
    let erro_leitura = || format!("Não foi possível ler o {ARQUIVO} do servidor.");
    let meta = fs::metadata(&caminho).map_err(|_| erro_leitura())?;
    if !meta.is_file() || meta.len() > LEITURA_MAXIMA {
        return Err(erro_leitura());
    }
    let conteudo = fs::read_to_string(&caminho).map_err(|_| erro_leitura())?;
    let (novo, alteradas) = aplicar(&conteudo, mudancas)?;
    if alteradas.is_empty() {
        return Ok(ResultadoPropriedades {
            alteradas,
            precisa_reiniciar: Vec::new(),
        });
    }
    gravar_com_copia(base, ARQUIVO, novo.as_bytes(), SystemTime::now())?;

    let pelo_painel = gerenciador.tem_processo() && gerenciador.estado() == Estado::Online;
    let (mundo, porta) = mundo_e_porta(base);
    let ligado = pelo_painel || ja_rodando(base, &mundo, porta);
    let mut precisa_reiniciar = Vec::new();
    if ligado {
        for chave in &alteradas {
            let valor = mudancas.get(chave).map(|v| v.trim()).unwrap_or_default();
            let aplicado = pelo_painel
                && regra(chave).is_some_and(|r| r.ao_vivo)
                && comando_ao_vivo(chave, valor)
                    .and_then(|c| Comando::livre(&c).ok())
                    .is_some_and(|c| {
                        enviar_com(gerenciador, &c, Some(base), ESPERA_AO_VIVO).is_ok()
                    });
            if !aplicado {
                precisa_reiniciar.push(chave.clone());
            }
        }
    }
    Ok(ResultadoPropriedades {
        alteradas,
        precisa_reiniciar,
    })
}

/// Grava as chaves permitidas do `server.properties` (nível A).
#[tauri::command]
pub async fn salvar_propriedades(
    app: AppHandle,
    gerenciador: State<'_, Arc<Gerenciador>>,
    mudancas: BTreeMap<String, String>,
) -> Result<ResultadoPropriedades, String> {
    nivel::exigir("salvar_propriedades")?;
    let gerenciador = Arc::clone(&gerenciador);
    let resultado = tauri::async_runtime::spawn_blocking(move || {
        salvar_em(&base(&app)?, &gerenciador, &mudancas)
    })
    .await
    .unwrap_or_else(|_| Err("Não foi possível salvar o server.properties.".into()));
    let detalhe = resultado
        .as_ref()
        .map(|r| r.alteradas.join(", "))
        .unwrap_or_default();
    registrar("salvar_propriedades", &resultado, &detalhe);
    resultado
}

#[cfg(test)]
mod testes {
    use super::*;
    use crate::servidor::processo::Ouvinte;

    struct Mudo;
    impl Ouvinte for Mudo {
        fn estado(&self, _: Estado) {}
    }

    fn pasta(nome: &str, conteudo: &str) -> PathBuf {
        let p = std::env::temp_dir().join(format!("painel-props-{nome}-{}", std::process::id()));
        let _ = fs::remove_dir_all(&p);
        fs::create_dir_all(&p).unwrap();
        fs::write(p.join(ARQUIVO), conteudo).unwrap();
        p
    }

    fn mapa(pares: &[(&str, &str)]) -> BTreeMap<String, String> {
        pares
            .iter()
            .map(|(c, v)| (c.to_string(), v.to_string()))
            .collect()
    }

    #[test]
    fn com_servidor_desligado_grava_com_copia_e_nada_precisa_reiniciar() {
        let base = pasta(
            "desligado",
            "#x\nserver-port=0\ndifficulty=easy\nmax-players=20\n",
        );
        let g = Gerenciador::novo(Box::new(Mudo));
        let r = salvar_em(
            &base,
            &g,
            &mapa(&[("difficulty", "hard"), ("max-players", "20")]),
        )
        .unwrap();
        assert_eq!(r.alteradas, ["difficulty"]);
        assert!(r.precisa_reiniciar.is_empty());
        assert_eq!(
            fs::read_to_string(base.join(ARQUIVO)).unwrap(),
            "#x\nserver-port=0\ndifficulty=hard\nmax-players=20\n"
        );
        assert!(base.join("backups/painel").is_dir());
        let nada = salvar_em(&base, &g, &mapa(&[("difficulty", "hard")])).unwrap();
        assert!(nada.alteradas.is_empty());
        fs::remove_dir_all(base).unwrap();
    }

    #[test]
    fn com_servidor_ligado_fora_do_painel_tudo_precisa_reiniciar() {
        let ouvindo = std::net::TcpListener::bind("127.0.0.1:0").unwrap();
        let porta = ouvindo.local_addr().unwrap().port();
        let base = pasta(
            "fora",
            &format!("server-port={porta}\ndifficulty=easy\npvp=true\n"),
        );
        let g = Gerenciador::novo(Box::new(Mudo));
        let r = salvar_em(
            &base,
            &g,
            &mapa(&[("difficulty", "hard"), ("pvp", "false")]),
        )
        .unwrap();
        assert_eq!(r.precisa_reiniciar, ["difficulty", "pvp"]);
        drop(ouvindo);
        fs::remove_dir_all(base).unwrap();
    }

    #[test]
    fn seguranca_chave_proibida_nao_grava_nada() {
        let original = "enable-rcon=false\nrcon.password=x\ndifficulty=easy\n";
        let base = pasta("proibida", original);
        let g = Gerenciador::novo(Box::new(Mudo));
        for mudanca in [
            mapa(&[("enable-rcon", "true")]),
            mapa(&[("rcon.password", "nova")]),
            mapa(&[("difficulty", "hard"), ("level-name", "../fora")]),
            mapa(&[("motd", "oi\nenable-rcon=true")]),
        ] {
            assert!(salvar_em(&base, &g, &mudanca).is_err());
        }
        assert_eq!(fs::read_to_string(base.join(ARQUIVO)).unwrap(), original);
        assert!(!base.join("backups").exists());
        fs::remove_dir_all(base).unwrap();
    }

    #[test]
    fn sem_arquivo_e_erro_sem_caminho() {
        let base = pasta("sem", "");
        fs::remove_file(base.join(ARQUIVO)).unwrap();
        let g = Gerenciador::novo(Box::new(Mudo));
        let erro = salvar_em(&base, &g, &mapa(&[("pvp", "true")])).unwrap_err();
        assert_eq!(
            erro,
            "Não foi possível ler o server.properties do servidor."
        );
        fs::remove_dir_all(base).unwrap();
    }

    #[test]
    fn grava_arquivo_no_limite_e_recusa_um_byte_a_mais() {
        let mut conteudo = String::from("server-port=0\ndifficulty=easy\n#");
        conteudo.push_str(&"x".repeat(256 * 1024 - conteudo.len()));
        let base = pasta("limite", &conteudo);
        let g = Gerenciador::novo(Box::new(Mudo));
        let r = salvar_em(&base, &g, &mapa(&[("difficulty", "hard")])).unwrap();
        assert_eq!(r.alteradas, ["difficulty"]);

        fs::write(base.join(ARQUIVO), format!("{conteudo}x")).unwrap();
        let erro = salvar_em(&base, &g, &mapa(&[("difficulty", "easy")])).unwrap_err();
        assert_eq!(
            erro,
            "Não foi possível ler o server.properties do servidor."
        );
        fs::remove_dir_all(base).unwrap();
    }

    #[cfg(unix)]
    #[test]
    fn com_servidor_ligado_pelo_painel_dificuldade_vale_na_hora() {
        use std::os::unix::fs::PermissionsExt;
        use std::process::{Command, Stdio};

        let base = pasta("painel", "server-port=0\ndifficulty=easy\npvp=true\n");
        let script = base.join("java-falso");
        fs::write(
            &script,
            "#!/bin/sh\necho '[20:10:00] [Server thread/INFO]: Done (1s)! For help, type \"help\"'\nwhile read l; do\n  [ \"$l\" = stop ] && exit 0\n  echo \"[20:12:00] [Server thread/INFO]: ok $l\"\ndone\n",
        )
        .unwrap();
        fs::set_permissions(&script, fs::Permissions::from_mode(0o755)).unwrap();
        for _ in 0..100 {
            if Command::new(&script)
                .stdin(Stdio::null())
                .stdout(Stdio::null())
                .status()
                .is_ok()
            {
                break;
            }
            std::thread::sleep(Duration::from_millis(20));
        }
        let g = Gerenciador::novo(Box::new(Mudo));
        g.iniciar(&script, &[], &base, false).unwrap();
        assert!(g.aguardar_fora_de(Estado::Iniciando, Duration::from_secs(5)));
        let r = salvar_em(
            &base,
            &g,
            &mapa(&[("difficulty", "hard"), ("pvp", "false")]),
        )
        .unwrap();
        assert_eq!(r.alteradas, ["difficulty", "pvp"]);
        assert_eq!(r.precisa_reiniciar, ["pvp"]);
        assert_eq!(g.parar(Duration::from_secs(5)), Ok(true));
        fs::remove_dir_all(base).unwrap();
    }
}
