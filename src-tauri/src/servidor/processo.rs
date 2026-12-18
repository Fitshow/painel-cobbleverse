//! Processo do servidor: máquina de estados, início do Java sem shell e parada (RG-02, R2).
//!
//! Estados: Desligado → Iniciando → Online → Parando → Desligado, mais Travou quando o
//! processo sai sem ter sido parado. O [`Gerenciador`] guarda um único processo; a troca de
//! estado acontece sob o mesmo `Mutex` que guarda o processo, então dois cliques em Iniciar
//! nunca abrem dois servidores.

use std::ffi::OsString;
use std::fs::File;
use std::io::{BufRead, BufReader, ErrorKind, Write};
use std::net::{SocketAddr, TcpListener, TcpStream};
use std::path::Path;
use std::process::{Child, ChildStdin, Command, Stdio};
use std::sync::mpsc::{self, Sender};
use std::sync::{Arc, Mutex, MutexGuard};
use std::thread;
use std::time::{Duration, Instant};

use serde::Serialize;

use super::comando::Comando;
use super::log::{self, Evento};

/// Quanto tempo o Parar espera o servidor desligar antes de oferecer o Forçar.
pub const ESPERA_PARAR: Duration = Duration::from_secs(60);

/// Estado do servidor, enviado ao front no evento `servidor://estado`.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize)]
#[serde(rename_all = "lowercase")]
pub enum Estado {
    Desligado,
    Iniciando,
    Online,
    Parando,
    Travou,
}

/// O que pode acontecer com o servidor.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum Gatilho {
    /// Clique em Iniciar.
    Iniciar,
    /// O log mostrou `Done (…)`.
    Pronto,
    /// Clique em Parar (envia `stop`).
    Parar,
    /// Forçar (mata o processo), só com confirmação.
    Forcar,
    /// O processo terminou.
    Saiu,
}

/// Próximo estado, ou erro se a transição não vale a partir do estado atual.
pub fn transicao(estado: Estado, gatilho: Gatilho) -> Result<Estado, String> {
    use Estado::*;
    use Gatilho::*;
    match (estado, gatilho) {
        (Desligado | Travou, Iniciar) => Ok(Iniciando),
        (Iniciando, Pronto) => Ok(Online),
        (Iniciando | Online, Parar) => Ok(Parando),
        (Iniciando | Online | Parando, Forcar) => Ok(Parando),
        (Parando, Saiu) => Ok(Desligado),
        (Iniciando | Online, Saiu) => Ok(Travou),
        (Iniciando | Online | Parando, Iniciar) => {
            Err("O servidor já está ligado ou ligando.".into())
        }
        (Desligado | Travou, Parar | Forcar) => Err("O servidor não está ligado.".into()),
        (Parando, Parar) => Err("O servidor já está parando.".into()),
        _ => Err("Mudança de estado inválida.".into()),
    }
}

/// Argumentos do Java a partir da configuração já validada: memória, `-jar <jar> nogui`.
///
/// Cada argumento vai separado para o processo; nada passa por shell.
pub fn argumentos(xms_mb: u32, xmx_mb: u32, jar: &str) -> Vec<OsString> {
    vec![
        format!("-Xms{xms_mb}M").into(),
        format!("-Xmx{xmx_mb}M").into(),
        "-jar".into(),
        jar.into(),
        "nogui".into(),
    ]
}

/// O servidor já roda fora do painel? Porta do jogo ocupada ou `session.lock` do mundo travado.
pub fn ja_rodando(pasta: &Path, mundo: &str, porta: u16) -> bool {
    porta_ocupada(porta) || mundo_travado(pasta, mundo)
}

/// Alguém aceita conexão na porta, ou o sistema não deixa abrir a porta.
fn porta_ocupada(porta: u16) -> bool {
    let local = SocketAddr::from(([127, 0, 0, 1], porta));
    TcpStream::connect_timeout(&local, Duration::from_millis(300)).is_ok()
        || matches!(
            TcpListener::bind(("0.0.0.0", porta)),
            Err(e) if e.kind() == ErrorKind::AddrInUse
        )
}

