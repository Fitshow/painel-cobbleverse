//! Vigia do servidor: decide quando reiniciar depois de um travamento e quais notificações do
//! Windows mostrar (travou, voltou, desistiu, backup falhou, disco quase cheio). Só regras, sem
//! Tauri: a thread e as notificações ficam em `comandos::vigia`.

use std::collections::VecDeque;
use std::fs;
use std::path::Path;

use serde::{Deserialize, Serialize};

use crate::servidor::backups::POUCO_ESPACO_BYTES;
use crate::servidor::copia::gravar_atomico;
use crate::servidor::processo::Estado;

/// Arquivo da configuração do vigia, dentro de `painel/`.
pub const ARQUIVO_VIGIA: &str = "vigia.json";
const LIMITE_ARQUIVO: u64 = 64 * 1024;
/// Faixa aceita para o máximo de reinícios automáticos por hora.
pub const TENTATIVAS_MINIMO: u8 = 1;
pub const TENTATIVAS_MAXIMO: u8 = 10;
const UMA_HORA_S: u64 = 60 * 60;

/// O que fazer quando o servidor trava (bloco "Se o servidor travar" da tela Agendamentos).
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct ConfigVigia {
    /// Reiniciar sozinho depois de um travamento.
    pub reiniciar: bool,
    /// Quantos reinícios automáticos cabem numa hora; depois disso o painel desiste e avisa.
    pub maximo_por_hora: u8,
}

impl Default for ConfigVigia {
    fn default() -> Self {
        Self {
            reiniciar: true,
            maximo_por_hora: 3,
        }
    }
}

/// Confere a faixa do máximo por hora.
pub fn validar(config: ConfigVigia) -> Result<ConfigVigia, String> {
    if !(TENTATIVAS_MINIMO..=TENTATIVAS_MAXIMO).contains(&config.maximo_por_hora) {
        return Err(format!(
            "O máximo de tentativas por hora vai de {TENTATIVAS_MINIMO} a {TENTATIVAS_MAXIMO}."
        ));
    }
    Ok(config)
}

/// Lê a configuração; arquivo ausente, grande demais, corrompido ou fora da faixa vale o padrão.
pub fn ler(pasta_dados: &Path) -> ConfigVigia {
    let caminho = pasta_dados.join(ARQUIVO_VIGIA);
    let Ok(info) = fs::symlink_metadata(&caminho) else {
        return ConfigVigia::default();
    };
    if !info.is_file() || info.len() > LIMITE_ARQUIVO {
        return ConfigVigia::default();
    }
    fs::read_to_string(&caminho)
        .ok()
        .and_then(|texto| serde_json::from_str(&texto).ok())
        .and_then(|config| validar(config).ok())
        .unwrap_or_default()
}

/// Valida e grava de forma atômica.
pub fn gravar(pasta_dados: &Path, config: ConfigVigia) -> Result<ConfigVigia, String> {
    let config = validar(config)?;
    let json = serde_json::to_vec_pretty(&config)
        .map_err(|_| String::from("Não foi possível guardar a configuração."))?;
    gravar_atomico(pasta_dados, ARQUIVO_VIGIA, &json)?;
    Ok(config)
}

