//! Rede e acesso: teste das portas do jogo e do mapa pelo IP da Radmin e a mensagem para os
//! amigos. Só testa as portas fixas e só nos IPs do próprio PC (nenhum IP vem do front).

use std::net::{Ipv4Addr, SocketAddr, SocketAddrV4, TcpStream};
use std::time::Duration;

use serde::Serialize;

use crate::servidor::bluemap;
use crate::servidor::rede::EnderecosRede;

/// Porta do jogo testada.
pub const PORTA_JOGO: u16 = 25565;
const TEMPO_LIMITE: Duration = Duration::from_secs(2);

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
    [PORTA_JOGO, bluemap::PORTA]
        .into_iter()
        .map(|porta| TestePorta {
            ip: ip.to_string(),
            porta,
            aberta: testar_porta(ip, porta),
        })
        .collect()
}

/// Mensagem para colar no grupo dos amigos.
pub fn mensagem(
    enderecos: &EnderecosRede,
    versao_cobbleverse: Option<&str>,
    mods: &[ModCliente],
) -> String {
    let mut linhas = vec!["Servidor COBBLEVERSE dos amigos".to_string()];
    match &enderecos.radmin {
        Some(ip) => {
            linhas.push(format!("Endereço (Radmin VPN): {ip}:{PORTA_JOGO}"));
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
    fn monta_a_mensagem() {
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
            mensagem(&enderecos(Some("26.10.20.30")), Some("1.8.0"), &mods),
            "Servidor COBBLEVERSE dos amigos\nEndereço (Radmin VPN): 26.10.20.30:25565\nMapa: http://26.10.20.30:8100\nModpack: COBBLEVERSE 1.8.0\nMods a mais para instalar no seu perfil:\n- Chunk Loaders 1.2.9\n- Sem versão"
        );
        let sem = mensagem(&enderecos(None), None, &[]);
        assert!(sem.contains("ligue a Radmin VPN"));
        assert!(sem.contains("Modpack: COBBLEVERSE\n"));
        assert!(sem.ends_with("Nenhum mod a mais para instalar."));
        assert!(!sem.contains("192.168"));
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
        let r = testar(&enderecos(Some("26.10.20.30")), |_, porta| {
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
        assert!(testar(&enderecos(None), |_, _| true).is_empty());
    }

    #[test]
    fn seguranca_so_portas_fixas_e_ip_da_radmin() {
        let chamados = std::cell::RefCell::new(Vec::new());
        testar(&enderecos(Some("26.1.2.3")), |ip, porta| {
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
                testar(&enderecos(Some(ip)), |_, _| panic!("não devia testar {ip}")).is_empty()
            );
        }
    }
}
