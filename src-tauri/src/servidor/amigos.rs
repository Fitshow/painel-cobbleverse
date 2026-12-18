//! Rede e acesso: teste das portas do jogo e do mapa pelo IP da Radmin e a mensagem para os
//! amigos. Só testa a porta do jogo (do `server.properties`) e a do mapa, e só no IP da Radmin do
//! próprio PC (nenhum IP ou porta vem do front).
//!
//! A mensagem tem três partes: o título e o recado do fim, escritos pelo usuário e guardados em
//! `painel/amigos.json`, e o meio, montado a cada leitura com o IP, a versão do COBBLEVERSE e os
//! mods a mais da pasta do servidor.

use std::fs;
use std::net::{Ipv4Addr, SocketAddr, SocketAddrV4, TcpStream};
use std::path::Path;
use std::time::Duration;

use serde::{Deserialize, Serialize};

use crate::servidor::bluemap;
use crate::servidor::copia::gravar_atomico;
use crate::servidor::rede::EnderecosRede;
use crate::servidor::validacao::TextoVariasLinhas;

/// Porta do jogo testada.
pub const PORTA_JOGO: u16 = 25565;

/// A porta do jogo lida do `server.properties`; 0 (porta sorteada) ou ausente vira a padrão.
pub fn porta_do_jogo(lida: Option<u16>) -> u16 {
    lida.filter(|p| *p != 0).unwrap_or(PORTA_JOGO)
}
const TEMPO_LIMITE: Duration = Duration::from_secs(2);
/// Título e recado da mensagem, em `painel/amigos.json`.
pub const ARQUIVO_TEXTOS: &str = "amigos.json";
pub const TITULO_PADRAO: &str = "Servidor COBBLEVERSE dos amigos";
pub const MAXIMO_TITULO: usize = 80;
pub const MAXIMO_RECADO: usize = 500;
pub const LINHAS_RECADO: usize = 8;

/// As partes da mensagem que o usuário escreve.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct TextosAmigos {
    pub titulo: String,
    /// Texto livre no fim (pode ser vazio).
    #[serde(default)]
    pub recado: String,
}

impl Default for TextosAmigos {
    fn default() -> Self {
        Self {
            titulo: TITULO_PADRAO.into(),
            recado: String::new(),
        }
    }
}

/// Título de uma linha só e recado de até 8 linhas; recado vazio é aceito.
pub fn validar_textos(titulo: &str, recado: &str) -> Result<TextosAmigos, String> {
    let titulo = TextoVariasLinhas::novo(titulo, MAXIMO_TITULO, 1)
        .map_err(|e| format!("Título: {e}"))?
        .into_string();
    let recado = if recado.trim().is_empty() {
        String::new()
    } else {
        TextoVariasLinhas::novo(recado, MAXIMO_RECADO, LINHAS_RECADO)
            .map_err(|e| format!("Recado: {e}"))?
            .into_string()
    };
    Ok(TextosAmigos { titulo, recado })
}

/// Lê o título e o recado; arquivo ausente, estranho ou inválido vale o padrão.
pub fn ler_textos(pasta_dados: &Path) -> TextosAmigos {
    let caminho = pasta_dados.join(ARQUIVO_TEXTOS);
    let Ok(info) = fs::symlink_metadata(&caminho) else {
        return TextosAmigos::default();
    };
    if !info.is_file() || info.len() > 64 * 1024 {
        return TextosAmigos::default();
    }
    fs::read_to_string(&caminho)
        .ok()
        .and_then(|t| serde_json::from_str::<TextosAmigos>(&t).ok())
        .and_then(|t| validar_textos(&t.titulo, &t.recado).ok())
        .unwrap_or_default()
}

pub fn gravar_textos(pasta_dados: &Path, textos: &TextosAmigos) -> Result<(), String> {
    let json = serde_json::to_vec_pretty(textos)
        .map_err(|_| String::from("Não foi possível guardar a mensagem."))?;
    gravar_atomico(pasta_dados, ARQUIVO_TEXTOS, &json)
}

/// Resultado de uma porta.
#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
pub struct TestePorta {
    pub ip: String,
    pub porta: u16,
    pub aberta: bool,
}

/// Mod que os jogadores também precisam ter, para a mensagem.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct ModCliente {
    pub nome: String,
    pub versao: Option<String>,
}

/// A porta aceita conexão TCP no IP?
pub fn porta_aberta(ip: Ipv4Addr, porta: u16) -> bool {
    TcpStream::connect_timeout(&SocketAddr::V4(SocketAddrV4::new(ip, porta)), TEMPO_LIMITE).is_ok()
}