/// O Minecraft trava `session.lock` enquanto o mundo está aberto; o arquivo fica depois de
/// fechar, então só existir não basta: tentamos travar também.
fn mundo_travado(pasta: &Path, mundo: &str) -> bool {
    let Ok(caminho) =
        crate::seguranca::caminho::resolver_dentro(pasta, &format!("{mundo}/session.lock"))
    else {
        return false;
    };
    let Ok(arquivo) = File::options().read(true).write(true).open(caminho) else {
        return false;
    };
    match arquivo.try_lock() {
        Ok(()) => {
            let _ = arquivo.unlock();
            false
        }
        Err(_) => true,
    }
}

/// Avisos do gerenciador para quem estiver ouvindo (o comando Tauri emite para o front).
pub trait Ouvinte: Send + Sync {
    fn estado(&self, estado: Estado);
    fn linha(&self, _linha: &str) {}
}

struct Interno {
    estado: Estado,
    filho: Option<Child>,
    entrada: Option<ChildStdin>,
    online_desde: Option<Instant>,
    /// Quem espera a resposta do comando enviado agora (as linhas da saída vão para cá).
    resposta: Option<Sender<String>>,
    /// Envio silencioso (coletas automáticas): as linhas que o filtro reconhece não vão para o
    /// console.
    silenciar: Option<Esconder>,
}

/// Filtro das linhas de uma resposta que ficam fora do console.
pub type Esconder = fn(&str) -> bool;

/// Guarda o único processo do servidor.
pub struct Gerenciador {
    interno: Mutex<Interno>,
    /// Um comando por vez, para a resposta ficar ligada ao comando que a gerou.
    envio: Mutex<()>,
    ouvinte: Box<dyn Ouvinte>,
}

impl Gerenciador {
    pub fn novo(ouvinte: Box<dyn Ouvinte>) -> Arc<Self> {
        Arc::new(Self {
            interno: Mutex::new(Interno {
                estado: Estado::Desligado,
                filho: None,
                entrada: None,
                online_desde: None,
                resposta: None,
                silenciar: None,
            }),
            envio: Mutex::new(()),
            ouvinte,
        })
    }

