//! BlueMap: o mapa web responde em `127.0.0.1:8100`? Quais mapas ele tem? Está renderizando?
//!
//! O endereço é fixo aqui: nenhuma URL vem do front. A consulta usa só a biblioteca padrão
//! (TCP + HTTP/1.1 mínimo), com tempo limite e tamanho máximo de resposta.

use std::io::{Read, Write};
use std::net::{Ipv4Addr, SocketAddr, SocketAddrV4, TcpStream};
use std::path::Path;
use std::time::Duration;

use serde::Serialize;

use crate::servidor::mods::{TipoPacote, arquivos_em};

/// Porta do webserver do BlueMap.
pub const PORTA: u16 = 8100;
const TEMPO_LIMITE: Duration = Duration::from_secs(2);
const RESPOSTA_MAXIMA: u64 = 256 * 1024;
const MAPAS_MAXIMOS: usize = 32;

/// Situação da renderização, pela saída do comando `bluemap` no console.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub enum Renderizacao {
    Renderizando,
    Parado,
    Desconhecido,
}

/// Status mostrado na tela Mundo.
#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct StatusBlueMap {
    /// O `.jar` do BlueMap está em `mods` (ligado). Desligado, o painel nem consulta.
    pub instalado: bool,
    /// O mapa respondeu em `127.0.0.1:8100`.
    pub respondendo: bool,
    /// Ids dos mapas do `settings.json`.
    pub mapas: Vec<String>,
    pub renderizacao: Renderizacao,
    /// Tarefas de renderização pendentes, se o BlueMap disse.
    pub tarefas: Option<u64>,
    /// Para abrir neste PC.
    pub endereco_local: String,
    /// Para os amigos, com o IP da Radmin (se o adaptador estiver ligado).
    pub endereco_amigos: Option<String>,
}

/// O BlueMap está ligado: há um `.jar` com nome começando por `bluemap` em `mods`. Só o
/// nome é olhado, para a consulta a cada 30 s não abrir os `.jar`.
pub fn instalado(base: &Path) -> bool {
    arquivos_em(base, "mods", TipoPacote::Mod).is_ok_and(|lista| {
        lista
            .iter()
            .any(|(nome, _)| nome.to_ascii_lowercase().starts_with("bluemap"))
    })
}

/// Endereço do mapa num IP.
pub fn endereco(ip: &str) -> String {
    format!("http://{ip}:{PORTA}")
}

/// Corpo de uma resposta HTTP 200 (com `Content-Length` ou `chunked`), ou `None`.
pub fn corpo_http(resposta: &[u8]) -> Option<Vec<u8>> {
    let fim = resposta.windows(4).position(|w| w == b"\r\n\r\n")?;
    let cabecalho = String::from_utf8_lossy(&resposta[..fim]).to_ascii_lowercase();
    let status = cabecalho.lines().next()?;
    if !(status.starts_with("http/1.") && status.split_whitespace().nth(1) == Some("200")) {
        return None;
    }
    let corpo = &resposta[fim + 4..];
    if cabecalho.contains("transfer-encoding: chunked") {
        let mut saida = Vec::new();
        let mut resto = corpo;
        loop {
            let linha = resto.windows(2).position(|w| w == b"\r\n")?;
            let tamanho_txt = String::from_utf8_lossy(&resto[..linha]);
            let tamanho = usize::from_str_radix(tamanho_txt.split(';').next()?.trim(), 16).ok()?;
            resto = &resto[linha + 2..];
            if tamanho == 0 {
                return Some(saida);
            }
            saida.extend_from_slice(resto.get(..tamanho)?);
            resto = resto.get(tamanho + 2..)?;
        }
    }
    Some(corpo.to_vec())
}

/// Ids dos mapas do `settings.json` do BlueMap (`{"maps": ["world", …]}`), só os de nome simples.
pub fn mapas_do_settings(json: &[u8]) -> Vec<String> {
    let Ok(valor) = serde_json::from_slice::<serde_json::Value>(json) else {
        return Vec::new();
    };
    valor
        .get("maps")
        .and_then(|m| m.as_array())
        .into_iter()
        .flatten()
        .filter_map(|m| m.as_str())
        .filter(|m| {
            !m.is_empty()
                && m.len() <= 64
                && m.chars()
                    .all(|c| c.is_ascii_alphanumeric() || matches!(c, '_' | '-' | '.'))
        })
        .take(MAPAS_MAXIMOS)
        .map(String::from)
        .collect()
}

