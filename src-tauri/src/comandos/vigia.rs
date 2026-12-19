//! Vigia do servidor: uma thread recebe as mudanças de estado e as linhas de erro do Textile,
//! reinicia o servidor depois de um travamento (até N vezes por hora, configurável) e mostra
//! notificações do Windows. As regras ficam em `servidor::vigia`.
//!
//! A thread existe porque `Emissor::estado` roda com o lock do `Gerenciador` preso: reiniciar
//! dali travaria. Aqui o estado só entra num canal.
//!
//! As notificações saem do Rust pelo `tauri-plugin-notification`; o webview não ganha
//! permissão nenhuma.
//!
//! Comandos: `obter_config_vigia` (V) e `salvar_config_vigia` (A), do bloco "Se o servidor
//! travar" da tela Agendamentos.

use std::path::PathBuf;
use std::sync::mpsc::{self, Receiver, RecvTimeoutError, Sender};
use std::sync::{Arc, Mutex, MutexGuard};
use std::time::{Duration, SystemTime, UNIX_EPOCH};

use tauri::{AppHandle, Manager, State};
use tauri_plugin_notification::NotificationExt;

use crate::comandos::backups as cmd_backups;
use crate::comandos::historico::registrar;
use crate::comandos::inicio::disco;
use crate::comandos::log::LogVivo;
use crate::comandos::servidor::iniciar_e_registrar;
use crate::seguranca::nivel::{self, Nivel};
use crate::servidor::backups::erro_do_textile;
use crate::servidor::historico::{self, Resultado};
use crate::servidor::pastas::Pastas;
use crate::servidor::processo::{Estado, Gerenciador};
use crate::servidor::vigia::{
    self, Acao, AvisoBackup, AvisoDisco, ConfigVigia, ESPERA_REINICIO_S, Notificacao, Vigia,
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

/// Configuração compartilhada entre a thread e os comandos.
type Compartilhada = Arc<Mutex<ConfigVigia>>;

fn travar(config: &Compartilhada) -> MutexGuard<'_, ConfigVigia> {
    config.lock().unwrap_or_else(|e| e.into_inner())
}

/// Entrada do canal e configuração, registradas no `setup`.
pub struct Vigilancia {
    entrada: Mutex<Sender<Evento>>,
    config: Compartilhada,
    dados: Option<PathBuf>,
}

impl Vigilancia {
    /// Lê a configuração de `painel/vigia.json` e devolve o lado da thread.
    fn nova(dados: Option<PathBuf>) -> (Self, Receiver<Evento>) {
        let config = dados.as_deref().map(vigia::ler).unwrap_or_default();
        let (entrada, saida) = mpsc::channel();
        let vigilancia = Self {
            entrada: Mutex::new(entrada),
            config: Arc::new(Mutex::new(config)),
            dados,
        };
        (vigilancia, saida)
    }

    fn enviar(&self, evento: Evento) {
        let _ = self
            .entrada
            .lock()
            .unwrap_or_else(|e| e.into_inner())
            .send(evento);
    }

    fn remetente(&self) -> Sender<Evento> {
        self.entrada
            .lock()
            .unwrap_or_else(|e| e.into_inner())
            .clone()
    }

    pub fn config(&self) -> ConfigVigia {
        *travar(&self.config)
    }

