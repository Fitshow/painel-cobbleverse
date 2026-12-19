//! Comandos `listar_pacotes` (V), `alternar_pacote` (A) e `adicionar_mod` (A) de mods e datapacks.

use std::collections::BTreeSet;
use std::fs;
use std::path::{Path, PathBuf};
use std::sync::Arc;
use std::time::SystemTime;

use serde::Serialize;

use tauri::{AppHandle, State};

use crate::comandos::config::{arquivo, obter_em};
use crate::comandos::historico::registrar;
use crate::comandos::servidor::mundo_e_porta;
use crate::seguranca::nivel;
use crate::servidor::mods::{Pacote, TipoPacote, listar, mover, nomes_atuais};
use crate::servidor::novo_mod::{
    Conflito, ModNovo, conferir, conflitos, gravar, instalados, ler_jar, sha256_valido,
};
use crate::servidor::processo::{Gerenciador, ja_rodando};

/// Arquivo da lista base, ao lado da configuração do painel.
const ARQUIVO_BASE: &str = "mods-base.json";
const LEITURA_MAXIMA: u64 = 1024 * 1024;

fn base(app: &AppHandle) -> Result<PathBuf, String> {
    let config = obter_em(&arquivo(app)?);
    if config.pasta_servidor.trim().is_empty() {
        return Err("Configure a pasta do servidor primeiro.".into());
    }
    Ok(PathBuf::from(config.pasta_servidor))
}

/// Lista base gravada; na primeira vez, grava o que está instalado agora (o modpack).
pub fn lista_base(
    caminho: &Path,
    servidor: &Path,
    mundo: &str,
) -> Result<BTreeSet<String>, String> {
    let lida = fs::metadata(caminho)
        .ok()
        .filter(|m| m.is_file() && m.len() <= LEITURA_MAXIMA)
        .and_then(|_| fs::read_to_string(caminho).ok())
        .and_then(|t| serde_json::from_str::<BTreeSet<String>>(&t).ok());
    if let Some(lista) = lida {
        return Ok(lista);
    }
    let atual = nomes_atuais(servidor, mundo)?;
    if let Some(pasta) = caminho.parent() {
        let _ = fs::create_dir_all(pasta);
    }
    let json = serde_json::to_string_pretty(&atual).map_err(|e| e.to_string())?;
    fs::write(caminho, json)
        .map_err(|_| String::from("Não foi possível gravar a lista base dos mods."))?;
    Ok(atual)
}

/// Liga ou desliga: só com o servidor desligado, inclusive fora do painel.
pub fn alternar_em(
    servidor: &Path,
    gerenciador: &Gerenciador,
    tipo: TipoPacote,
    arquivo: &str,
    ligar: bool,
) -> Result<(), String> {
    let (mundo, porta) = mundo_e_porta(servidor);
    if gerenciador.tem_processo() || ja_rodando(servidor, &mundo, porta) {
        return Err("Desligue o servidor antes de ligar ou desligar mods e datapacks.".into());
    }
    mover(servidor, &mundo, tipo, arquivo, ligar)
}

/// Mods e datapacks, ligados e desligados, com origem e o que o cliente também precisa.
#[tauri::command]
pub fn listar_pacotes(app: AppHandle) -> Result<Vec<Pacote>, String> {
    nivel::exigir("listar_pacotes")?;
    let servidor = base(&app)?;
    let (mundo, _) = mundo_e_porta(&servidor);
    let caminho_base = arquivo(&app)?.with_file_name(ARQUIVO_BASE);
    let lista = lista_base(&caminho_base, &servidor, &mundo)?;
    listar(&servidor, &mundo, &lista)
}

/// Liga ou desliga um mod ou datapack (nível A).
#[tauri::command]
pub fn alternar_pacote(
    app: AppHandle,
    gerenciador: State<'_, Arc<Gerenciador>>,
    tipo: TipoPacote,
    arquivo: String,
    ligar: bool,
) -> Result<(), String> {
    nivel::exigir("alternar_pacote")?;
    let resultado = base(&app).and_then(|s| alternar_em(&s, &gerenciador, tipo, &arquivo, ligar));
    let detalhe = format!("{} {arquivo}", if ligar { "ligar" } else { "desligar" });
    registrar("alternar_pacote", &resultado, &detalhe);
    resultado
}