    fn travar(&self) -> MutexGuard<'_, Interno> {
        self.interno.lock().unwrap_or_else(|e| e.into_inner())
    }

    pub fn estado(&self) -> Estado {
        self.travar().estado
    }

    /// O painel tem um processo do servidor rodando (Iniciando, Online ou Parando)?
    pub fn tem_processo(&self) -> bool {
        matches!(
            self.estado(),
            Estado::Iniciando | Estado::Online | Estado::Parando
        )
    }

    /// PID do processo do servidor iniciado pelo painel.
    pub fn pid(&self) -> Option<u32> {
        self.travar().filho.as_ref().map(Child::id)
    }

    /// Tempo desde que o servidor ficou Online.
    pub fn tempo_ligado(&self) -> Option<Duration> {
        self.travar().online_desde.map(|t| t.elapsed())
    }

    /// Aplica um gatilho com a trava já pega e avisa o ouvinte.
    fn mudar(&self, interno: &mut Interno, gatilho: Gatilho) -> Result<Estado, String> {
        let novo = transicao(interno.estado, gatilho)?;
        interno.estado = novo;
        interno.online_desde = match novo {
            Estado::Online => Some(Instant::now()),
            Estado::Parando => interno.online_desde,
            _ => None,
        };
        self.ouvinte.estado(novo);
        Ok(novo)
    }

    /// Inicia o Java direto (sem shell e sem janela de console) na pasta do servidor.
    pub fn iniciar(
        self: &Arc<Self>,
        java: &Path,
        args: &[OsString],
        pasta: &Path,
        ja_rodando: bool,
    ) -> Result<(), String> {
        let mut interno = self.travar();
        transicao(interno.estado, Gatilho::Iniciar)?;
        if ja_rodando {
            return Err("O servidor já está rodando fora do painel.".into());
        }
        let mut comando = Command::new(java);
        comando
            .args(args)
            .current_dir(pasta)
            .stdin(Stdio::piped())
            .stdout(Stdio::piped())
            .stderr(Stdio::null());
        sem_janela(&mut comando);
        let mut filho = comando
            .spawn()
            .map_err(|_| String::from("Não foi possível iniciar o Java."))?;
        let saida = filho.stdout.take();
        interno.entrada = filho.stdin.take();
        interno.filho = Some(filho);
        self.mudar(&mut interno, Gatilho::Iniciar)?;
        drop(interno);

        let eu = Arc::clone(self);
        thread::spawn(move || {
            if let Some(saida) = saida {
                for linha in BufReader::new(saida).lines().map_while(Result::ok) {
                    let esconder = {
                        let mut interno = eu.travar();
                        if let Some(resposta) = interno.resposta.as_ref() {
                            let _ = resposta.send(linha.clone());
                        }
                        if log::interpretar(&linha) == Some(Evento::Pronto) {
                            let _ = eu.mudar(&mut interno, Gatilho::Pronto);
                        }
                        interno.silenciar.is_some_and(|esconder| esconder(&linha))
                    };
                    if !esconder {
                        eu.ouvinte.linha(&linha);
                    }
                }
            }
            eu.ao_sair();
        });
        Ok(())
    }

    /// O processo terminou (normal ou travado): espera o filho e muda o estado.
    fn ao_sair(&self) {
        let mut interno = self.travar();
        if let Some(mut filho) = interno.filho.take() {
            let _ = filho.wait();
        }
        interno.entrada = None;
        let _ = self.mudar(&mut interno, Gatilho::Saiu);
    }

    /// Envia um comando validado pela entrada do processo e junta as linhas que o servidor
    /// escrever em seguida: espera até `espera` pela primeira e para depois de `silencio`
    /// sem linha nova. Um comando por vez. Com `esconder`, as linhas que o filtro reconhece ficam
    /// fora do console (só elas: chat e outras linhas continuam aparecendo).
    pub fn enviar(
        &self,
        comando: &Comando,
        espera: Duration,
        silencio: Duration,
        esconder: Option<Esconder>,
    ) -> Result<Vec<String>, String> {
        let _um_por_vez = self.envio.lock().unwrap_or_else(|e| e.into_inner());
        let (tx, rx) = mpsc::channel();
        {
            let mut interno = self.travar();
            if !matches!(interno.estado, Estado::Iniciando | Estado::Online) {
                return Err("O servidor não está ligado pelo painel.".into());
            }
            let linha = format!("{}\n", comando.as_str());
            let enviado = interno.entrada.as_mut().is_some_and(|e| {
                e.write_all(linha.as_bytes())
                    .and_then(|()| e.flush())
                    .is_ok()
            });
            if !enviado {
                return Err("Não foi possível enviar o comando ao servidor.".into());
            }
            interno.resposta = Some(tx);
            interno.silenciar = esconder;
        }
        let limite = Instant::now() + espera;
        let mut linhas = Vec::new();
        let mut prazo = espera;
        while let Ok(linha) = rx.recv_timeout(prazo) {
            linhas.push(linha);
            let falta = limite.saturating_duration_since(Instant::now());
            if falta.is_zero() {
                break;
            }
            prazo = silencio.min(falta);
        }
        {
            let mut interno = self.travar();
            interno.resposta = None;
            interno.silenciar = None;
        }
        Ok(linhas)
    }

    /// Envia `stop` e espera até `espera` o servidor desligar. Devolve `false` se não parou
    /// a tempo (a tela oferece o Forçar, com confirmação).
    pub fn parar(&self, espera: Duration) -> Result<bool, String> {
        {
            let mut interno = self.travar();
            transicao(interno.estado, Gatilho::Parar)?;
            let enviado = interno
                .entrada
                .as_mut()
                .is_some_and(|e| e.write_all(b"stop\n").and_then(|()| e.flush()).is_ok());
            if !enviado {
                return Err("Não foi possível enviar o stop ao servidor.".into());
            }
            self.mudar(&mut interno, Gatilho::Parar)?;
        }
        Ok(self.aguardar_fora_de(Estado::Parando, espera))
    }

    /// Mata o processo. Só roda com `confirmado`, porque pode corromper o mundo.
    pub fn forcar(&self, confirmado: bool) -> Result<(), String> {
        if !confirmado {
            return Err("Confirme para forçar a parada do servidor.".into());
        }
        let mut interno = self.travar();
        transicao(interno.estado, Gatilho::Forcar)?;
        if let Some(filho) = interno.filho.as_mut() {
            let _ = filho.kill();
        }
        if interno.estado != Estado::Parando {
            self.mudar(&mut interno, Gatilho::Forcar)?;
        }
        Ok(())
    }

    /// Espera o estado sair de `estado` por até `espera`; `true` se saiu.
    pub fn aguardar_fora_de(&self, estado: Estado, espera: Duration) -> bool {
        let limite = Instant::now() + espera;
        while Instant::now() < limite {
            if self.estado() != estado {
                return true;
            }
            thread::sleep(Duration::from_millis(20));
        }
        self.estado() != estado
    }
}

