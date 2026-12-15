//! Vigia do servidor: uma thread recebe as mudanças de estado e as linhas de erro do Textile,
//! reinicia o servidor depois de um travamento (até 3 vezes por hora) e mostra notificações do
//! Windows. As regras ficam em `servidor::vigia`.
//!
//! A thread existe porque `Emissor::estado` roda com o lock do `Gerenciador` preso: reiniciar
//! dali travaria. Aqui o estado só entra num canal.
//!
//! As notificações saem do Rust pelo `tauri-plugin-notification`; o webview não ganha
//! permissão nenhuma.

use std::sync::Arc;
use std::sync::Mutex;
use std::sync::mpsc::{self, Receiver, RecvTimeoutError, Sender};
use std::time::{Duration, SystemTime, UNIX_EPOCH};

use tauri::{AppHandle, Manager};
use tauri_plugin_notification::NotificationExt;

use crate::comandos::backups as cmd_backups;
use crate::comandos::inicio::disco;
use crate::comandos::log::LogVivo;
use crate::comandos::servidor::iniciar_e_registrar;
use crate::seguranca::nivel::Nivel;
use crate::servidor::backups::erro_do_textile;
use crate::servidor::historico::{self, Resultado};
use crate::servidor::processo::{Estado, Gerenciador};
use crate::servidor::vigia::{
    Acao, AvisoBackup, AvisoDisco, ESPERA_REINICIO_S, MAXIMO_REINICIOS_POR_HORA, Notificacao, Vigia,
};

/// De quanto em quanto tempo o disco é conferido.
const INTERVALO_DISCO_S: u64 = 10 * 60;
/// Tique da thread: quanto um reinício pode atrasar além dos 10 s.
const TIQUE: Duration = Duration::from_secs(1);

/// O que chega à thread.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum Evento {
    Estado(Estado),
    BackupFalhou,
}

/// Entrada do canal, registrada no `setup`.
pub struct Canal(Mutex<Sender<Evento>>);

impl Canal {
    fn enviar(&self, evento: Evento) {
        let _ = self
            .0
            .lock()
            .unwrap_or_else(|e| e.into_inner())
            .send(evento);
    }
}

/// O que a thread precisa do mundo de fora. Separado para os testes não precisarem do Tauri.
pub trait Ambiente {
    fn estado(&self) -> Estado;
    fn reiniciar(&self) -> Result<(), String>;
    /// Bytes livres no disco do servidor.
    fn livre(&self) -> Option<u64>;
    fn notificar(&self, notificacao: &Notificacao);
}

/// Estado da thread: as regras mais o reinício e a conferência de disco pendentes.
pub struct Trabalho<A: Ambiente> {
    ambiente: A,
    vigia: Vigia,
    disco: AvisoDisco,
    backup: AvisoBackup,
    reiniciar_em: Option<u64>,
    proximo_disco: u64,
}

impl<A: Ambiente> Trabalho<A> {
    pub fn novo(ambiente: A) -> Self {
        Self {
            ambiente,
            vigia: Vigia::default(),
            disco: AvisoDisco::default(),
            backup: AvisoBackup::default(),
            reiniciar_em: None,
            proximo_disco: 0,
        }
    }

    pub fn tratar(&mut self, evento: Evento, agora: u64) {
        match evento {
            Evento::Estado(estado) => {
                for acao in self.vigia.ao_mudar(estado, agora) {
                    match acao {
                        Acao::Notificar(n) => self.ambiente.notificar(&n),
                        Acao::Reiniciar => self.reiniciar_em = Some(agora + ESPERA_REINICIO_S),
                    }
                }
                if estado == Estado::Travou && self.reiniciar_em.is_none() {
                    historico::registrar(
                        "reinicio_automatico",
                        Nivel::A,
                        Resultado::Erro,
                        &format!(
                            "o servidor travou {MAXIMO_REINICIOS_POR_HORA} vezes na última hora; \
                             ficou desligado"
                        ),
                    );
                }
            }
            Evento::BackupFalhou => {
                if let Some(n) = self.backup.ver(agora) {
                    self.ambiente.notificar(&n);
                }
            }
        }
    }

    pub fn tique(&mut self, agora: u64) {
        if self.reiniciar_em.is_some_and(|t| agora >= t) {
            self.reiniciar_em = None;
            self.reiniciar(agora);
        }
        if agora >= self.proximo_disco {
            self.proximo_disco = agora + INTERVALO_DISCO_S;
            if let Some(n) = self.disco.ver(self.ambiente.livre()) {
                self.ambiente.notificar(&n);
            }
        }
    }