    /// Valida, grava e passa a valer no próximo travamento.
    pub fn salvar(&self, nova: ConfigVigia) -> Result<ConfigVigia, String> {
        let pasta = self
            .dados
            .as_deref()
            .ok_or_else(|| String::from("A pasta de dados do painel não foi encontrada."))?;
        let salva = vigia::gravar(pasta, nova)?;
        *travar(&self.config) = salva;
        Ok(salva)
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
    config: Compartilhada,
    vigia: Vigia,
    disco: AvisoDisco,
    backup: AvisoBackup,
    reiniciar_em: Option<u64>,
    proximo_disco: u64,
}

impl<A: Ambiente> Trabalho<A> {
    pub fn novo(ambiente: A, config: Compartilhada) -> Self {
        Self {
            ambiente,
            config,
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
                let config = *travar(&self.config);
                for acao in self.vigia.ao_mudar(estado, agora, config) {
                    match acao {
                        Acao::Notificar(n) => self.ambiente.notificar(&n),
                        Acao::Reiniciar => self.reiniciar_em = Some(agora + ESPERA_REINICIO_S),
                    }
                }
                if estado == Estado::Travou && self.reiniciar_em.is_none() {
                    let detalhe = if config.reiniciar {
                        format!(
                            "o servidor travou {} vezes na última hora; ficou desligado",
                            config.maximo_por_hora
                        )
                    } else {
                        "o servidor travou; reinício automático desligado".into()
                    };
                    historico::registrar(
                        "reinicio_automatico",
                        Nivel::A,
                        Resultado::Erro,
                        &detalhe,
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
        let maximo = travar(&self.config).maximo_por_hora;
        let detalhe = format!("o servidor travou; tentativa {tentativa} de {maximo}");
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
    if let Some(vigilancia) = app.try_state::<Vigilancia>() {
        vigilancia.enviar(Evento::Estado(estado));
    }
}

/// Cria a vigilância (no `setup`), liga o log aos avisos de backup e inicia a thread.
pub fn iniciar(app: &AppHandle, log: &LogVivo) -> Vigilancia {
    let (vigilancia, saida) = Vigilancia::nova(app.try_state::<Pastas>().map(|p| p.dados()));
    let do_log = Mutex::new(vigilancia.remetente());
    log.ao_receber(move |linha| {
        if erro_do_textile(linha).is_some() {
            let _ = do_log
                .lock()
                .unwrap_or_else(|e| e.into_inner())
                .send(Evento::BackupFalhou);
        }
    });
    let ambiente = AmbienteDoApp { app: app.clone() };
    let config = Arc::clone(&vigilancia.config);
    std::thread::spawn(move || rodar(&mut Trabalho::novo(ambiente, config), &saida));
    vigilancia
}

fn descrever(config: &ConfigVigia) -> String {
    if config.reiniciar {
        format!("reiniciar sozinho, até {} por hora", config.maximo_por_hora)
    } else {
        "não reiniciar sozinho".into()
    }
}

/// O que fazer quando o servidor travar.
#[tauri::command]
pub fn obter_config_vigia(vigilancia: State<'_, Vigilancia>) -> Result<ConfigVigia, String> {
    nivel::exigir("obter_config_vigia")?;
    Ok(vigilancia.config())
}

/// Liga ou desliga o reinício automático e muda o máximo por hora (1 a 10).
#[tauri::command]
pub fn salvar_config_vigia(
    vigilancia: State<'_, Vigilancia>,
    config: ConfigVigia,
) -> Result<ConfigVigia, String> {
    nivel::exigir("salvar_config_vigia")?;
    let resultado = vigilancia.salvar(config);
    registrar("salvar_config_vigia", &resultado, &descrever(&config));
    resultado
}

#[cfg(test)]
mod testes {
    use super::*;
    use std::cell::RefCell;
    use std::fs;

    use crate::servidor::vigia::Reinicio;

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

    fn config_padrao() -> Compartilhada {
        Arc::new(Mutex::new(ConfigVigia::default()))
    }

    fn trabalho(falso: Falso) -> Trabalho<Falso> {
        let mut t = Trabalho::novo(falso, config_padrao());
        // Já conferiu o disco no início.
        t.proximo_disco = u64::MAX;
        t
    }

    fn pasta(nome: &str) -> PathBuf {
        let pasta =
            std::env::temp_dir().join(format!("painel-cmd-vigia-{nome}-{}", std::process::id()));
        let _ = fs::remove_dir_all(&pasta);
        fs::create_dir_all(&pasta).unwrap();
        pasta
    }

    #[test]
    fn travou_avisa_e_reinicia_depois_da_espera() {
        let mut t = trabalho(Falso::default());
        t.tratar(Evento::Estado(Estado::Travou), 100);
        assert_eq!(
            *t.ambiente().avisos.borrow(),
            vec![Notificacao::Travou(Reinicio::Agora)]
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
        let maximo = ConfigVigia::default().maximo_por_hora;
        for i in 0..=u64::from(maximo) {
            t.tratar(Evento::Estado(Estado::Travou), i * 100);
            t.tique(i * 100 + ESPERA_REINICIO_S);
            t.tratar(Evento::Estado(Estado::Iniciando), i * 100 + 20);
        }
        assert_eq!(*t.ambiente().reinicios.borrow(), u32::from(maximo));
        assert_eq!(
            t.ambiente().avisos.borrow().last(),
            Some(&Notificacao::Travou(Reinicio::Limite(maximo)))
        );
    }

    #[test]
    fn a_configuracao_salva_vale_no_proximo_travamento() {
        let pasta = pasta("salva");
        let (vigilancia, _saida) = Vigilancia::nova(Some(pasta.clone()));
        assert_eq!(vigilancia.config(), ConfigVigia::default());
        let mut t = Trabalho::novo(Falso::default(), Arc::clone(&vigilancia.config));
        t.proximo_disco = u64::MAX;

        let desligado = ConfigVigia {
            reiniciar: false,
            maximo_por_hora: 2,
        };
        assert_eq!(vigilancia.salvar(desligado), Ok(desligado));
        t.tratar(Evento::Estado(Estado::Travou), 0);
        t.tique(ESPERA_REINICIO_S);
        assert_eq!(*t.ambiente().reinicios.borrow(), 0);
        assert_eq!(
            *t.ambiente().avisos.borrow(),
            vec![Notificacao::Travou(Reinicio::Desligado)]
        );

        // Ficou gravada: uma vigilância nova lê o mesmo valor.
        let (outra, _) = Vigilancia::nova(Some(pasta.clone()));
        assert_eq!(outra.config(), desligado);
        let _ = fs::remove_dir_all(&pasta);
    }

    #[test]
    fn seguranca_recusa_configuracao_fora_da_faixa() {
        let pasta = pasta("faixa");
        let (vigilancia, _) = Vigilancia::nova(Some(pasta.clone()));
        for maximo in [0, 11, u8::MAX] {
            let erro = vigilancia
                .salvar(ConfigVigia {
                    reiniciar: true,
                    maximo_por_hora: maximo,
                })
                .unwrap_err();
            assert!(erro.contains("de 1 a 10"), "{erro}");
        }
        assert_eq!(vigilancia.config(), ConfigVigia::default());
        assert!(!pasta.join(vigia::ARQUIVO_VIGIA).exists());
        let _ = fs::remove_dir_all(&pasta);
    }

    #[test]
    fn sem_pasta_de_dados_nao_grava() {
        let (vigilancia, _) = Vigilancia::nova(None);
        assert!(vigilancia.salvar(ConfigVigia::default()).is_err());
    }

    #[test]
    fn descreve_a_configuracao_para_o_historico() {
        assert_eq!(
            descrever(&ConfigVigia::default()),
            "reiniciar sozinho, até 3 por hora"
        );
        assert_eq!(
            descrever(&ConfigVigia {
                reiniciar: false,
                maximo_por_hora: 3
            }),
            "não reiniciar sozinho"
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
        let mut t = Trabalho::novo(
            Falso {
                livre: Some(5 * GB),
                ..Falso::default()
            },
            config_padrao(),
        );
        t.tique(0);
        assert_eq!(
            *t.ambiente().avisos.borrow(),
            vec![Notificacao::DiscoQuaseCheio { livre_gb: 5 }]
        );
        assert_eq!(
            t.proximo_disco, 600,
            "a próxima conferência é daqui a 10 min"
        );
        t.tique(599);
        assert_eq!(t.proximo_disco, 600, "antes dos 10 min não confere");
        t.tique(600);
        assert_eq!(t.proximo_disco, 1200);
        assert_eq!(t.ambiente().avisos.borrow().len(), 1, "repetiu o aviso");
    }

    #[test]
    fn a_thread_termina_quando_o_canal_fecha() {
        let (vigilancia, saida) = Vigilancia::nova(None);
        vigilancia.enviar(Evento::BackupFalhou);
        drop(vigilancia);
        let mut t = trabalho(Falso::default());
        rodar(&mut t, &saida);
        assert_eq!(
            *t.ambiente().avisos.borrow(),
            vec![Notificacao::BackupFalhou]
        );
    }
}