/// No Windows, o Java abre sem janela de console.
#[cfg(windows)]
fn sem_janela(comando: &mut Command) {
    use std::os::windows::process::CommandExt;
    const CREATE_NO_WINDOW: u32 = 0x0800_0000;
    comando.creation_flags(CREATE_NO_WINDOW);
}

#[cfg(not(windows))]
fn sem_janela(_comando: &mut Command) {}

#[cfg(test)]
mod testes {
    use super::*;
    use std::fs;
    use std::path::PathBuf;

    #[test]
    fn transicoes_validas() {
        use Estado::*;
        use Gatilho::*;
        for (de, gatilho, para) in [
            (Desligado, Iniciar, Iniciando),
            (Travou, Iniciar, Iniciando),
            (Iniciando, Pronto, Online),
            (Iniciando, Parar, Parando),
            (Online, Parar, Parando),
            (Online, Forcar, Parando),
            (Parando, Forcar, Parando),
            (Parando, Saiu, Desligado),
            (Online, Saiu, Travou),
            (Iniciando, Saiu, Travou),
        ] {
            assert_eq!(transicao(de, gatilho), Ok(para), "{de:?} + {gatilho:?}");
        }
    }

    #[test]
    fn transicoes_invalidas() {
        use Estado::*;
        use Gatilho::*;
        for (de, gatilho) in [
            (Iniciando, Iniciar),
            (Online, Iniciar),
            (Parando, Iniciar),
            (Desligado, Parar),
            (Travou, Parar),
            (Desligado, Forcar),
            (Parando, Parar),
            (Desligado, Pronto),
            (Online, Pronto),
            (Parando, Pronto),
            (Desligado, Saiu),
            (Travou, Saiu),
        ] {
            assert!(transicao(de, gatilho).is_err(), "{de:?} + {gatilho:?}");
        }
    }

    #[test]
    fn argumentos_separados_e_literais() {
        let args = argumentos(4096, 8192, "fabric & calc | \"x\".jar");
        assert_eq!(
            args,
            [
                "-Xms4096M",
                "-Xmx8192M",
                "-jar",
                "fabric & calc | \"x\".jar",
                "nogui"
            ]
            .map(OsString::from)
        );
    }

    #[test]
    fn estado_serializa_em_minusculas() {
        assert_eq!(
            serde_json::to_string(&Estado::Travou).unwrap(),
            "\"travou\""
        );
    }

    #[test]
    fn porta_ocupada_conta_como_rodando() {
        let ouvindo = TcpListener::bind("0.0.0.0:0").unwrap();
        let porta = ouvindo.local_addr().unwrap().port();
        let pasta = std::env::temp_dir();
        assert!(ja_rodando(&pasta, "world", porta));
        // Depois de soltar a porta não dá para afirmar que ela fica livre: outro teste em
        // paralelo pode pegar a mesma porta efêmera.
        drop(ouvindo);
    }

    #[test]
    fn session_lock_travado_conta_como_rodando() {
        let pasta = temp("lock");
        fs::create_dir_all(pasta.join("world")).unwrap();
        assert!(!mundo_travado(&pasta, "world"));
        fs::write(pasta.join("world/session.lock"), "").unwrap();
        assert!(
            !mundo_travado(&pasta, "world"),
            "arquivo solto não é servidor rodando"
        );
        let aberto = File::options()
            .write(true)
            .open(pasta.join("world/session.lock"))
            .unwrap();
        aberto.lock().unwrap();
        assert!(mundo_travado(&pasta, "world"));
        assert!(
            !mundo_travado(&pasta, "../fora"),
            "mundo fora da pasta é ignorado"
        );
        drop(aberto);
        fs::remove_dir_all(pasta).unwrap();
    }

