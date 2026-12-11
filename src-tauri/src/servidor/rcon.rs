//! Cliente RCON (reserva para quando o servidor já rodava fora do painel), só em 127.0.0.1.
//!
//! Pacote: tamanho (i32 LE, sem contar ele mesmo), id (i32), tipo (i32), corpo em bytes e
//! dois `\0`. A senha é usada só no login e nunca aparece em erro, log ou resposta.

use std::io::{Read, Write};
use std::net::{Ipv4Addr, SocketAddr, TcpStream};
use std::time::Duration;

use super::comando::Comando;

/// Tipos de pacote do protocolo.
pub const TIPO_LOGIN: i32 = 3;
pub const TIPO_COMANDO: i32 = 2;
pub const TIPO_RESPOSTA: i32 = 0;
/// Maior corpo que o cliente envia e maior pacote aceito na leitura.
pub const CORPO_MAXIMO_ENVIO: usize = 1446;
pub const PACOTE_MAXIMO_LEITURA: usize = 4096 + 10;
/// Porta padrão do RCON.
pub const PORTA_PADRAO: u16 = 25575;

#[derive(Debug, Clone, PartialEq, Eq)]
pub struct Pacote {
    pub id: i32,
    pub tipo: i32,
    pub corpo: Vec<u8>,
}

/// Monta os bytes de um pacote.
pub fn codificar(pacote: &Pacote) -> Vec<u8> {
    let tamanho = (4 + 4 + pacote.corpo.len() + 2) as i32;
    let mut bytes = Vec::with_capacity(tamanho as usize + 4);
    bytes.extend_from_slice(&tamanho.to_le_bytes());
    bytes.extend_from_slice(&pacote.id.to_le_bytes());
    bytes.extend_from_slice(&pacote.tipo.to_le_bytes());
    bytes.extend_from_slice(&pacote.corpo);
    bytes.extend_from_slice(&[0, 0]);
    bytes
}

/// Lê um pacote; recusa tamanho negativo, pequeno demais ou acima do máximo.
pub fn ler(leitor: &mut impl Read) -> Result<Pacote, String> {
    let erro = || String::from("Resposta inválida do RCON.");
    let mut tamanho = [0u8; 4];
    leitor.read_exact(&mut tamanho).map_err(|_| erro())?;
    let tamanho = i32::from_le_bytes(tamanho);
    let tamanho = usize::try_from(tamanho).map_err(|_| erro())?;
    if !(10..=PACOTE_MAXIMO_LEITURA).contains(&tamanho) {
        return Err(erro());
    }
    let mut resto = vec![0u8; tamanho];
    leitor.read_exact(&mut resto).map_err(|_| erro())?;
    let id = i32::from_le_bytes(resto[0..4].try_into().map_err(|_| erro())?);
    let tipo = i32::from_le_bytes(resto[4..8].try_into().map_err(|_| erro())?);
    let corpo = resto[8..tamanho - 2].to_vec();
    Ok(Pacote { id, tipo, corpo })
}

/// Conexão RCON autenticada.
pub struct Rcon {
    conexao: TcpStream,
    proximo_id: i32,
}

impl Rcon {
    /// Conecta em `127.0.0.1:porta` e faz login. O erro nunca contém a senha.
    pub fn conectar(porta: u16, senha: &str, limite: Duration) -> Result<Self, String> {
        if senha.is_empty() {
            return Err("O RCON está sem senha no server.properties.".into());
        }
        if senha.len() > CORPO_MAXIMO_ENVIO {
            return Err("A senha do RCON é longa demais.".into());
        }
        let endereco = SocketAddr::from((Ipv4Addr::LOCALHOST, porta));
        let conexao = TcpStream::connect_timeout(&endereco, limite)
            .map_err(|_| String::from("Não foi possível conectar ao RCON do servidor."))?;
        conexao
            .set_read_timeout(Some(limite))
            .and_then(|()| conexao.set_write_timeout(Some(limite)))
            .map_err(|_| String::from("Não foi possível conectar ao RCON do servidor."))?;
        let mut rcon = Self {
            conexao,
            proximo_id: 1,
        };
        let id = rcon.enviar(TIPO_LOGIN, senha.as_bytes())?;
        let resposta =
            ler(&mut rcon.conexao).map_err(|_| String::from("O RCON não respondeu ao login."))?;
        if resposta.id == -1 || resposta.id != id {
            return Err("O RCON recusou a senha do server.properties.".into());
        }
        Ok(rcon)
    }

    fn enviar(&mut self, tipo: i32, corpo: &[u8]) -> Result<i32, String> {
        let id = self.proximo_id;
        self.proximo_id = self.proximo_id.wrapping_add(1).max(1);
        let bytes = codificar(&Pacote {
            id,
            tipo,
            corpo: corpo.to_vec(),
        });
        self.conexao
            .write_all(&bytes)
            .map_err(|_| String::from("Não foi possível enviar ao RCON."))?;
        Ok(id)
    }

    /// Envia um comando já validado e devolve a resposta ligada a ele (mesmo id).
    pub fn comando(&mut self, comando: &Comando) -> Result<String, String> {
        let corpo = comando.as_str().as_bytes();
        if corpo.len() > CORPO_MAXIMO_ENVIO {
            return Err("Comando longo demais para o RCON.".into());
        }
        let id = self.enviar(TIPO_COMANDO, corpo)?;
        loop {
            let resposta = ler(&mut self.conexao)
                .map_err(|_| String::from("O RCON não respondeu a tempo."))?;
            if resposta.id == id && resposta.tipo == TIPO_RESPOSTA {
                return Ok(String::from_utf8_lossy(&resposta.corpo).into_owned());
            }
        }
    }
}

