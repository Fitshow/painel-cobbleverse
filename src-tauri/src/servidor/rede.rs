//! Endereços de rede do PC: IP da Radmin (faixa 26.0.0.0/8) e IP da rede local.
//!
//! Sem dependência nova: para cada destino de teste, um socket UDP "conectado" mostra qual
//! endereço de origem o sistema usaria (nenhum pacote é enviado). Assim aparecem o IP do
//! adaptador da Radmin e o da rede local.

use std::net::{IpAddr, Ipv4Addr, SocketAddr, UdpSocket};

use serde::Serialize;

/// Endereços mostrados na barra lateral.
#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
pub struct EnderecosRede {
    /// IP da Radmin (26.x.x.x), se o adaptador estiver ligado.
    pub radmin: Option<String>,
    /// IP do PC na rede local (192.168.x.x, 10.x.x.x ou 172.16–31.x.x).
    pub local: Option<String>,
}

/// Faixa usada pela Radmin VPN.
pub fn eh_radmin(ip: Ipv4Addr) -> bool {
    ip.octets()[0] == 26
}

/// IP privado da rede local (sem loopback, link-local nem Radmin).
pub fn eh_local(ip: Ipv4Addr) -> bool {
    ip.is_private() && !eh_radmin(ip)
}

/// Escolhe os endereços a partir dos IPs encontrados nos adaptadores.
/// Na rede local, prefere 192.168.x.x, depois 10.x.x.x, depois 172.16–31.x.x.
pub fn escolher(ips: &[IpAddr]) -> EnderecosRede {
    let v4: Vec<Ipv4Addr> = ips
        .iter()
        .filter_map(|ip| match ip {
            IpAddr::V4(v4) => Some(*v4),
            IpAddr::V6(_) => None,
        })
        .collect();
    let radmin = v4
        .iter()
        .find(|ip| eh_radmin(**ip))
        .map(ToString::to_string);
    let prioridade = |ip: &Ipv4Addr| match ip.octets() {
        [192, 168, ..] => 0,
        [10, ..] => 1,
        _ => 2,
    };
    let local = v4
        .iter()
        .filter(|ip| eh_local(**ip))
        .min_by_key(|ip| prioridade(ip))
        .map(ToString::to_string);
    EnderecosRede { radmin, local }
}

/// Destinos usados só para descobrir o endereço de origem de cada rota.
const DESTINOS: [Ipv4Addr; 4] = [
    Ipv4Addr::new(26, 0, 0, 1),
    Ipv4Addr::new(192, 168, 0, 1),
    Ipv4Addr::new(10, 0, 0, 1),
    Ipv4Addr::new(172, 16, 0, 1),
];

/// Endereço de origem que o sistema usaria para falar com `destino` (sem enviar nada).
fn origem_para(destino: Ipv4Addr) -> Option<IpAddr> {
    let socket = UdpSocket::bind(SocketAddr::from((Ipv4Addr::UNSPECIFIED, 0))).ok()?;
    socket.connect(SocketAddr::from((destino, 9))).ok()?;
    Some(socket.local_addr().ok()?.ip()).filter(|ip| !ip.is_unspecified())
}

/// Descobre os endereços do PC.
pub fn descobrir() -> EnderecosRede {
    let ips: Vec<IpAddr> = DESTINOS.iter().filter_map(|d| origem_para(*d)).collect();
    escolher(&ips)
}

#[cfg(test)]
mod testes {
    use super::*;

    fn ip(texto: &str) -> IpAddr {
        texto.parse().unwrap()
    }

    #[test]
    fn escolhe_radmin_e_local_de_uma_lista_de_adaptadores() {
        let adaptadores = [
            ip("127.0.0.1"),
            ip("169.254.10.2"),
            ip("fe80::1"),
            ip("172.20.0.5"),
            ip("26.12.34.56"),
            ip("10.0.0.7"),
            ip("192.168.1.42"),
            ip("8.8.8.8"),
        ];
        assert_eq!(
            escolher(&adaptadores),
            EnderecosRede {
                radmin: Some("26.12.34.56".into()),
                local: Some("192.168.1.42".into()),
            }
        );
    }

    #[test]
    fn sem_radmin_ou_sem_rede_local() {
        assert_eq!(
            escolher(&[ip("10.0.0.7"), ip("172.16.3.3")]),
            EnderecosRede {
                radmin: None,
                local: Some("10.0.0.7".into()),
            }
        );
        assert_eq!(
            escolher(&[ip("26.1.2.3"), ip("127.0.0.1"), ip("100.64.0.1")]),
            EnderecosRede {
                radmin: Some("26.1.2.3".into()),
                local: None,
            }
        );
        assert_eq!(
            escolher(&[]),
            EnderecosRede {
                radmin: None,
                local: None,
            }
        );
    }

    #[test]
    fn faixas() {
        assert!(eh_radmin(Ipv4Addr::new(26, 255, 0, 1)));
        assert!(!eh_radmin(Ipv4Addr::new(25, 0, 0, 1)));
        assert!(eh_local(Ipv4Addr::new(172, 31, 255, 255)));
        assert!(!eh_local(Ipv4Addr::new(172, 32, 0, 1)));
        assert!(!eh_local(Ipv4Addr::new(26, 0, 0, 1)));
        assert!(!eh_local(Ipv4Addr::LOCALHOST));
    }

    #[test]
    fn descobrir_nao_quebra_sem_rede() {
        // Neste ambiente pode não haver rota; só não pode quebrar nem inventar IP público.
        let enderecos = descobrir();
        if let Some(local) = enderecos.local {
            assert!(eh_local(local.parse().unwrap()));
        }
        if let Some(radmin) = enderecos.radmin {
            assert!(eh_radmin(radmin.parse().unwrap()));
        }
    }

    #[test]
    fn serializa_para_o_front() {
        let json = serde_json::to_value(EnderecosRede {
            radmin: Some("26.1.2.3".into()),
            local: None,
        })
        .unwrap();
        assert_eq!(json["radmin"], "26.1.2.3");
        assert!(json["local"].is_null());
    }
}