    fn temp(nome: &str) -> PathBuf {
        let pasta =
            std::env::temp_dir().join(format!("painel-processo-{nome}-{}", std::process::id()));
        let _ = fs::remove_dir_all(&pasta);
        fs::create_dir_all(&pasta).unwrap();
        pasta
    }

    /// Guarda os estados e linhas recebidos.
    #[derive(Default)]
    struct Gravador {
        estados: Mutex<Vec<Estado>>,
        linhas: Mutex<Vec<String>>,
    }

    impl Ouvinte for Arc<Gravador> {
        fn estado(&self, estado: Estado) {
            self.estados.lock().unwrap().push(estado);
        }
        fn linha(&self, linha: &str) {
            self.linhas.lock().unwrap().push(linha.to_string());
        }
    }

    fn gerenciador() -> (Arc<Gerenciador>, Arc<Gravador>) {
        let gravador = Arc::new(Gravador::default());
        (Gerenciador::novo(Box::new(Arc::clone(&gravador))), gravador)
    }

    #[test]
    fn forcar_exige_confirmacao_e_servidor_ligado() {
        let (g, gravador) = gerenciador();
        assert!(g.forcar(false).is_err());
        assert!(g.forcar(true).is_err());
        assert!(g.parar(Duration::ZERO).is_err());
        assert!(gravador.estados.lock().unwrap().is_empty());
        assert_eq!(g.estado(), Estado::Desligado);
        assert!(!g.tem_processo());
        assert_eq!(g.pid(), None);
        assert_eq!(g.tempo_ligado(), None);
    }

    #[test]
    fn java_inexistente_nao_muda_o_estado() {
        let (g, gravador) = gerenciador();
        let pasta = std::env::temp_dir();
        let erro = g
            .iniciar(Path::new("/nao/existe/java"), &[], &pasta, false)
            .unwrap_err();
        assert_eq!(erro, "Não foi possível iniciar o Java.");
        assert_eq!(g.estado(), Estado::Desligado);
        assert!(gravador.estados.lock().unwrap().is_empty());
    }

    #[test]
    fn servidor_ja_rodando_nao_inicia_outro() {
        let (g, _) = gerenciador();
        let erro = g
            .iniciar(Path::new("/bin/true"), &[], &std::env::temp_dir(), true)
            .unwrap_err();
        assert!(erro.contains("fora do painel"));
        assert_eq!(g.estado(), Estado::Desligado);
    }

    #[cfg(unix)]
    mod processo_falso {
        use super::*;
        use crate::servidor::metricas;
        use std::os::unix::fs::PermissionsExt;

        /// Servidor falso: imprime os argumentos e o `Done`, e sai ao ler `stop`.
        fn servidor_falso(pasta: &Path, conteudo: &str) -> PathBuf {
            let script = pasta.join("java-falso");
            fs::write(&script, conteudo).unwrap();
            fs::set_permissions(&script, fs::Permissions::from_mode(0o755)).unwrap();
            // Outro teste pode ter feito fork com o arquivo ainda aberto ("Text file busy"):
            // espera até o script poder ser executado.
            for _ in 0..100 {
                let rodou = Command::new(&script)
                    .stdin(Stdio::null())
                    .stdout(Stdio::null())
                    .status();
                if rodou.is_ok() {
                    break;
                }
                thread::sleep(Duration::from_millis(20));
            }
            script
        }

        const OBEDIENTE: &str = r#"#!/bin/sh
for a in "$@"; do echo "arg:$a"; done
echo "pasta:$(pwd)"
echo '[20:10:00] [Server thread/INFO]: Done (1.5s)! For help, type "help"'
while read linha; do
  if [ "$linha" = "stop" ]; then echo '[20:11:00] [Server thread/INFO]: Stopping the server'; exit 0; fi
done
"#;