/// Testa a porta do jogo e a do mapa no IP da Radmin (se houver). Os IPs vêm dos adaptadores do
/// próprio PC e só são aceitos se forem da Radmin.
pub fn testar(
    enderecos: &EnderecosRede,
    porta_jogo: u16,
    testar_porta: impl Fn(Ipv4Addr, u16) -> bool,
) -> Vec<TestePorta> {
    let Some(ip) = enderecos
        .radmin
        .as_deref()
        .and_then(|ip| ip.parse::<Ipv4Addr>().ok())
        .filter(|ip| crate::servidor::rede::eh_radmin(*ip))
    else {
        return Vec::new();
    };
    [porta_jogo, bluemap::PORTA]
        .into_iter()
        .map(|porta| TestePorta {
            ip: ip.to_string(),
            porta,
            aberta: testar_porta(ip, porta),
        })
        .collect()
}

/// Meio da mensagem, montado na hora: endereço, mapa, versão do modpack e mods a mais. O título
/// e o recado ficam com a tela.
pub fn detalhes(
    enderecos: &EnderecosRede,
    porta_jogo: u16,
    versao_cobbleverse: Option<&str>,
    mods: &[ModCliente],
) -> String {
    let mut linhas = Vec::new();
    match &enderecos.radmin {
        Some(ip) => {
            linhas.push(format!("Endereço (Radmin VPN): {ip}:{porta_jogo}"));
            linhas.push(format!("Mapa: {}", bluemap::endereco(ip)));
        }
        None => linhas.push("Endereço: ligue a Radmin VPN no PC do servidor para ver o IP.".into()),
    }
    linhas.push(match versao_cobbleverse {
        Some(v) => format!("Modpack: COBBLEVERSE {v}"),
        None => "Modpack: COBBLEVERSE".into(),
    });
    if mods.is_empty() {
        linhas.push("Nenhum mod a mais para instalar.".into());
    } else {
        linhas.push("Mods a mais para instalar no seu perfil:".into());
        for m in mods {
            linhas.push(match &m.versao {
                Some(v) => format!("- {} {v}", m.nome),
                None => format!("- {}", m.nome),
            });
        }
    }
    linhas.join("\n")
}

#[cfg(test)]
mod testes {
    use super::*;
    use std::net::TcpListener;

    fn enderecos(radmin: Option<&str>) -> EnderecosRede {
        EnderecosRede {
            radmin: radmin.map(String::from),
            local: Some("192.168.0.10".into()),
        }
    }

    #[test]
    fn monta_os_detalhes() {
        let mods = [
            ModCliente {
                nome: "Chunk Loaders".into(),
                versao: Some("1.2.9".into()),
            },
            ModCliente {
                nome: "Sem versão".into(),
                versao: None,
            },
        ];
        assert_eq!(
            detalhes(&enderecos(Some("26.10.20.30")), 25565, Some("1.8.0"), &mods),
            "Endereço (Radmin VPN): 26.10.20.30:25565\nMapa: http://26.10.20.30:8100\nModpack: COBBLEVERSE 1.8.0\nMods a mais para instalar no seu perfil:\n- Chunk Loaders 1.2.9\n- Sem versão"
        );
        assert!(
            detalhes(&enderecos(Some("26.10.20.30")), 25566, None, &[])
                .starts_with("Endereço (Radmin VPN): 26.10.20.30:25566\n")
        );
        let sem = detalhes(&enderecos(None), 25565, None, &[]);
        assert!(sem.contains("ligue a Radmin VPN"));
        assert!(sem.contains("Modpack: COBBLEVERSE\n"));
        assert!(sem.ends_with("Nenhum mod a mais para instalar."));
        assert!(!sem.contains("192.168"));
    }

    #[test]
    fn textos_do_usuario() {
        assert_eq!(
            validar_textos(
                "  Servidor da galera ",
                "  Senha do grupo: pergunte\r\nNo zap "
            )
            .unwrap(),
            TextosAmigos {
                titulo: "Servidor da galera".into(),
                recado: "Senha do grupo: pergunte\nNo zap".into(),
            }
        );
        assert_eq!(validar_textos("Oi", "   ").unwrap().recado, "");
        assert!(validar_textos("", "x").is_err());
        assert!(validar_textos("duas\nlinhas", "").is_err());
        assert!(validar_textos(&"a".repeat(MAXIMO_TITULO + 1), "").is_err());
        assert!(validar_textos("Oi", &"a".repeat(MAXIMO_RECADO + 1)).is_err());
        assert!(validar_textos("Oi", &"a\n".repeat(LINHAS_RECADO + 1)).is_err());
    }

