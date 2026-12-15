//! Vigia do servidor: decide quando reiniciar depois de um travamento e quais notificações do
//! Windows mostrar (travou, voltou, desistiu, backup falhou, disco quase cheio). Só regras, sem
//! Tauri: a thread e as notificações ficam em `comandos::vigia`.

use std::collections::VecDeque;

use crate::servidor::backups::POUCO_ESPACO_BYTES;
use crate::servidor::processo::Estado;

/// Quantos reinícios automáticos cabem numa hora; depois disso o painel desiste e avisa.
pub const MAXIMO_REINICIOS_POR_HORA: usize = 3;
const UMA_HORA_S: u64 = 60 * 60;
/// Espera antes de reiniciar, para o Java soltar a porta e o `session.lock`.
pub const ESPERA_REINICIO_S: u64 = 10;
/// Intervalo mínimo entre duas notificações de backup com falha.
pub const INTERVALO_AVISO_BACKUP_S: u64 = 10 * 60;
/// O aviso de disco só volta a valer depois de o espaço livre passar disto (evita repetir
/// quando o livre fica oscilando perto do limite).
pub const FOLGA_DISCO_BYTES: u64 = 2 * 1024 * 1024 * 1024;

/// Reinícios automáticos da última hora.
#[derive(Debug, Default)]
pub struct Contador {
    instantes: VecDeque<u64>,
}

impl Contador {
    fn limpar(&mut self, agora: u64) {
        while self
            .instantes
            .front()
            .is_some_and(|&t| agora.saturating_sub(t) >= UMA_HORA_S)
        {
            self.instantes.pop_front();
        }
    }

    pub fn na_ultima_hora(&mut self, agora: u64) -> usize {
        self.limpar(agora);
        self.instantes.len()
    }

    pub fn marcar(&mut self, agora: u64) {
        self.limpar(agora);
        self.instantes.push_back(agora);
    }
}

/// Notificação do Windows.
#[derive(Debug, Clone, PartialEq, Eq)]
pub enum Notificacao {
    /// O processo morreu sozinho; `reiniciando` diz se o painel vai tentar de novo.
    Travou {
        reiniciando: bool,
    },
    /// Voltou a ficar online depois de um reinício automático.
    Voltou,
    /// O reinício automático não conseguiu nem iniciar o processo.
    ReinicioFalhou,
    BackupFalhou,
    DiscoQuaseCheio {
        livre_gb: u64,
    },
}

impl Notificacao {
    pub fn titulo(&self) -> &'static str {
        match self {
            Self::Travou { .. } => "O servidor travou",
            Self::Voltou => "O servidor voltou",
            Self::ReinicioFalhou => "Não foi possível reiniciar",
            Self::BackupFalhou => "O backup falhou",
            Self::DiscoQuaseCheio { .. } => "Disco quase cheio",
        }
    }

    pub fn texto(&self) -> String {
        match self {
            Self::Travou { reiniciando: true } => {
                format!("Reiniciando em {ESPERA_REINICIO_S} segundos.")
            }
            Self::Travou { reiniciando: false } => format!(
                "Já reiniciou {MAXIMO_REINICIOS_POR_HORA} vezes na última hora. Ficou desligado; \
                 confira o console antes de ligar de novo."
            ),
            Self::Voltou => "O servidor está online de novo.".into(),
            Self::ReinicioFalhou => {
                "O servidor ficou desligado. Confira o console e a configuração.".into()
            }
            Self::BackupFalhou => "O Textile Backup não conseguiu terminar. Veja o console.".into(),
            Self::DiscoQuaseCheio { livre_gb } => {
                format!("Restam {livre_gb} GB livres no disco do servidor. Apague backups antigos.")
            }
        }
    }
}

/// O que fazer depois de uma mudança de estado.
#[derive(Debug, Clone, PartialEq, Eq)]
pub enum Acao {
    Notificar(Notificacao),
    /// Reiniciar depois de `ESPERA_REINICIO_S`.
    Reiniciar,
}

/// Lembra se o servidor está voltando de um reinício automático.
#[derive(Debug, Default)]
pub struct Vigia {
    contador: Contador,
    reiniciando: bool,
}