        #[test]
        fn inicia_fica_online_e_para_com_stop() {
            let pasta = temp("falso");
            let java = servidor_falso(&pasta, OBEDIENTE);
            let (g, gravador) = gerenciador();
            let args = argumentos(1024, 2048, "server & calc.jar");
            g.iniciar(&java, &args, &pasta, false).unwrap();
            assert!(g.aguardar_fora_de(Estado::Iniciando, Duration::from_secs(5)));
            assert_eq!(g.estado(), Estado::Online);
            assert!(g.tem_processo());
            assert!(g.pid().is_some());
            assert!(g.tempo_ligado().is_some());

            assert_eq!(g.parar(Duration::from_secs(5)), Ok(true));
            assert_eq!(g.estado(), Estado::Desligado);
            assert_eq!(
                *gravador.estados.lock().unwrap(),
                [
                    Estado::Iniciando,
                    Estado::Online,
                    Estado::Parando,
                    Estado::Desligado
                ]
            );
            let linhas = gravador.linhas.lock().unwrap().join("\n");
            assert!(linhas.contains(
                "arg:-Xms1024M\narg:-Xmx2048M\narg:-jar\narg:server & calc.jar\narg:nogui"
            ));
            assert!(linhas.contains(&format!(
                "pasta:{}",
                pasta.canonicalize().unwrap().display()
            )));
            assert!(linhas.contains("Stopping the server"));
            fs::remove_dir_all(pasta).unwrap();
        }

        const COM_COMANDOS: &str = r#"#!/bin/sh
echo '[20:10:00] [Server thread/INFO]: Done (1.5s)! For help, type "help"'
while read linha; do
  case "$linha" in
    stop) exit 0 ;;
    list) echo '[20:12:00] [Server thread/INFO]: There are 1 of a max of 10 players online: Fulano1' ;;
    save-all) echo '[20:12:01] [Server thread/INFO]: Saving the game (this may take a moment!)'; echo '[20:12:01] [Server thread/INFO]: Saved the game' ;;
    *) echo "[20:12:02] [Server thread/INFO]: eco $linha" ;;
  esac
done
"#;

        #[test]
        fn envia_comando_pela_entrada_e_junta_a_resposta() {
            let pasta = temp("enviar");
            let java = servidor_falso(&pasta, COM_COMANDOS);
            let (g, _) = gerenciador();
            let cmd = |t: &str| Comando::livre(t).unwrap();
            let espera = Duration::from_secs(3);
            let silencio = Duration::from_millis(200);
            assert!(
                g.enviar(&cmd("list"), espera, silencio, None).is_err(),
                "desligado"
            );
            g.iniciar(&java, &[], &pasta, false).unwrap();
            assert!(g.aguardar_fora_de(Estado::Iniciando, Duration::from_secs(5)));
            let list = g.enviar(&cmd("list"), espera, silencio, None).unwrap();
            assert_eq!(list.len(), 1);
            assert!(list[0].contains("players online: Fulano1"));
            let save = g.enviar(&cmd("save-all"), espera, silencio, None).unwrap();
            assert_eq!(save.len(), 2);
            assert!(save[1].contains("Saved the game"));
            let say = g
                .enviar(&cmd("say a & b | c"), espera, silencio, None)
                .unwrap();
            assert!(say[0].ends_with("eco say a & b | c"));
            assert_eq!(g.parar(Duration::from_secs(5)), Ok(true));
            fs::remove_dir_all(pasta).unwrap();
        }

        const COM_SPARK: &str = r#"#!/bin/sh
echo '[20:10:00] [Server thread/INFO]: Done (1.5s)! For help, type "help"'
while read linha; do
  case "$linha" in
    stop) exit 0 ;;
    "spark tps")
      echo '[20:12:00] [Server thread/INFO]: TPS from last 5s, 10s, 1m, 5m, 15m:'
      echo '[20:12:00] [Server thread/INFO]: <Visitante> chat no meio'
      echo '[20:12:00] [Server thread/INFO]:  *20.0, 19.8, 19.9, 20.0, 20.0'
      echo '[20:12:00] [Server thread/INFO]: Tick durations (min/med/95%ile/max ms) from last 10s, 1m:'
      echo '[20:12:00] [Server thread/INFO]:  12.4/31.0/48.2/120.7;  10.1/30.2/52.3/350.1' ;;
  esac