    #[test]
    fn seguranca_textos_maliciosos() {
        // HTML vira texto puro na tela; controle, § e invisíveis são recusados.
        for texto in crate::servidor::maliciosas::maliciosas("textoServidor") {
            for (titulo, recado) in [(texto.as_str(), ""), ("Oi", texto.as_str())] {
                if let Ok(t) = validar_textos(titulo, recado) {
                    let tudo = format!("{}{}", t.titulo, t.recado);
                    assert!(
                        !tudo.chars().any(|c| c.is_control() || c == '§'),
                        "{texto:?}"
                    );
                    assert!(!tudo.contains('\u{202E}'), "{texto:?}");
                }
            }
        }
    }

    #[test]
    fn grava_e_le_os_textos() {
        let pasta = std::env::temp_dir().join(format!("painel-amigos-{}", std::process::id()));
        let _ = fs::remove_dir_all(&pasta);
        fs::create_dir_all(&pasta).unwrap();
        assert_eq!(ler_textos(&pasta), TextosAmigos::default());
        let textos = validar_textos("Servidor da galera", "Chega mais").unwrap();
        gravar_textos(&pasta, &textos).unwrap();
        assert_eq!(ler_textos(&pasta), textos);
        // Editado à mão com algo inválido: volta ao padrão.
        fs::write(pasta.join(ARQUIVO_TEXTOS), r#"{"titulo":"a\nb"}"#).unwrap();
        assert_eq!(ler_textos(&pasta), TextosAmigos::default());
        fs::write(pasta.join(ARQUIVO_TEXTOS), "{").unwrap();
        assert_eq!(ler_textos(&pasta), TextosAmigos::default());
        fs::remove_dir_all(pasta).unwrap();
    }

    #[test]
    fn teste_de_porta_com_socket_local() {
        let ouvindo = TcpListener::bind("127.0.0.1:0").unwrap();
        let porta = ouvindo.local_addr().unwrap().port();
        assert!(porta_aberta(Ipv4Addr::LOCALHOST, porta));
        drop(ouvindo);
        assert!(!porta_aberta(Ipv4Addr::LOCALHOST, porta));
    }

    #[test]
    fn testa_as_duas_portas_no_ip_da_radmin() {
        let r = testar(&enderecos(Some("26.10.20.30")), PORTA_JOGO, |_, porta| {
            porta == PORTA_JOGO
        });
        assert_eq!(
            r,
            [
                TestePorta {
                    ip: "26.10.20.30".into(),
                    porta: 25565,
                    aberta: true
                },
                TestePorta {
                    ip: "26.10.20.30".into(),
                    porta: 8100,
                    aberta: false
                },
            ]
        );
        assert!(testar(&enderecos(None), PORTA_JOGO, |_, _| true).is_empty());
    }

    #[test]
    fn porta_do_jogo_vem_do_server_properties() {
        assert_eq!(porta_do_jogo(Some(25566)), 25566);
        assert_eq!(porta_do_jogo(Some(0)), PORTA_JOGO);
        assert_eq!(porta_do_jogo(None), PORTA_JOGO);
        let r = testar(&enderecos(Some("26.10.20.30")), 25566, |_, _| true);
        assert_eq!(r[0].porta, 25566);
        assert_eq!(r[1].porta, 8100);
    }

    #[test]
    fn seguranca_so_portas_fixas_e_ip_da_radmin() {
        let chamados = std::cell::RefCell::new(Vec::new());
        testar(&enderecos(Some("26.1.2.3")), PORTA_JOGO, |ip, porta| {
            chamados.borrow_mut().push((ip, porta));
            false
        });
        assert_eq!(
            *chamados.borrow(),
            [
                (Ipv4Addr::new(26, 1, 2, 3), 25565),
                (Ipv4Addr::new(26, 1, 2, 3), 8100)
            ]
        );
        // Um "IP da Radmin" que não é da faixa 26.x não é testado.
        for ip in ["8.8.8.8", "192.168.0.1", "lixo", "26.1.2.3:80"] {
            assert!(
                testar(&enderecos(Some(ip)), PORTA_JOGO, |_, _| panic!(
                    "não devia testar {ip}"
                ))
                .is_empty()
            );
        }
    }
}