impl Vigia {
    /// `Travou` vem só de um processo que saiu sem `stop` (ver `processo::transicao`).
    pub fn ao_mudar(&mut self, estado: Estado, agora: u64) -> Vec<Acao> {
        match estado {
            Estado::Travou => {
                let reiniciar = self.contador.na_ultima_hora(agora) < MAXIMO_REINICIOS_POR_HORA;
                self.reiniciando = reiniciar;
                let aviso = Acao::Notificar(Notificacao::Travou {
                    reiniciando: reiniciar,
                });
                if reiniciar {
                    self.contador.marcar(agora);
                    vec![aviso, Acao::Reiniciar]
                } else {
                    vec![aviso]
                }
            }
            Estado::Online if self.reiniciando => {
                self.reiniciando = false;
                vec![Acao::Notificar(Notificacao::Voltou)]
            }
            // Quem desliga ou para de propósito cancela a espera pelo "voltou".
            Estado::Desligado | Estado::Parando => {
                self.reiniciando = false;
                Vec::new()
            }
            _ => Vec::new(),
        }
    }

    /// Na hora de reiniciar: só segue se ninguém mexeu no servidor durante a espera.
    pub fn ainda_reiniciar(&mut self, estado: Estado) -> bool {
        let seguir = self.reiniciando && estado == Estado::Travou;
        if !seguir {
            self.reiniciando = false;
        }
        seguir
    }

    /// O reinício não chegou a iniciar o processo.
    pub fn reinicio_falhou(&mut self) -> Notificacao {
        self.reiniciando = false;
        Notificacao::ReinicioFalhou
    }

    pub fn reinicios_na_ultima_hora(&mut self, agora: u64) -> usize {
        self.contador.na_ultima_hora(agora)
    }
}

/// Avisa uma vez quando o livre cai abaixo de 10 GB; volta a valer acima de 12 GB.
#[derive(Debug, Default)]
pub struct AvisoDisco {
    avisado: bool,
}

impl AvisoDisco {
    pub fn ver(&mut self, livre: Option<u64>) -> Option<Notificacao> {
        let livre = livre?;
        if livre < POUCO_ESPACO_BYTES {
            if self.avisado {
                return None;
            }
            self.avisado = true;
            return Some(Notificacao::DiscoQuaseCheio {
                livre_gb: livre / (1024 * 1024 * 1024),
            });
        }
        if livre >= POUCO_ESPACO_BYTES + FOLGA_DISCO_BYTES {
            self.avisado = false;
        }
        None
    }
}

/// No máximo um aviso de backup com falha a cada 10 min (o Textile repete o erro em várias
/// linhas).
#[derive(Debug, Default)]
pub struct AvisoBackup {
    ultimo: Option<u64>,
}

impl AvisoBackup {
    pub fn ver(&mut self, agora: u64) -> Option<Notificacao> {
        if self
            .ultimo
            .is_some_and(|t| agora.saturating_sub(t) < INTERVALO_AVISO_BACKUP_S)
        {
            return None;
        }
        self.ultimo = Some(agora);
        Some(Notificacao::BackupFalhou)
    }
}

#[cfg(test)]
mod testes {
    use super::*;
    use Estado::*;

    const GB: u64 = 1024 * 1024 * 1024;

    #[test]
    fn contador_esquece_o_que_passou_de_uma_hora() {
        let mut c = Contador::default();
        c.marcar(0);
        c.marcar(100);
        assert_eq!(c.na_ultima_hora(200), 2);
        assert_eq!(c.na_ultima_hora(UMA_HORA_S - 1), 2);
        assert_eq!(c.na_ultima_hora(UMA_HORA_S), 1);
        assert_eq!(c.na_ultima_hora(UMA_HORA_S + 100), 0);
    }

    #[test]
    fn contador_aguenta_relogio_que_volta() {
        let mut c = Contador::default();
        c.marcar(1_000);
        assert_eq!(c.na_ultima_hora(10), 1);
    }

    #[test]
    fn reinicia_ate_tres_vezes_por_hora_e_depois_desiste() {
        let mut v = Vigia::default();
        for i in 0..MAXIMO_REINICIOS_POR_HORA as u64 {
            let acoes = v.ao_mudar(Travou, i * 60);
            assert_eq!(
                acoes,
                vec![
                    Acao::Notificar(Notificacao::Travou { reiniciando: true }),
                    Acao::Reiniciar
                ]
            );
            assert!(v.ainda_reiniciar(Travou));
            v.ao_mudar(Iniciando, i * 60 + 10);
        }
        assert_eq!(
            v.ao_mudar(Travou, 300),
            vec![Acao::Notificar(Notificacao::Travou { reiniciando: false })]
        );
        assert!(!v.ainda_reiniciar(Travou));
        assert_eq!(v.reinicios_na_ultima_hora(300), MAXIMO_REINICIOS_POR_HORA);
        // Passada a hora, volta a reiniciar.
        assert!(
            v.ao_mudar(Travou, UMA_HORA_S + 200)
                .contains(&Acao::Reiniciar)
        );
    }