done
"#;

        #[test]
        fn envio_silencioso_esconde_so_as_linhas_do_spark() {
            let pasta = temp("spark");
            let java = servidor_falso(&pasta, COM_SPARK);
            let (g, gravador) = gerenciador();
            g.iniciar(&java, &[], &pasta, false).unwrap();
            assert!(g.aguardar_fora_de(Estado::Iniciando, Duration::from_secs(5)));
            let cmd = Comando::livre("spark tps").unwrap();
            let resposta = g
                .enviar(
                    &cmd,
                    Duration::from_secs(3),
                    Duration::from_millis(200),
                    Some(metricas::eh_linha_do_spark),
                )
                .unwrap();
            assert_eq!(metricas::ler_spark_tps(&resposta), (Some(20.0), Some(31.0)));
            let no_console = gravador.linhas.lock().unwrap().join("\n");
            assert!(!no_console.contains("TPS from last"));
            assert!(!no_console.contains("Tick durations"));
            assert!(no_console.contains("<Visitante> chat no meio"));
            // Sem o modo silencioso, a mesma saída aparece no console.
            g.enviar(
                &cmd,
                Duration::from_secs(3),
                Duration::from_millis(200),
                None,
            )
            .unwrap();
            assert!(
                gravador
                    .linhas
                    .lock()
                    .unwrap()
                    .join("\n")
                    .contains("TPS from last")
            );
            assert_eq!(g.parar(Duration::from_secs(5)), Ok(true));
            fs::remove_dir_all(pasta).unwrap();
        }

        #[test]
        fn clique_duplo_em_iniciar_nao_abre_dois_servidores() {
            let pasta = temp("duplo");
            let java = servidor_falso(&pasta, OBEDIENTE);
            let (g, _) = gerenciador();
            let resultados: Vec<_> = (0..8)
                .map(|_| {
                    let (g, java, pasta) = (Arc::clone(&g), java.clone(), pasta.clone());
                    thread::spawn(move || g.iniciar(&java, &[], &pasta, false))
                })
                .collect::<Vec<_>>()
                .into_iter()
                .map(|t| t.join().unwrap())
                .collect();
            assert_eq!(resultados.iter().filter(|r| r.is_ok()).count(), 1);
            assert!(g.aguardar_fora_de(Estado::Iniciando, Duration::from_secs(5)));
            assert_eq!(g.parar(Duration::from_secs(5)), Ok(true));
            fs::remove_dir_all(pasta).unwrap();
        }

        #[test]
        fn processo_que_morre_sozinho_fica_travou() {
            let pasta = temp("travou");
            let java = servidor_falso(
                &pasta,
                "#!/bin/sh\necho 'Exception in server tick loop'\nexit 1\n",
            );
            let (g, _) = gerenciador();
            g.iniciar(&java, &[], &pasta, false).unwrap();
            assert!(g.aguardar_fora_de(Estado::Iniciando, Duration::from_secs(5)));
            assert_eq!(g.estado(), Estado::Travou);
            assert!(g.parar(Duration::ZERO).is_err());
            fs::remove_dir_all(pasta).unwrap();
        }

        #[test]
        fn servidor_que_ignora_stop_so_para_com_forcar_confirmado() {
            let pasta = temp("teimoso");
            let java = servidor_falso(
                &pasta,
                "#!/bin/sh\necho '[20:10:00] [Server thread/INFO]: Done (1s)! For help, type \"help\"'\nwhile true; do read linha || exit 0; done\n",
            );
            let (g, _) = gerenciador();
            g.iniciar(&java, &[], &pasta, false).unwrap();
            assert!(g.aguardar_fora_de(Estado::Iniciando, Duration::from_secs(5)));
            assert_eq!(g.parar(Duration::from_millis(300)), Ok(false));
            assert_eq!(g.estado(), Estado::Parando);
            assert!(g.forcar(false).is_err());
            assert_eq!(g.estado(), Estado::Parando);
            g.forcar(true).unwrap();
            assert!(g.aguardar_fora_de(Estado::Parando, Duration::from_secs(5)));
            assert_eq!(g.estado(), Estado::Desligado);
            fs::remove_dir_all(pasta).unwrap();
        }
    }
}