/// Resultado de `adicionar_mod`: o que o `.jar` é, os conflitos e se foi gravado.
#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ResultadoNovoMod {
    pub novo: ModNovo,
    pub conflitos: Vec<Conflito>,
    /// `false` enquanto a pessoa não confirmou o arquivo.
    pub gravado: bool,
}

/// Confere o `.jar` arrastado e copia para `mods`. Sem `confirmado`, nunca grava: devolve nome,
/// tamanho, SHA-256 e conflitos para o painel pedir confirmação. Com ele, só grava se for o SHA-256
/// do arquivo lido agora (o arquivo não pode ter sido trocado depois da conferência), substituindo
/// o que houver em conflito. Só com o servidor desligado.
pub fn adicionar_em(
    servidor: &Path,
    gerenciador: &Gerenciador,
    caminho: &Path,
    confirmado: Option<&str>,
    agora: SystemTime,
) -> Result<ResultadoNovoMod, String> {
    if confirmado.is_some_and(|h| !sha256_valido(h)) {
        return Err("Confirmação inválida. Solte o .jar de novo.".into());
    }
    let (mundo, porta) = mundo_e_porta(servidor);
    if gerenciador.tem_processo() || ja_rodando(servidor, &mundo, porta) {
        return Err("Desligue o servidor antes de adicionar mods.".into());
    }
    let (nome, bytes) = ler_jar(caminho)?;
    let novo = conferir(&nome, &bytes)?;
    let (com_id, nomes) = instalados(servidor)?;
    let conflitos = conflitos(&novo, &com_id, &nomes);
    let Some(confirmado) = confirmado else {
        return Ok(ResultadoNovoMod {
            novo,
            conflitos,
            gravado: false,
        });
    };
    if confirmado != novo.sha256 {
        return Err("O arquivo mudou depois da conferência. Solte o .jar de novo.".into());
    }
    gravar(servidor, &novo, &bytes, &conflitos, true, agora)?;
    Ok(ResultadoNovoMod {
        novo,
        conflitos,
        gravado: true,
    })
}

/// Adiciona um mod arrastando o `.jar` (nível A). `caminho` é o arquivo solto na janela.
#[tauri::command]
pub fn adicionar_mod(
    app: AppHandle,
    gerenciador: State<'_, Arc<Gerenciador>>,
    caminho: String,
    sha256_confirmado: Option<String>,
) -> Result<ResultadoNovoMod, String> {
    nivel::exigir("adicionar_mod")?;
    let resultado = base(&app).and_then(|s| {
        adicionar_em(
            &s,
            &gerenciador,
            Path::new(&caminho),
            sha256_confirmado.as_deref(),
            SystemTime::now(),
        )
    });
    let detalhe = match &resultado {
        Ok(r) => format!(
            "{} {}",
            r.novo.arquivo,
            if r.gravado {
                "gravado"
            } else {
                "esperando confirmação"
            }
        ),
        Err(_) => String::from("recusado"),
    };
    registrar("adicionar_mod", &resultado, &detalhe);
    resultado
}

#[cfg(test)]
mod testes {
    use super::*;
    use crate::servidor::mods::Origem;
    use crate::servidor::processo::{Estado, Ouvinte};

    struct Mudo;
    impl Ouvinte for Mudo {
        fn estado(&self, _: Estado) {}
    }

    fn pasta(nome: &str) -> PathBuf {
        let p = std::env::temp_dir().join(format!("painel-cmd-mods-{nome}-{}", std::process::id()));
        let _ = fs::remove_dir_all(&p);
        fs::create_dir_all(p.join("mods")).unwrap();
        p
    }

    #[test]
    fn lista_base_gravada_na_primeira_vez() {
        let s = pasta("base");
        fs::write(s.join("mods/cobblemon.jar"), b"jar").unwrap();
        let caminho = s.join("app/mods-base.json");
        let primeira = lista_base(&caminho, &s, "world").unwrap();
        assert!(primeira.contains("cobblemon.jar"));
        fs::write(s.join("mods/novo.jar"), b"jar").unwrap();
        let segunda = lista_base(&caminho, &s, "world").unwrap();
        assert_eq!(segunda, primeira);
        let lista = listar(&s, "world", &segunda).unwrap();
        let novo = lista.iter().find(|p| p.arquivo == "novo.jar").unwrap();
        assert_eq!(novo.origem, Origem::Servidor);
        fs::remove_dir_all(s).unwrap();
    }

