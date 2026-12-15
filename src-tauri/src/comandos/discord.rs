//! Webhook do Discord: a URL fica no Gerenciador de Credenciais do Windows (crate `keyring`),
//! nunca em arquivo; os avisos vão por uma fila com limite por minuto, numa thread.
//!
//! Comandos: `status_discord` (V, nunca devolve a URL), `definir_webhook_discord` (A),
//! `salvar_avisos_discord` (A) e `testar_discord` (O).

use std::path::PathBuf;
use std::sync::mpsc::{self, Receiver, RecvTimeoutError, Sender};
use std::sync::{Arc, Mutex, MutexGuard};
use std::time::{Duration, Instant};

use serde::Serialize;
use tauri::{AppHandle, Manager, State};

use crate::comandos::historico::registrar;
use crate::seguranca::nivel;
use crate::servidor::discord::{
    self, Aviso, Avisos, Fila, UrlWebhook, aviso_do_estado, corpo, erro_http, validar_url,
};
use crate::servidor::pastas::Pastas;
use crate::servidor::processo::Estado;

const SERVICO: &str = "br.dev.cobbleverse.painel";
const CONTA: &str = "webhook-discord";
const TEMPO_LIMITE: Duration = Duration::from_secs(10);

/// Onde a URL fica guardada. O de verdade é o Gerenciador de Credenciais; os testes usam um
/// em memória.
pub trait Cofre: Send + Sync {
    fn ler(&self) -> Result<Option<String>, String>;
    fn gravar(&self, url: &str) -> Result<(), String>;
    fn apagar(&self) -> Result<(), String>;
}

/// Gerenciador de Credenciais do Windows (Keychain no macOS). Os erros nunca citam a URL.
pub struct CofreDoSistema;

impl CofreDoSistema {
    fn entrada() -> Result<keyring::Entry, String> {
        keyring::Entry::new(SERVICO, CONTA)
            .map_err(|_| String::from("Não foi possível abrir o Gerenciador de Credenciais."))
    }
}

impl Cofre for CofreDoSistema {
    fn ler(&self) -> Result<Option<String>, String> {
        match Self::entrada()?.get_password() {
            Ok(url) => Ok(Some(url)),
            Err(keyring::Error::NoEntry) => Ok(None),
            Err(_) => Err("Não foi possível ler o webhook no Gerenciador de Credenciais.".into()),
        }
    }

    fn gravar(&self, url: &str) -> Result<(), String> {
        Self::entrada()?
            .set_password(url)
            .map_err(|_| "Não foi possível guardar o webhook no Gerenciador de Credenciais.".into())
    }

    fn apagar(&self) -> Result<(), String> {
        match Self::entrada()?.delete_credential() {
            Ok(()) | Err(keyring::Error::NoEntry) => Ok(()),
            Err(_) => {
                Err("Não foi possível apagar o webhook do Gerenciador de Credenciais.".into())
            }
        }
    }
}

/// Como a mensagem sai. O de verdade é HTTPS; os testes usam um falso.
pub trait Envio: Send + Sync {
    fn enviar(&self, url: &UrlWebhook, corpo: &str) -> Result<(), String>;
}

/// POST com tempo limite de 10 s e sem seguir redirecionamentos, para os dados nunca irem a
/// outro endereço. Erros só com o status HTTP.
pub struct EnvioHttps;

impl Envio for EnvioHttps {
    fn enviar(&self, url: &UrlWebhook, corpo: &str) -> Result<(), String> {
        let agente: ureq::Agent = ureq::Agent::config_builder()
            .timeout_global(Some(TEMPO_LIMITE))
            .max_redirects(0)
            .http_status_as_error(false)
            .https_only(true)
            .build()
            .into();
        let resposta = agente
            .post(url.as_str())
            .content_type("application/json")
            .send(corpo.as_bytes())
            .map_err(|_| {
                String::from("Não foi possível falar com o Discord. Confira a internet.")
            })?;
        let status = resposta.status().as_u16();
        if (200..300).contains(&status) {
            Ok(())
        } else {
            Err(erro_http(status))
        }
    }
}

/// Situação para a tela: nunca inclui a URL.
#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct StatusDiscord {
    pub configurado: bool,
    pub avisos: Avisos,
}

struct Interno {
    avisos: Avisos,
    fila: Fila,
    ultimo_estado: Option<Estado>,
}

pub struct Discord {
    cofre: Box<dyn Cofre>,
    envio: Box<dyn Envio>,
    dados: Option<PathBuf>,
    interno: Mutex<Interno>,
    acordar: Mutex<Option<Sender<()>>>,
}