    fn reiniciar(&mut self, agora: u64) {
        if !self.vigia.ainda_reiniciar(self.ambiente.estado()) {
            return;
        }
        let tentativa = self.vigia.reinicios_na_ultima_hora(agora);
        let detalhe =
            format!("o servidor travou; tentativa {tentativa} de {MAXIMO_REINICIOS_POR_HORA}");
        match self.ambiente.reiniciar() {
            Ok(()) => historico::registrar(
                "reinicio_automatico",
                Nivel::A,
                Resultado::Sucesso,
                &detalhe,
            ),
            Err(erro) => {
                historico::registrar(
                    "reinicio_automatico",
                    Nivel::A,
                    Resultado::Erro,
                    &format!("{detalhe} · {erro}"),
                );
                let n = self.vigia.reinicio_falhou();
                self.ambiente.notificar(&n);
            }
        }
    }

    #[cfg(test)]
    fn ambiente(&self) -> &A {
        &self.ambiente
    }
}

fn agora() -> u64 {
    SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .map_or(0, |d| d.as_secs())
}

/// Recebe os eventos até o canal fechar, com um tique por segundo.
pub fn rodar<A: Ambiente>(trabalho: &mut Trabalho<A>, eventos: &Receiver<Evento>) {
    loop {
        match eventos.recv_timeout(TIQUE) {
            Ok(evento) => trabalho.tratar(evento, agora()),
            Err(RecvTimeoutError::Timeout) => {}
            Err(RecvTimeoutError::Disconnected) => return,
        }
        trabalho.tique(agora());
    }
}

/// O mundo de verdade: gerenciador do app, disco da pasta configurada e notificações do Windows.
struct AmbienteDoApp {
    app: AppHandle,
}

impl Ambiente for AmbienteDoApp {
    fn estado(&self) -> Estado {
        self.app.state::<Arc<Gerenciador>>().estado()
    }

    fn reiniciar(&self) -> Result<(), String> {
        iniciar_e_registrar(&self.app)
    }

    fn livre(&self) -> Option<u64> {
        let base = cmd_backups::base(&self.app).ok()?;
        disco(&base).map(|(livre, _)| livre)
    }

    fn notificar(&self, notificacao: &Notificacao) {
        let _ = self
            .app
            .notification()
            .builder()
            .title(notificacao.titulo())
            .body(notificacao.texto())
            .show();
    }
}

/// Chamado pelo `Emissor` a cada mudança de estado. Só põe no canal.
pub fn ao_mudar_estado(app: &AppHandle, estado: Estado) {
    if let Some(canal) = app.try_state::<Canal>() {
        canal.enviar(Evento::Estado(estado));
    }
}

/// Cria o canal (no `setup`), liga o log aos avisos de backup e inicia a thread.
pub fn iniciar(app: &AppHandle, log: &LogVivo) -> Canal {
    let (entrada, saida) = mpsc::channel();
    let do_log = Mutex::new(entrada.clone());
    log.ao_receber(move |linha| {
        if erro_do_textile(linha).is_some() {
            let _ = do_log
                .lock()
                .unwrap_or_else(|e| e.into_inner())
                .send(Evento::BackupFalhou);
        }
    });
    let ambiente = AmbienteDoApp { app: app.clone() };
    std::thread::spawn(move || rodar(&mut Trabalho::novo(ambiente), &saida));
    Canal(Mutex::new(entrada))
}

#[cfg(test)]
mod testes {
    use super::*;
    use std::cell::RefCell;

    const GB: u64 = 1024 * 1024 * 1024;

    #[derive(Default)]
    struct Falso {
        estado: RefCell<Option<Estado>>,
        reinicios: RefCell<u32>,
        recusar: bool,
        livre: Option<u64>,
        avisos: RefCell<Vec<Notificacao>>,
    }

    impl Ambiente for Falso {
        fn estado(&self) -> Estado {
            self.estado.borrow().unwrap_or(Estado::Travou)
        }
        fn reiniciar(&self) -> Result<(), String> {
            *self.reinicios.borrow_mut() += 1;
            if self.recusar {
                Err("Não achei o .jar do servidor na pasta configurada.".into())
            } else {
                Ok(())
            }
        }
        fn livre(&self) -> Option<u64> {
            self.livre
        }
        fn notificar(&self, n: &Notificacao) {
            self.avisos.borrow_mut().push(n.clone());
        }
    }