    #[test]
    fn lista_base_ate_1_mb_e_lida_e_maior_e_refeita() {
        let s = pasta("base-limite");
        fs::write(s.join("mods/cobblemon.jar"), b"jar").unwrap();
        fs::create_dir_all(s.join("app")).unwrap();
        let caminho = s.join("app/mods-base.json");
        let mut gravada = String::from("[\"outro.jar\"]");
        gravada.push_str(&" ".repeat(1024 * 1024 - gravada.len()));
        fs::write(&caminho, &gravada).unwrap();
        let lida = lista_base(&caminho, &s, "world").unwrap();
        assert_eq!(lida, BTreeSet::from(["outro.jar".to_string()]));

        fs::write(&caminho, format!("{gravada} ")).unwrap();
        let refeita = lista_base(&caminho, &s, "world").unwrap();
        assert!(refeita.contains("cobblemon.jar"));
        assert!(!refeita.contains("outro.jar"));
        fs::remove_dir_all(s).unwrap();
    }

    #[test]
    fn mover_e_desfazer_com_servidor_desligado() {
        let s = pasta("mover");
        fs::write(s.join("server.properties"), "server-port=0\n").unwrap();
        fs::write(s.join("mods/chunky.jar"), b"jar").unwrap();
        let g = Gerenciador::novo(Box::new(Mudo));
        alternar_em(&s, &g, TipoPacote::Mod, "chunky.jar", false).unwrap();
        assert!(s.join("mods/removidos/chunky.jar").exists());
        alternar_em(&s, &g, TipoPacote::Mod, "chunky.jar", true).unwrap();
        assert!(s.join("mods/chunky.jar").exists());
        fs::remove_dir_all(s).unwrap();
    }

    #[test]
    fn seguranca_servidor_ligado_bloqueia() {
        let s = pasta("ligado");
        let ouvindo = std::net::TcpListener::bind("127.0.0.1:0").unwrap();
        let porta = ouvindo.local_addr().unwrap().port();
        fs::write(
            s.join("server.properties"),
            format!("server-port={porta}\n"),
        )
        .unwrap();
        fs::write(s.join("mods/chunky.jar"), b"jar").unwrap();
        let g = Gerenciador::novo(Box::new(Mudo));
        let erro = alternar_em(&s, &g, TipoPacote::Mod, "chunky.jar", false).unwrap_err();
        assert!(erro.contains("Desligue o servidor"));
        assert!(s.join("mods/chunky.jar").exists());
        drop(ouvindo);
        fs::remove_dir_all(s).unwrap();
    }

    fn jar_fabric(id: &str, versao: &str) -> Vec<u8> {
        crate::servidor::mods::testes::jar(&format!(
            r#"{{"id":"{id}","version":"{versao}","depends":{{"minecraft":"1.21.1"}}}}"#
        ))
    }

    #[test]
    fn adicionar_pede_confirmacao_no_conflito() {
        let s = pasta("adicionar");
        fs::write(s.join("server.properties"), "server-port=0\n").unwrap();
        fs::write(s.join("mods/meu-0.9.jar"), jar_fabric("meu", "0.9")).unwrap();
        let fora = s.join("Downloads");
        fs::create_dir_all(&fora).unwrap();
        fs::write(fora.join("meu 1.0.jar"), jar_fabric("meu", "1.0")).unwrap();
        let g = Gerenciador::novo(Box::new(Mudo));
        let caminho = fora.join("meu 1.0.jar");
        let agora = SystemTime::UNIX_EPOCH + std::time::Duration::from_secs(1_765_000_000);
        let primeiro = adicionar_em(&s, &g, &caminho, None, agora).unwrap();
        assert!(!primeiro.gravado);
        assert_eq!(primeiro.conflitos.len(), 1);
        assert!(!s.join("mods/meu_1.0.jar").exists());
        let hash = primeiro.novo.sha256.clone();
        let segundo = adicionar_em(&s, &g, &caminho, Some(&hash), agora).unwrap();
        assert!(segundo.gravado);
        assert!(s.join("mods/meu_1.0.jar").exists());
        assert!(!s.join("mods/meu-0.9.jar").exists());
        let json = serde_json::to_value(&segundo).unwrap();
        assert_eq!(json["novo"]["arquivo"], "meu_1.0.jar");
        assert_eq!(json["novo"]["sha256"], hash.as_str());
        assert_eq!(
            json["novo"]["tamanho"],
            fs::metadata(&caminho).unwrap().len()
        );
        assert_eq!(json["conflitos"][0]["tipo"], "mesmoId");
        fs::remove_dir_all(s).unwrap();
    }