    #[test]
    fn avisa_que_voltou_so_depois_de_reinicio_automatico() {
        let mut v = Vigia::default();
        assert!(v.ao_mudar(Online, 0).is_empty());
        v.ao_mudar(Travou, 10);
        assert!(v.ainda_reiniciar(Travou));
        assert!(v.ao_mudar(Iniciando, 20).is_empty());
        assert_eq!(
            v.ao_mudar(Online, 30),
            vec![Acao::Notificar(Notificacao::Voltou)]
        );
        assert!(v.ao_mudar(Online, 40).is_empty());
    }

    #[test]
    fn parar_de_proposito_nao_gera_aviso() {
        let mut v = Vigia::default();
        for estado in [Iniciando, Online, Parando, Desligado] {
            assert!(v.ao_mudar(estado, 0).is_empty(), "{estado:?}");
        }
    }

    #[test]
    fn nao_reinicia_se_alguem_mexeu_durante_a_espera() {
        let mut v = Vigia::default();
        v.ao_mudar(Travou, 0);
        // A pessoa ligou na mão antes dos 10 s.
        assert!(!v.ainda_reiniciar(Iniciando));
        assert!(v.ao_mudar(Online, 20).is_empty());

        let mut v = Vigia::default();
        v.ao_mudar(Travou, 0);
        v.ao_mudar(Desligado, 5);
        assert!(!v.ainda_reiniciar(Travou));
    }

    #[test]
    fn reinicio_que_falha_avisa_e_nao_espera_o_voltou() {
        let mut v = Vigia::default();
        v.ao_mudar(Travou, 0);
        assert!(v.ainda_reiniciar(Travou));
        assert_eq!(v.reinicio_falhou(), Notificacao::ReinicioFalhou);
        assert!(v.ao_mudar(Online, 30).is_empty());
    }

    #[test]
    fn disco_avisa_uma_vez_com_folga() {
        let mut d = AvisoDisco::default();
        assert_eq!(d.ver(None), None);
        assert_eq!(d.ver(Some(50 * GB)), None);
        assert_eq!(
            d.ver(Some(9 * GB + 5)),
            Some(Notificacao::DiscoQuaseCheio { livre_gb: 9 })
        );
        assert_eq!(d.ver(Some(8 * GB)), None);
        // Subiu, mas ainda dentro da folga: não repete.
        assert_eq!(d.ver(Some(11 * GB)), None);
        assert_eq!(d.ver(Some(9 * GB)), None);
        assert_eq!(d.ver(Some(12 * GB)), None);
        assert!(d.ver(Some(9 * GB)).is_some());
    }

    #[test]
    fn backup_avisa_no_maximo_a_cada_dez_minutos() {
        let mut b = AvisoBackup::default();
        assert_eq!(b.ver(100), Some(Notificacao::BackupFalhou));
        assert_eq!(b.ver(101), None);
        assert_eq!(b.ver(100 + INTERVALO_AVISO_BACKUP_S - 1), None);
        assert_eq!(
            b.ver(100 + INTERVALO_AVISO_BACKUP_S),
            Some(Notificacao::BackupFalhou)
        );
    }

    #[test]
    fn textos_curtos_e_sem_dados_do_servidor() {
        let todas = [
            Notificacao::Travou { reiniciando: true },
            Notificacao::Travou { reiniciando: false },
            Notificacao::Voltou,
            Notificacao::ReinicioFalhou,
            Notificacao::BackupFalhou,
            Notificacao::DiscoQuaseCheio { livre_gb: 3 },
        ];
        for n in todas {
            assert!(!n.titulo().is_empty());
            let texto = n.texto();
            assert!(!texto.is_empty() && texto.chars().count() <= 200, "{texto}");
        }
        assert!(
            Notificacao::Travou { reiniciando: true }
                .texto()
                .contains("10 segundos")
        );
        assert!(
            Notificacao::DiscoQuaseCheio { livre_gb: 3 }
                .texto()
                .contains("3 GB")
        );
    }
}