impl Discord {
    pub fn novo(cofre: Box<dyn Cofre>, envio: Box<dyn Envio>, dados: Option<PathBuf>) -> Self {
        let avisos = dados
            .as_deref()
            .map(discord::ler_avisos)
            .unwrap_or_default();
        Self {
            cofre,
            envio,
            dados,
            interno: Mutex::new(Interno {
                avisos,
                fila: Fila::default(),
                ultimo_estado: None,
            }),
            acordar: Mutex::new(None),
        }
    }

    fn travar(&self) -> MutexGuard<'_, Interno> {
        self.interno.lock().unwrap_or_else(|e| e.into_inner())
    }

    fn url(&self) -> Result<Option<UrlWebhook>, String> {
        // Uma URL estragada no cofre (editada à mão) não é usada.
        Ok(self.cofre.ler()?.and_then(|u| validar_url(&u).ok()))
    }

    pub fn status(&self) -> Result<StatusDiscord, String> {
        Ok(StatusDiscord {
            configurado: self.url()?.is_some(),
            avisos: self.travar().avisos,
        })
    }

    /// Valida e guarda a URL (ou apaga, com `None`).
    pub fn definir(&self, url: Option<&str>) -> Result<StatusDiscord, String> {
        match url.map(str::trim).filter(|u| !u.is_empty()) {
            Some(url) => {
                let valida = validar_url(url)?;
                self.cofre.gravar(valida.as_str())?;
            }
            None => self.cofre.apagar()?,
        }
        self.status()
    }

    pub fn salvar_avisos(&self, avisos: Avisos) -> Result<StatusDiscord, String> {
        let pasta = self
            .dados
            .as_deref()
            .ok_or_else(|| String::from("Não achei a pasta de dados do painel."))?;
        discord::gravar_avisos(pasta, &avisos)?;
        self.travar().avisos = avisos;
        self.status()
    }

    /// Envia a mensagem de teste agora, respeitando o limite por minuto.
    pub fn testar(&self, agora: Instant) -> Result<(), String> {
        let url = self
            .url()?
            .ok_or_else(|| String::from("Configure o webhook primeiro."))?;
        {
            let mut interno = self.travar();
            if !interno.fila.pode_enviar(agora) {
                return Err("Avisos demais neste minuto. Espere um pouco e teste de novo.".into());
            }
            interno.fila.contar(agora);
        }
        self.envio.enviar(&url, &corpo(Aviso::Teste.texto()))
    }

    /// Recebe cada mudança de estado do servidor e enfileira o aviso, se estiver ligado.
    pub fn ao_mudar_estado(&self, novo: Estado) {
        let mut interno = self.travar();
        let anterior = interno.ultimo_estado.replace(novo);
        let Some(aviso) = aviso_do_estado(anterior, novo) else {
            return;
        };
        if aviso.ligado_em(&interno.avisos) {
            interno.fila.empurrar(aviso.texto().to_string());
            drop(interno);
            if let Some(acordar) = self
                .acordar
                .lock()
                .unwrap_or_else(|e| e.into_inner())
                .as_ref()
            {
                let _ = acordar.send(());
            }
        }
    }

    /// Envia o que der da fila agora. Sem webhook configurado, a fila é descartada.
    pub fn esvaziar(&self, agora: Instant) -> usize {
        let Ok(Some(url)) = self.url() else {
            let mut interno = self.travar();
            while interno.fila.retirar(agora).is_some() {}
            return 0;
        };
        let mut enviados = 0;
        loop {
            let Some(texto) = self.travar().fila.retirar(agora) else {
                return enviados;
            };
            // Um erro (sem internet, webhook apagado) não trava a fila: o aviso é perdido.
            if self.envio.enviar(&url, &corpo(&texto)).is_ok() {
                enviados += 1;
            }
        }
    }
}

fn trabalhar(discord: &Discord, acordar: &Receiver<()>) {
    loop {
        match acordar.recv_timeout(Duration::from_secs(15)) {
            Ok(()) | Err(RecvTimeoutError::Timeout) => {
                discord.esvaziar(Instant::now());
            }
            Err(RecvTimeoutError::Disconnected) => return,
        }
    }
}

/// Cria (no `setup`) e inicia a thread de envio.
pub fn iniciar(app: &AppHandle) -> Arc<Discord> {
    let dados = app.try_state::<Pastas>().map(|p| p.dados());
    let discord = Arc::new(Discord::novo(
        Box::new(CofreDoSistema),
        Box::new(EnvioHttps),
        dados,
    ));
    let (enviar, receber) = mpsc::channel();
    *discord.acordar.lock().unwrap_or_else(|e| e.into_inner()) = Some(enviar);
    let na_thread = Arc::clone(&discord);
    std::thread::spawn(move || trabalhar(&na_thread, &receber));
    discord
}