    fn trabalho(falso: Falso) -> Trabalho<Falso> {
        let mut t = Trabalho::novo(falso);
        // Já conferiu o disco no início.
        t.proximo_disco = u64::MAX;
        t
    }

    #[test]
    fn travou_avisa_e_reinicia_depois_da_espera() {
        let mut t = trabalho(Falso::default());
        t.tratar(Evento::Estado(Estado::Travou), 100);
        assert_eq!(
            *t.ambiente().avisos.borrow(),
            vec![Notificacao::Travou { reiniciando: true }]
        );
        t.tique(100 + ESPERA_REINICIO_S - 1);
        assert_eq!(*t.ambiente().reinicios.borrow(), 0);
        t.tique(100 + ESPERA_REINICIO_S);
        assert_eq!(*t.ambiente().reinicios.borrow(), 1);
        t.tique(200);
        assert_eq!(*t.ambiente().reinicios.borrow(), 1, "reiniciou duas vezes");

        t.tratar(Evento::Estado(Estado::Iniciando), 120);
        t.tratar(Evento::Estado(Estado::Online), 150);
        assert_eq!(
            t.ambiente().avisos.borrow().last(),
            Some(&Notificacao::Voltou)
        );
    }

    #[test]
    fn para_de_reiniciar_depois_do_limite() {
        let mut t = trabalho(Falso::default());
        for i in 0..=MAXIMO_REINICIOS_POR_HORA as u64 {
            t.tratar(Evento::Estado(Estado::Travou), i * 100);
            t.tique(i * 100 + ESPERA_REINICIO_S);
            t.tratar(Evento::Estado(Estado::Iniciando), i * 100 + 20);
        }
        assert_eq!(
            *t.ambiente().reinicios.borrow(),
            MAXIMO_REINICIOS_POR_HORA as u32
        );
        assert_eq!(
            t.ambiente().avisos.borrow().last(),
            Some(&Notificacao::Travou { reiniciando: false })
        );
    }

    #[test]
    fn nao_reinicia_se_a_pessoa_ja_ligou() {
        let falso = Falso::default();
        *falso.estado.borrow_mut() = Some(Estado::Online);
        let mut t = trabalho(falso);
        t.tratar(Evento::Estado(Estado::Travou), 0);
        t.tique(ESPERA_REINICIO_S);
        assert_eq!(*t.ambiente().reinicios.borrow(), 0);
    }

    #[test]
    fn reinicio_recusado_avisa() {
        let mut t = trabalho(Falso {
            recusar: true,
            ..Falso::default()
        });
        t.tratar(Evento::Estado(Estado::Travou), 0);
        t.tique(ESPERA_REINICIO_S);
        assert_eq!(
            t.ambiente().avisos.borrow().last(),
            Some(&Notificacao::ReinicioFalhou)
        );
    }

    #[test]
    fn backup_que_falha_avisa_uma_vez_por_intervalo() {
        let mut t = trabalho(Falso::default());
        t.tratar(Evento::BackupFalhou, 0);
        t.tratar(Evento::BackupFalhou, 1);
        assert_eq!(
            *t.ambiente().avisos.borrow(),
            vec![Notificacao::BackupFalhou]
        );
    }

    #[test]
    fn confere_o_disco_a_cada_dez_minutos() {
        let mut t = Trabalho::novo(Falso {
            livre: Some(5 * GB),
            ..Falso::default()
        });
        t.tique(0);
        assert_eq!(
            *t.ambiente().avisos.borrow(),
            vec![Notificacao::DiscoQuaseCheio { livre_gb: 5 }]
        );
        assert_eq!(t.proximo_disco, INTERVALO_DISCO_S);
        t.tique(INTERVALO_DISCO_S);
        assert_eq!(t.ambiente().avisos.borrow().len(), 1, "repetiu o aviso");
    }

    #[test]
    fn a_thread_termina_quando_o_canal_fecha() {
        let (entrada, saida) = mpsc::channel();
        entrada.send(Evento::BackupFalhou).unwrap();
        drop(entrada);
        let mut t = trabalho(Falso::default());
        rodar(&mut t, &saida);
        assert_eq!(
            *t.ambiente().avisos.borrow(),
            vec![Notificacao::BackupFalhou]
        );
    }
}