/// Pede `GET /settings.json` em `127.0.0.1:<porta>`. `None` se não respondeu.
pub fn consultar_em(porta: u16) -> Option<Vec<String>> {
    let destino = SocketAddr::V4(SocketAddrV4::new(Ipv4Addr::LOCALHOST, porta));
    let mut conexao = TcpStream::connect_timeout(&destino, TEMPO_LIMITE).ok()?;
    conexao.set_read_timeout(Some(TEMPO_LIMITE)).ok()?;
    conexao.set_write_timeout(Some(TEMPO_LIMITE)).ok()?;
    let pedido = format!(
        "GET /settings.json HTTP/1.1\r\nHost: 127.0.0.1:{porta}\r\nAccept: application/json\r\nConnection: close\r\n\r\n"
    );
    conexao.write_all(pedido.as_bytes()).ok()?;
    let mut resposta = Vec::new();
    conexao
        .take(RESPOSTA_MAXIMA)
        .read_to_end(&mut resposta)
        .ok()?;
    corpo_http(&resposta).map(|corpo| mapas_do_settings(&corpo))
}

/// Consulta o BlueMap no endereço fixo deste PC.
pub fn consultar() -> Option<Vec<String>> {
    consultar_em(PORTA)
}

/// Situação da renderização e tarefas pendentes, pela resposta do comando `bluemap`.
pub fn ler_renderizacao(resposta: &str) -> (Renderizacao, Option<u64>) {
    let texto = resposta.to_lowercase();
    let renderizacao = if texto.contains("render-threads are running")
        || texto.contains("render threads are running")
    {
        Renderizacao::Renderizando
    } else if texto.contains("render-threads are stopped")
        || texto.contains("render threads are stopped")
        || texto.contains("paused")
    {
        Renderizacao::Parado
    } else {
        Renderizacao::Desconhecido
    };
    let tarefas = texto.lines().find_map(|linha| {
        let antes = linha.split(" tasks").next()?;
        if !linha.contains(" tasks") {
            return None;
        }
        antes.split_whitespace().last()?.parse().ok()
    });
    (renderizacao, tarefas)
}

#[cfg(test)]
mod testes {
    use super::*;
    use std::net::TcpListener;
    use std::thread;

    fn servidor_http(resposta: &'static [u8]) -> (u16, thread::JoinHandle<String>) {
        let ouvinte = TcpListener::bind("127.0.0.1:0").unwrap();
        let porta = ouvinte.local_addr().unwrap().port();
        let fio = thread::spawn(move || {
            let (mut conexao, _) = ouvinte.accept().unwrap();
            let mut pedido = [0u8; 1024];
            let n = conexao.read(&mut pedido).unwrap();
            conexao.write_all(resposta).unwrap();
            String::from_utf8_lossy(&pedido[..n]).into_owned()
        });
        (porta, fio)
    }

    #[test]
    fn status_com_servidor_http_falso() {
        let (porta, fio) = servidor_http(
            b"HTTP/1.1 200 OK\r\nContent-Type: application/json\r\nContent-Length: 47\r\n\r\n{\"maps\":[\"world\",\"world_the_nether\"],\"x\":1}  ",
        );
        assert_eq!(
            consultar_em(porta),
            Some(vec!["world".into(), "world_the_nether".into()])
        );
        let pedido = fio.join().unwrap();
        assert!(pedido.starts_with("GET /settings.json HTTP/1.1\r\nHost: 127.0.0.1:"));
    }

    #[test]
    fn resposta_chunked_e_erro_http() {
        let (porta, _) = servidor_http(
            b"HTTP/1.1 200 OK\r\nTransfer-Encoding: chunked\r\n\r\n9\r\n{\"maps\":[\r\n9\r\n\"world\"]}\r\n0\r\n\r\n",
        );
        assert_eq!(consultar_em(porta), Some(vec!["world".into()]));
        let (porta, _) = servidor_http(b"HTTP/1.1 404 Not Found\r\nContent-Length: 0\r\n\r\n");
        assert_eq!(consultar_em(porta), None);
        assert_eq!(corpo_http(b"lixo"), None);
        assert_eq!(
            corpo_http(b"HTTP/1.1 200 OK\r\nTransfer-Encoding: chunked\r\n\r\nzz\r\n"),
            None
        );
    }