/// Chamado pelo emissor de estado do servidor.
pub fn ao_mudar_estado(app: &AppHandle, estado: Estado) {
    if let Some(discord) = app.try_state::<Arc<Discord>>() {
        discord.ao_mudar_estado(estado);
    }
}

#[tauri::command]
pub fn status_discord(discord: State<'_, Arc<Discord>>) -> Result<StatusDiscord, String> {
    nivel::exigir("status_discord")?;
    discord.status()
}

/// Guarda a URL no Gerenciador de Credenciais (ou apaga, com `null` ou vazio).
#[tauri::command]
pub fn definir_webhook_discord(
    discord: State<'_, Arc<Discord>>,
    url: Option<String>,
) -> Result<StatusDiscord, String> {
    nivel::exigir("definir_webhook_discord")?;
    let resultado = discord.definir(url.as_deref());
    let detalhe = match &resultado {
        Ok(s) if s.configurado => "configurado",
        Ok(_) => "removido",
        Err(_) => "",
    };
    registrar("definir_webhook_discord", &resultado, detalhe);
    resultado
}

#[tauri::command]
pub fn salvar_avisos_discord(
    discord: State<'_, Arc<Discord>>,
    avisos: Avisos,
) -> Result<StatusDiscord, String> {
    nivel::exigir("salvar_avisos_discord")?;
    let resultado = discord.salvar_avisos(avisos);
    registrar("salvar_avisos_discord", &resultado, "");
    resultado
}

/// Manda a mensagem de teste e devolve o resultado.
#[tauri::command]
pub async fn testar_discord(discord: State<'_, Arc<Discord>>) -> Result<(), String> {
    nivel::exigir("testar_discord")?;
    let discord = Arc::clone(&discord);
    let resultado = tauri::async_runtime::spawn_blocking(move || discord.testar(Instant::now()))
        .await
        .unwrap_or_else(|_| Err("Não foi possível testar o webhook.".into()));
    registrar("testar_discord", &resultado, "");
    resultado
}

#[cfg(test)]
mod testes {
    use super::*;
    use std::fs;

    const FALSA: &str = "https://discord.com/api/webhooks/123456789012345678/TokenFalso_de-Teste";

    #[derive(Default)]
    struct CofreFalso(Mutex<Option<String>>);

    impl Cofre for Arc<CofreFalso> {
        fn ler(&self) -> Result<Option<String>, String> {
            Ok(self.0.lock().unwrap().clone())
        }
        fn gravar(&self, url: &str) -> Result<(), String> {
            *self.0.lock().unwrap() = Some(url.into());
            Ok(())
        }
        fn apagar(&self) -> Result<(), String> {
            *self.0.lock().unwrap() = None;
            Ok(())
        }
    }

    #[derive(Default)]
    struct EnvioFalso {
        enviados: Mutex<Vec<(String, String)>>,
        falhar: bool,
    }

    impl Envio for Arc<EnvioFalso> {
        fn enviar(&self, url: &UrlWebhook, corpo: &str) -> Result<(), String> {
            self.enviados
                .lock()
                .unwrap()
                .push((url.as_str().into(), corpo.into()));
            if self.falhar {
                Err(erro_http(404))
            } else {
                Ok(())
            }
        }
    }

    fn montar(dados: Option<PathBuf>) -> (Discord, Arc<CofreFalso>, Arc<EnvioFalso>) {
        let cofre = Arc::new(CofreFalso::default());
        let envio = Arc::new(EnvioFalso::default());
        let discord = Discord::novo(
            Box::new(Arc::clone(&cofre)),
            Box::new(Arc::clone(&envio)),
            dados,
        );
        (discord, cofre, envio)
    }

    fn pasta(nome: &str) -> PathBuf {
        let pasta =
            std::env::temp_dir().join(format!("painel-cmd-discord-{nome}-{}", std::process::id()));
        let _ = fs::remove_dir_all(&pasta);
        fs::create_dir_all(&pasta).unwrap();
        pasta
    }