    #[test]
    fn sem_conflito_tambem_pede_confirmacao_antes_de_copiar() {
        let s = pasta("adicionar-novo");
        fs::write(s.join("server.properties"), "server-port=0\n").unwrap();
        let caminho = s.join("outro.jar");
        fs::write(&caminho, jar_fabric("outro", "1")).unwrap();
        let g = Gerenciador::novo(Box::new(Mudo));
        let agora = SystemTime::now();
        let conferido = adicionar_em(&s, &g, &caminho, None, agora).unwrap();
        assert!(!conferido.gravado && conferido.conflitos.is_empty());
        assert!(!s.join("mods/outro.jar").exists(), "só copia depois do sim");
        let gravado = adicionar_em(&s, &g, &caminho, Some(&conferido.novo.sha256), agora).unwrap();
        assert!(gravado.gravado);
        assert_eq!(
            fs::read(s.join("mods/outro.jar")).unwrap(),
            fs::read(&caminho).unwrap()
        );
        fs::remove_dir_all(s).unwrap();
    }

    #[test]
    fn seguranca_arquivo_trocado_depois_da_conferencia_nao_e_copiado() {
        let s = pasta("adicionar-trocado");
        fs::write(s.join("server.properties"), "server-port=0\n").unwrap();
        let caminho = s.join("bom.jar");
        fs::write(&caminho, jar_fabric("bom", "1")).unwrap();
        let g = Gerenciador::novo(Box::new(Mudo));
        let agora = SystemTime::now();
        let conferido = adicionar_em(&s, &g, &caminho, None, agora).unwrap();
        // Entre a conferência e o clique, outro programa troca o arquivo.
        fs::write(&caminho, jar_fabric("bom", "2-adulterado")).unwrap();
        let erro = adicionar_em(&s, &g, &caminho, Some(&conferido.novo.sha256), agora).unwrap_err();
        assert!(erro.contains("mudou depois da conferência"), "{erro}");
        assert!(!s.join("mods/bom.jar").exists());
        for ruim in ["", "abc", "../../x", &conferido.novo.sha256.to_uppercase()] {
            let erro = adicionar_em(&s, &g, &caminho, Some(ruim), agora).unwrap_err();
            assert!(erro.contains("Confirmação inválida"), "{ruim}: {erro}");
        }
        assert!(!s.join("mods/bom.jar").exists());
        fs::remove_dir_all(s).unwrap();
    }

    #[test]
    fn seguranca_adicionar_com_servidor_ligado_bloqueia() {
        let s = pasta("adicionar-ligado");
        let ouvindo = std::net::TcpListener::bind("127.0.0.1:0").unwrap();
        let porta = ouvindo.local_addr().unwrap().port();
        fs::write(
            s.join("server.properties"),
            format!("server-port={porta}\n"),
        )
        .unwrap();
        fs::write(s.join("novo.jar"), jar_fabric("novo", "1")).unwrap();
        let g = Gerenciador::novo(Box::new(Mudo));
        let hash = crate::servidor::novo_mod::sha256_hex(&jar_fabric("novo", "1"));
        let erro =
            adicionar_em(&s, &g, &s.join("novo.jar"), Some(&hash), SystemTime::now()).unwrap_err();
        assert!(erro.contains("Desligue o servidor"));
        assert!(!s.join("mods/novo.jar").exists());
        drop(ouvindo);
        fs::remove_dir_all(s).unwrap();
    }
}