    #[test]
    fn sem_servidor_nao_responde() {
        let livre = TcpListener::bind("127.0.0.1:0").unwrap();
        let porta = livre.local_addr().unwrap().port();
        drop(livre);
        assert_eq!(consultar_em(porta), None);
    }

    #[test]
    fn le_a_renderizacao() {
        assert_eq!(
            ler_renderizacao("Render-Threads are running!\n12 tasks are currently pending."),
            (Renderizacao::Renderizando, Some(12))
        );
        assert_eq!(
            ler_renderizacao("Render-Threads are stopped!"),
            (Renderizacao::Parado, None)
        );
        assert_eq!(
            ler_renderizacao("Unknown command"),
            (Renderizacao::Desconhecido, None)
        );
        assert_eq!(endereco("26.1.2.3"), "http://26.1.2.3:8100");
    }

    #[test]
    fn seguranca_mapas_vindos_do_mapa_sao_filtrados() {
        let json = br#"{"maps":["world","<img src=x onerror=alert(1)>","../../etc","javascript:alert(1)",42,"ok-2.mapa"]}"#;
        assert_eq!(mapas_do_settings(json), ["world", "ok-2.mapa"]);
        assert!(mapas_do_settings(b"nao e json").is_empty());
        let muitos = format!(
            r#"{{"maps":[{}]}}"#,
            (0..100)
                .map(|i| format!("\"m{i}\""))
                .collect::<Vec<_>>()
                .join(",")
        );
        assert_eq!(mapas_do_settings(muitos.as_bytes()).len(), MAPAS_MAXIMOS);
    }

    #[test]
    fn seguranca_acessa_so_o_endereco_fixo() {
        // A consulta só recebe a porta, e a pública usa a 8100; o IP é sempre 127.0.0.1.
        let fonte = include_str!("bluemap.rs");
        assert!(fonte.contains("Ipv4Addr::LOCALHOST"));
        assert_eq!(PORTA, 8100);
        let (porta, _) = servidor_http(b"HTTP/1.1 200 OK\r\nContent-Length: 2\r\n\r\n{}");
        assert_eq!(consultar_em(porta), Some(vec![]));
    }

    #[test]
    fn seguranca_resposta_grande_e_cortada() {
        let ouvinte = TcpListener::bind("127.0.0.1:0").unwrap();
        let porta = ouvinte.local_addr().unwrap().port();
        thread::spawn(move || {
            let (mut c, _) = ouvinte.accept().unwrap();
            let mut lixo = [0u8; 512];
            let _ = c.read(&mut lixo);
            let _ = c.write_all(b"HTTP/1.1 200 OK\r\nContent-Length: 999999999\r\n\r\n");
            let bloco = vec![b'a'; 64 * 1024];
            for _ in 0..16 {
                if c.write_all(&bloco).is_err() {
                    break;
                }
            }
        });
        assert_eq!(consultar_em(porta), Some(vec![]));
    }
}

#[cfg(test)]
mod testes_instalado {
    use super::*;
    use std::fs;

    #[test]
    fn so_conta_o_jar_ligado_em_mods() {
        let p = std::env::temp_dir().join(format!("painel-bluemap-{}", std::process::id()));
        let _ = fs::remove_dir_all(&p);
        fs::create_dir_all(p.join("mods/removidos")).unwrap();
        assert!(!instalado(&p));
        fs::write(p.join("mods/removidos/bluemap-5.7-fabric.jar"), b"x").unwrap();
        fs::write(p.join("mods/bluemap-notas.txt"), b"x").unwrap();
        assert!(!instalado(&p), "desligado ou sem .jar não conta");
        fs::write(p.join("mods/BlueMap-5.7-fabric.jar"), b"x").unwrap();
        assert!(instalado(&p));
        assert!(!instalado(&p.join("nao-existe")));
        let _ = fs::remove_dir_all(&p);
    }
}