    #[test]
    fn guarda_no_cofre_e_nunca_devolve_a_url() {
        let dados = pasta("cofre");
        let (discord, cofre, _) = montar(Some(dados.clone()));
        assert!(!discord.status().unwrap().configurado);
        let status = discord.definir(Some(FALSA)).unwrap();
        assert!(status.configurado);
        assert_eq!(cofre.0.lock().unwrap().as_deref(), Some(FALSA));
        let json = serde_json::to_string(&status).unwrap();
        assert!(
            !json.contains("TokenFalso") && !json.contains("http"),
            "{json}"
        );
        // Nada da URL em arquivo do painel.
        for entrada in fs::read_dir(&dados).unwrap().flatten() {
            let texto = fs::read_to_string(entrada.path()).unwrap_or_default();
            assert!(!texto.contains("TokenFalso"));
        }
        assert!(!discord.definir(None).unwrap().configurado);
        assert_eq!(*cofre.0.lock().unwrap(), None);
        discord.definir(Some(FALSA)).unwrap();
        assert!(!discord.definir(Some("  ")).unwrap().configurado);
        fs::remove_dir_all(dados).unwrap();
    }

    #[test]
    fn seguranca_url_de_outro_endereco_nao_e_guardada() {
        let (discord, cofre, _) = montar(None);
        for ruim in crate::servidor::maliciosas::maliciosas("urlsWebhook") {
            assert!(discord.definir(Some(&ruim)).is_err(), "aceitou {ruim:?}");
        }
        assert_eq!(*cofre.0.lock().unwrap(), None);
        // Uma URL estragada posta no cofre por fora não é usada.
        *cofre.0.lock().unwrap() = Some("https://evil.example/api/webhooks/1/x".into());
        assert!(!discord.status().unwrap().configurado);
        assert!(discord.testar(Instant::now()).is_err());
    }

    #[test]
    fn testar_envia_a_mensagem_e_respeita_o_limite() {
        let (discord, _, envio) = montar(None);
        assert!(discord.testar(Instant::now()).is_err());
        discord.definir(Some(FALSA)).unwrap();
        let agora = Instant::now();
        for _ in 0..discord::ENVIOS_POR_MINUTO {
            discord.testar(agora).unwrap();
        }
        assert!(discord.testar(agora).unwrap_err().contains("Espere"));
        let enviados = envio.enviados.lock().unwrap();
        assert_eq!(enviados.len(), discord::ENVIOS_POR_MINUTO);
        assert_eq!(enviados[0].0, FALSA);
        assert!(enviados[0].1.contains("Teste do Painel COBBLEVERSE"));
    }

    #[test]
    fn erro_do_discord_volta_sem_a_url() {
        let cofre = Arc::new(CofreFalso::default());
        let envio = Arc::new(EnvioFalso {
            falhar: true,
            ..EnvioFalso::default()
        });
        let discord = Discord::novo(Box::new(Arc::clone(&cofre)), Box::new(envio), None);
        discord.definir(Some(FALSA)).unwrap();
        let erro = discord.testar(Instant::now()).unwrap_err();
        assert!(
            !erro.contains("TokenFalso") && !erro.contains("discord.com"),
            "{erro}"
        );
    }

    #[test]
    fn avisos_de_estado_vao_pela_fila() {
        let dados = pasta("fila");
        let (discord, _, envio) = montar(Some(dados.clone()));
        discord.definir(Some(FALSA)).unwrap();
        discord
            .salvar_avisos(Avisos {
                ligou: true,
                desligou: false,
                travou: true,
            })
            .unwrap();
        for estado in [
            Estado::Iniciando,
            Estado::Online,
            Estado::Parando,
            Estado::Desligado,
            Estado::Iniciando,
            Estado::Travou,
        ] {
            discord.ao_mudar_estado(estado);
        }
        assert_eq!(discord.esvaziar(Instant::now()), 2);
        let textos: Vec<String> = envio
            .enviados
            .lock()
            .unwrap()
            .iter()
            .map(|(_, c)| c.clone())
            .collect();
        assert!(textos[0].contains("está online"));
        assert!(textos[1].contains("travou"));
        // Os avisos escolhidos sobrevivem a reabrir o painel.
        let (reaberto, _, _) = montar(Some(dados.clone()));
        assert!(!reaberto.status().unwrap().avisos.desligou);
        fs::remove_dir_all(dados).unwrap();
    }

    #[test]
    fn sem_webhook_a_fila_e_descartada() {
        let (discord, _, envio) = montar(None);
        discord.ao_mudar_estado(Estado::Online);
        assert_eq!(discord.esvaziar(Instant::now()), 0);
        discord.definir(Some(FALSA)).unwrap();
        assert_eq!(discord.esvaziar(Instant::now()), 0);
        assert!(envio.enviados.lock().unwrap().is_empty());
    }

    #[test]
    fn salvar_avisos_sem_pasta_e_erro() {
        let (discord, _, _) = montar(None);
        assert!(discord.salvar_avisos(Avisos::default()).is_err());
    }
}