/// Por que o servidor não vai ser reiniciado (ou que vai).
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum Reinicio {
    /// Reinicia depois de `ESPERA_REINICIO_S`.
    Agora,
    /// "Reiniciar sozinho" está desligado.
    Desligado,
    /// Já reiniciou o máximo de vezes na última hora.
    Limite(u8),
}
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
    /// O processo morreu sozinho; `reinicio` diz se o painel vai tentar de novo.
    Travou(Reinicio),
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
            Self::Travou(_) => "O servidor travou",
            Self::Voltou => "O servidor voltou",
            Self::ReinicioFalhou => "Não foi possível reiniciar",
            Self::BackupFalhou => "O backup falhou",
            Self::DiscoQuaseCheio { .. } => "Disco quase cheio",
        }
    }

    pub fn texto(&self) -> String {
        match self {
            Self::Travou(Reinicio::Agora) => {
                format!("Reiniciando em {ESPERA_REINICIO_S} segundos.")
            }
            Self::Travou(Reinicio::Desligado) => {
                "Ficou desligado: o reinício automático está desligado.".into()
            }
            Self::Travou(Reinicio::Limite(maximo)) => format!(
                "Já reiniciou {maximo} {} na última hora. Ficou desligado; confira o console \
                 antes de ligar de novo.",
                if *maximo == 1 { "vez" } else { "vezes" }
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
    pub fn ao_mudar(&mut self, estado: Estado, agora: u64, config: ConfigVigia) -> Vec<Acao> {
        match estado {
            Estado::Travou => {
                let reinicio = if !config.reiniciar {
                    Reinicio::Desligado
                } else if self.contador.na_ultima_hora(agora) >= usize::from(config.maximo_por_hora)
                {
                    Reinicio::Limite(config.maximo_por_hora)
                } else {
                    Reinicio::Agora
                };
                let reiniciar = reinicio == Reinicio::Agora;
                self.reiniciando = reiniciar;
                let aviso = Acao::Notificar(Notificacao::Travou(reinicio));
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
    const P: ConfigVigia = ConfigVigia {
        reiniciar: true,
        maximo_por_hora: 3,
    };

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
        for i in 0..u64::from(P.maximo_por_hora) {
            let acoes = v.ao_mudar(Travou, i * 60, P);
            assert_eq!(
                acoes,
                vec![
                    Acao::Notificar(Notificacao::Travou(Reinicio::Agora)),
                    Acao::Reiniciar
                ]
            );
            assert!(v.ainda_reiniciar(Travou));
            v.ao_mudar(Iniciando, i * 60 + 10, P);
        }
        assert_eq!(
            v.ao_mudar(Travou, 300, P),
            vec![Acao::Notificar(Notificacao::Travou(Reinicio::Limite(3)))]
        );
        assert!(!v.ainda_reiniciar(Travou));
        assert_eq!(
            v.reinicios_na_ultima_hora(300),
            usize::from(P.maximo_por_hora)
        );
        // Passada a hora, volta a reiniciar.
        assert!(
            v.ao_mudar(Travou, UMA_HORA_S + 200, P)
                .contains(&Acao::Reiniciar)
        );
    }

    #[test]
    fn reinicio_desligado_so_avisa() {
        let mut v = Vigia::default();
        let desligado = ConfigVigia {
            reiniciar: false,
            ..P
        };
        assert_eq!(
            v.ao_mudar(Travou, 0, desligado),
            vec![Acao::Notificar(Notificacao::Travou(Reinicio::Desligado))]
        );
        assert!(!v.ainda_reiniciar(Travou));
        assert_eq!(v.reinicios_na_ultima_hora(0), 0);
    }

    #[test]
    fn limite_vem_da_configuracao() {
        let um = ConfigVigia {
            maximo_por_hora: 1,
            ..P
        };
        let mut v = Vigia::default();
        assert!(v.ao_mudar(Travou, 0, um).contains(&Acao::Reiniciar));
        v.ao_mudar(Iniciando, 10, um);
        assert_eq!(
            v.ao_mudar(Travou, 20, um),
            vec![Acao::Notificar(Notificacao::Travou(Reinicio::Limite(1)))]
        );
        assert!(
            Notificacao::Travou(Reinicio::Limite(1))
                .texto()
                .contains("1 vez ")
        );
        // Subir o limite vale no próximo travamento.
        assert!(v.ao_mudar(Travou, 30, P).contains(&Acao::Reiniciar));
    }

    #[test]
    fn validacao_da_faixa_de_tentativas() {
        for maximo in [TENTATIVAS_MINIMO, 3, TENTATIVAS_MAXIMO] {
            let config = ConfigVigia {
                maximo_por_hora: maximo,
                ..P
            };
            assert_eq!(validar(config), Ok(config));
        }
        for maximo in [0, TENTATIVAS_MAXIMO + 1, u8::MAX] {
            let erro = validar(ConfigVigia {
                maximo_por_hora: maximo,
                ..P
            })
            .unwrap_err();
            assert!(erro.contains("de 1 a 10"), "{erro}");
        }
    }

    fn pasta(nome: &str) -> std::path::PathBuf {
        let pasta =
            std::env::temp_dir().join(format!("painel-vigia-{nome}-{}", std::process::id()));
        let _ = fs::remove_dir_all(&pasta);
        fs::create_dir_all(&pasta).unwrap();
        pasta
    }

    #[test]
    fn grava_e_le_a_configuracao() {
        let pasta = pasta("grava");
        assert_eq!(ler(&pasta), ConfigVigia::default());
        let nova = ConfigVigia {
            reiniciar: false,
            maximo_por_hora: 5,
        };
        assert_eq!(gravar(&pasta, nova), Ok(nova));
        assert_eq!(ler(&pasta), nova);
        assert!(
            gravar(
                &pasta,
                ConfigVigia {
                    maximo_por_hora: 0,
                    ..nova
                }
            )
            .is_err()
        );
        assert_eq!(ler(&pasta), nova, "gravou valor inválido");
        let _ = fs::remove_dir_all(&pasta);
    }

    #[test]
    fn seguranca_arquivo_corrompido_ou_estranho_vale_o_padrao() {
        let pasta = pasta("estranho");
        let arquivo = pasta.join(ARQUIVO_VIGIA);
        for conteudo in [
            "{",
            "null",
            "{\"reiniciar\":true,\"maximoPorHora\":0}",
            "{\"reiniciar\":true,\"maximoPorHora\":300}",
            "{\"reiniciar\":\"sim\",\"maximoPorHora\":3}",
            "{\"reiniciar\":true,\"maximoPorHora\":3,\"comando\":\"stop\"}",
        ] {
            fs::write(&arquivo, conteudo).unwrap();
            assert_eq!(ler(&pasta), ConfigVigia::default(), "{conteudo}");
        }
        fs::write(&arquivo, " ".repeat(70 * 1024)).unwrap();
        assert_eq!(ler(&pasta), ConfigVigia::default());
        fs::remove_file(&arquivo).unwrap();
        fs::create_dir(&arquivo).unwrap();
        assert_eq!(ler(&pasta), ConfigVigia::default());
        let _ = fs::remove_dir_all(&pasta);
    }

    #[test]
    fn avisa_que_voltou_so_depois_de_reinicio_automatico() {
        let mut v = Vigia::default();
        assert!(v.ao_mudar(Online, 0, P).is_empty());
        v.ao_mudar(Travou, 10, P);
        assert!(v.ainda_reiniciar(Travou));
        assert!(v.ao_mudar(Iniciando, 20, P).is_empty());
        assert_eq!(
            v.ao_mudar(Online, 30, P),
            vec![Acao::Notificar(Notificacao::Voltou)]
        );
        assert!(v.ao_mudar(Online, 40, P).is_empty());
    }

    #[test]
    fn parar_de_proposito_nao_gera_aviso() {
        let mut v = Vigia::default();
        for estado in [Iniciando, Online, Parando, Desligado] {
            assert!(v.ao_mudar(estado, 0, P).is_empty(), "{estado:?}");
        }
    }

    #[test]
    fn nao_reinicia_se_alguem_mexeu_durante_a_espera() {
        let mut v = Vigia::default();
        v.ao_mudar(Travou, 0, P);
        // A pessoa ligou na mão antes dos 10 s.
        assert!(!v.ainda_reiniciar(Iniciando));
        assert!(v.ao_mudar(Online, 20, P).is_empty());

        let mut v = Vigia::default();
        v.ao_mudar(Travou, 0, P);
        v.ao_mudar(Desligado, 5, P);
        assert!(!v.ainda_reiniciar(Travou));
    }

    #[test]
    fn reinicio_que_falha_avisa_e_nao_espera_o_voltou() {
        let mut v = Vigia::default();
        v.ao_mudar(Travou, 0, P);
        assert!(v.ainda_reiniciar(Travou));
        assert_eq!(v.reinicio_falhou(), Notificacao::ReinicioFalhou);
        assert!(v.ao_mudar(Online, 30, P).is_empty());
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
            Notificacao::Travou(Reinicio::Agora),
            Notificacao::Travou(Reinicio::Limite(3)),
            Notificacao::Travou(Reinicio::Desligado),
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
            Notificacao::Travou(Reinicio::Agora)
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