#[cfg(test)]
mod testes {
    use super::*;
    use std::net::TcpListener;
    use std::thread;

    #[test]
    fn codifica_e_le_de_volta() {
        let pacote = Pacote {
            id: 7,
            tipo: TIPO_COMANDO,
            corpo: b"list".to_vec(),
        };
        let bytes = codificar(&pacote);
        assert_eq!(
            bytes,
            [
                14, 0, 0, 0, 7, 0, 0, 0, 2, 0, 0, 0, b'l', b'i', b's', b't', 0, 0
            ]
        );
        assert_eq!(ler(&mut bytes.as_slice()), Ok(pacote));
        let vazio = Pacote {
            id: -1,
            tipo: TIPO_RESPOSTA,
            corpo: vec![],
        };
        assert_eq!(ler(&mut codificar(&vazio).as_slice()), Ok(vazio));
    }

    #[test]
    fn recusa_pacotes_quebrados() {
        for bytes in [
            vec![],
            vec![1, 0],
            (-5i32).to_le_bytes().to_vec(),
            9i32.to_le_bytes().to_vec(),
            100_000i32.to_le_bytes().to_vec(),
            [14i32.to_le_bytes().to_vec(), vec![0; 5]].concat(),
        ] {
            assert!(ler(&mut bytes.as_slice()).is_err(), "{bytes:?}");
        }
    }

    const SENHA: &str = "senha-forte-de-teste-9f3a";

    /// Servidor RCON falso: confere a senha, responde `list` e `say`, e manda um pacote
    /// de outro id antes da resposta para testar a ligação resposta → comando.
    fn servidor_falso() -> u16 {
        let ouvinte = TcpListener::bind("127.0.0.1:0").unwrap();
        let porta = ouvinte.local_addr().unwrap().port();
        thread::spawn(move || {
            for conexao in ouvinte.incoming().take(4) {
                let mut conexao = conexao.unwrap();
                thread::spawn(move || {
                    while let Ok(p) = ler(&mut conexao) {
                        let resposta = match p.tipo {
                            TIPO_LOGIN if p.corpo == SENHA.as_bytes() => Pacote {
                                id: p.id,
                                tipo: TIPO_COMANDO,
                                corpo: vec![],
                            },
                            TIPO_LOGIN => Pacote {
                                id: -1,
                                tipo: TIPO_COMANDO,
                                corpo: vec![],
                            },
                            _ => {
                                let outro = Pacote {
                                    id: 999,
                                    tipo: TIPO_RESPOSTA,
                                    corpo: b"de outro comando".to_vec(),
                                };
                                let _ = conexao.write_all(&codificar(&outro));
                                let texto = match p.corpo.as_slice() {
                                    b"list" => "There are 2 of a max of 10 players online: Fitshow, ViviEluxy".to_string(),
                                    b"save-all" => "Saved the game".to_string(),
                                    b"dormir" => {
                                        thread::sleep(Duration::from_secs(2));
                                        String::new()
                                    }
                                    outro => format!("eco: {}", String::from_utf8_lossy(outro)),
                                };
                                Pacote {
                                    id: p.id,
                                    tipo: TIPO_RESPOSTA,
                                    corpo: texto.into_bytes(),
                                }
                            }
                        };
                        if conexao.write_all(&codificar(&resposta)).is_err() {
                            break;
                        }
                    }
                });
            }
        });
        porta
    }

    fn cmd(texto: &str) -> Comando {
        Comando::livre(texto).unwrap()
    }

    #[test]
    fn list_say_e_save_all_pelo_rcon() {
        let porta = servidor_falso();
        let mut rcon = Rcon::conectar(porta, SENHA, Duration::from_secs(2)).unwrap();
        assert!(rcon.comando(&cmd("list")).unwrap().contains("Fitshow"));
        assert_eq!(rcon.comando(&cmd("save-all")).unwrap(), "Saved the game");
        assert_eq!(rcon.comando(&cmd("say oi")).unwrap(), "eco: say oi");
    }

    #[test]
    fn senha_errada_e_recusada_sem_mostrar_a_senha() {
        let porta = servidor_falso();
        let senha_errada = "outra-senha-secreta-123";
        let erro = Rcon::conectar(porta, senha_errada, Duration::from_secs(2))
            .err()
            .unwrap();
        assert!(erro.contains("recusou"));
        assert!(!erro.contains(senha_errada));
    }

    #[test]
    fn tempo_limite_e_porta_fechada() {
        let porta = servidor_falso();
        let mut rcon = Rcon::conectar(porta, SENHA, Duration::from_millis(300)).unwrap();
        let erro = rcon.comando(&cmd("dormir")).unwrap_err();
        assert!(erro.contains("a tempo"));

        let fechada = TcpListener::bind("127.0.0.1:0").unwrap();
        let porta_fechada = fechada.local_addr().unwrap().port();
        drop(fechada);
        let erro = Rcon::conectar(porta_fechada, SENHA, Duration::from_millis(300))
            .err()
            .unwrap();
        assert!(!erro.contains(SENHA));
    }

    #[test]
    fn senha_vazia_ou_gigante_nem_conecta() {
        assert!(Rcon::conectar(1, "", Duration::from_millis(10)).is_err());
        let gigante = "x".repeat(CORPO_MAXIMO_ENVIO + 1);
        let erro = Rcon::conectar(1, &gigante, Duration::from_millis(10))
            .err()
            .unwrap();
        assert!(!erro.contains(&gigante));
    }
}
