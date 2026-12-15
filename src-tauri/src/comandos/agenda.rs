//! Agendador: uma thread confere as tarefas a cada 10 s e roda as que chegaram na hora, mesmo
//! com a janela escondida na bandeja. As regras (próxima execução, avisos, pular) ficam em
//! `servidor::agenda`; aqui só o Tauri e o envio ao servidor.
//!
//! Comandos: `listar_tarefas` (V), `salvar_tarefa` (A), `apagar_tarefa` (A) e
//! `execucoes_agenda` (V). Salvar e apagar são A porque uma tarefa pode ser um comando livre
//! ou um reinício.

use std::collections::HashMap;
use std::path::{Path, PathBuf};
use std::sync::{Arc, Mutex, MutexGuard};
use std::time::Duration;

use chrono::{Local, NaiveDateTime};
use serde::Serialize;
use tauri::{AppHandle, Manager, State};

use crate::comandos::backups::{self as cmd_backups, BackupManual};
use crate::comandos::console::{ESPERA_RESPOSTA, enviar_com};
use crate::comandos::historico::registrar;
use crate::comandos::servidor::{iniciar_e_registrar, mundo_e_porta};
use crate::seguranca::nivel::{self, Nivel};
use crate::servidor::agenda::{
    self, Agenda, Andamento, Execucao, Passo, ResultadoExecucao, Tarefa, TipoTarefa,
};
use crate::servidor::comando::{self, Comando};
use crate::servidor::historico::{self, Resultado};
use crate::servidor::pastas::Pastas;
use crate::servidor::processo::{ESPERA_PARAR, Estado, Gerenciador, ja_rodando};
use crate::servidor::validacao::TextoLivre;

/// De quanto em quanto tempo o agendador confere as tarefas.
pub const INTERVALO: Duration = Duration::from_secs(10);
/// Comentário dos backups feitos pelo agendador.
const COMENTARIO_BACKUP: &str = "agendado";

#[derive(Default)]
struct Interno {
    agenda: Agenda,
    andamento: HashMap<u32, Andamento>,
}

/// Tarefas e o andamento de cada uma, compartilhados entre a thread e os comandos.
pub struct Agendador {
    dados: Option<PathBuf>,
    interno: Mutex<Interno>,
}

/// Tarefa com a próxima execução, para a tela.
#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct TarefaNaTela {
    #[serde(flatten)]
    pub tarefa: Tarefa,
    /// Horário local `AAAA-MM-DDTHH:MM`, ou nada se estiver pausada.
    pub proxima: Option<String>,
}

fn agora() -> NaiveDateTime {
    Local::now().naive_local()
}

impl Agendador {
    /// Lê as tarefas de `painel/agenda.json`. Arquivo corrompido deixa a agenda vazia e
    /// travada para gravação, para nunca apagar as tarefas por cima.
    pub fn novo(dados: Option<PathBuf>) -> (Self, Option<String>) {
        let lido = dados.as_deref().map_or(Ok(Agenda::default()), agenda::ler);
        let (agenda, erro, dados) = match lido {
            Ok(agenda) => (agenda, None, dados),
            Err(erro) => (Agenda::default(), Some(erro), None),
        };
        let momento = agora();
        let andamento = agenda
            .tarefas
            .iter()
            .map(|t| (t.id, Andamento::novo(t, momento)))
            .collect();
        let agendador = Self {
            dados,
            interno: Mutex::new(Interno { agenda, andamento }),
        };
        (agendador, erro)
    }

    fn travar(&self) -> MutexGuard<'_, Interno> {
        self.interno.lock().unwrap_or_else(|e| e.into_inner())
    }

    fn pasta(&self) -> Result<&Path, String> {
        self.dados.as_deref().ok_or_else(|| {
            String::from("Não foi possível ler os agendamentos; o painel não vai gravar por cima.")
        })
    }

    pub fn listar(&self) -> Vec<TarefaNaTela> {
        let interno = self.travar();
        interno
            .agenda
            .tarefas
            .iter()
            .map(|t| TarefaNaTela {
                tarefa: t.clone(),
                proxima: t
                    .ativa
                    .then(|| interno.andamento.get(&t.id).and_then(|a| a.proxima))
                    .flatten()
                    .map(agenda::formatar),
            })
            .collect()
    }

    /// Valida, grava e recomeça a contagem da tarefa.
    pub fn salvar(&self, tarefa: &Tarefa, momento: NaiveDateTime) -> Result<TarefaNaTela, String> {
        let pasta = self.pasta()?;
        let valida = agenda::validar(tarefa)?;
        let mut interno = self.travar();
        let mut nova_agenda = interno.agenda.clone();
        let salva = agenda::salvar_na(&mut nova_agenda, valida)?;
        agenda::gravar(pasta, &nova_agenda)?;
        interno.agenda = nova_agenda;
        let andamento = Andamento::novo(&salva, momento);
        interno.andamento.insert(salva.id, andamento);
        Ok(TarefaNaTela {
            proxima: salva
                .ativa
                .then_some(andamento.proxima)
                .flatten()
                .map(agenda::formatar),
            tarefa: salva,
        })
    }

    pub fn apagar(&self, id: u32) -> Result<Tarefa, String> {
        let pasta = self.pasta()?;
        let mut interno = self.travar();
        let mut nova_agenda = interno.agenda.clone();
        let posicao = nova_agenda
            .tarefas
            .iter()
            .position(|t| t.id == id)
            .ok_or_else(|| String::from("Essa tarefa não existe mais."))?;
        let apagada = nova_agenda.tarefas.remove(posicao);
        agenda::gravar(pasta, &nova_agenda)?;
        interno.agenda = nova_agenda;
        interno.andamento.remove(&id);
        Ok(apagada)
    }

    /// O que fazer agora: avisos e tarefas que chegaram na hora (essas já ganham a próxima).
    pub fn passos(&self, momento: NaiveDateTime) -> Vec<(Tarefa, Passo)> {
        let mut interno = self.travar();
        let Interno { agenda, andamento } = &mut *interno;
        let mut passos = Vec::new();
        for tarefa in &agenda.tarefas {
            let estado = andamento
                .entry(tarefa.id)
                .or_insert_with(|| Andamento::novo(tarefa, momento));
            let passo = estado.passo(tarefa, momento);
            if passo == Passo::Rodar {
                estado.depois_de_rodar(tarefa, momento);
            }
            if passo != Passo::Esperar {
                passos.push((tarefa.clone(), passo));
            }
        }
        passos
    }

    pub fn execucoes(&self, limite: usize) -> Vec<Execucao> {
        self.dados
            .as_deref()
            .map(|p| agenda::ler_execucoes(p, limite))
            .unwrap_or_default()
    }
}

/// Como o agendador fala com o servidor. Separado para os testes não precisarem do Tauri.
pub trait Servidor {
    fn ligado(&self) -> bool;
    fn enviar(&self, comando: &Comando) -> Result<String, String>;
    fn reiniciar(&self) -> Result<(), String>;
    fn backup(&self) -> Result<(), String>;
}

fn aviso(servidor: &dyn Servidor, tarefa: &Tarefa, minutos: i64) {
    if !servidor.ligado() {
        return;
    }
    if let Ok(texto) = TextoLivre::novo(&agenda::texto_aviso(tarefa, minutos), 200)
        && let Ok(say) = comando::say(&texto)
    {
        let _ = servidor.enviar(&say);
    }
}

/// Roda uma tarefa e devolve o resultado para o histórico de execuções.
pub fn executar(servidor: &dyn Servidor, tarefa: &Tarefa) -> (ResultadoExecucao, String) {
    let ligado = servidor.ligado();
    let jogadores = (ligado && tarefa.pular_com_jogadores)
        .then(|| {
            Comando::livre("list")
                .and_then(|c| servidor.enviar(&c))
                .ok()
                .and_then(|r| agenda::jogadores_da_resposta(&r))
        })
        .flatten();
    if let Some(motivo) = agenda::motivo_para_pular(tarefa, ligado, jogadores) {
        return (ResultadoExecucao::Pulada, motivo.to_string());
    }
    let resultado = match &tarefa.tipo {
        TipoTarefa::Reiniciar => servidor.reiniciar().map(|()| "servidor reiniciado"),
        TipoTarefa::Backup => servidor.backup().map(|()| "backup iniciado"),
        TipoTarefa::Mensagem { texto } => TextoLivre::novo(texto, agenda::MAXIMO_MENSAGEM)
            .and_then(|t| comando::say(&t))
            .and_then(|c| servidor.enviar(&c))
            .map(|_| "mensagem enviada"),
        TipoTarefa::Comando { comando } => Comando::livre(comando)
            .and_then(|c| servidor.enviar(&c))
            .map(|_| "comando enviado"),
    };
    match resultado {
        Ok(detalhe) => (ResultadoExecucao::Concluida, detalhe.to_string()),
        Err(erro) => (ResultadoExecucao::Erro, erro),
    }
}

/// O servidor de verdade: processo do painel ou RCON, como o console.
struct ServidorDoApp {
    app: AppHandle,
}

impl ServidorDoApp {
    fn gerenciador(&self) -> Arc<Gerenciador> {
        Arc::clone(&self.app.state::<Arc<Gerenciador>>())
    }

    fn pasta(&self) -> Option<PathBuf> {
        cmd_backups::base(&self.app).ok()
    }
}

impl Servidor for ServidorDoApp {
    fn ligado(&self) -> bool {
        let gerenciador = self.gerenciador();
        if gerenciador.tem_processo() {
            return gerenciador.estado() == Estado::Online;
        }
        self.pasta().is_some_and(|pasta| {
            let (mundo, porta) = mundo_e_porta(&pasta);
            ja_rodando(&pasta, &mundo, porta)
        })
    }

    fn enviar(&self, comando: &Comando) -> Result<String, String> {
        enviar_com(
            &self.gerenciador(),
            comando,
            self.pasta().as_deref(),
            ESPERA_RESPOSTA,
        )
    }

    fn reiniciar(&self) -> Result<(), String> {
        let gerenciador = self.gerenciador();
        if !gerenciador.tem_processo() {
            return Err("o servidor não foi iniciado pelo painel".into());
        }
        if !gerenciador.parar(ESPERA_PARAR)? {
            return Err("o servidor não parou em 60 s".into());
        }
        iniciar_e_registrar(&self.app)
    }

    fn backup(&self) -> Result<(), String> {
        let andamento = Arc::clone(&self.app.state::<Arc<BackupManual>>());
        let pasta = self.pasta();
        cmd_backups::iniciar(
            &andamento,
            &self.gerenciador(),
            pasta.as_deref(),
            COMENTARIO_BACKUP,
        )
        .map(|_| ())
    }
}

fn nivel_da_tarefa(tarefa: &Tarefa) -> Nivel {
    match tarefa.tipo {
        TipoTarefa::Reiniciar | TipoTarefa::Comando { .. } => Nivel::A,
        TipoTarefa::Backup | TipoTarefa::Mensagem { .. } => Nivel::O,
    }
}

/// Um ciclo: avisa, roda e registra. Separado da thread para ser testado.
pub fn ciclo(
    agendador: &Agendador,
    servidor: &dyn Servidor,
    momento: NaiveDateTime,
) -> Vec<Execucao> {
    let mut feitas = Vec::new();
    for (tarefa, passo) in agendador.passos(momento) {
        match passo {
            Passo::Avisar(minutos) => aviso(servidor, &tarefa, minutos),
            Passo::Rodar => {
                let (resultado, detalhe) = executar(servidor, &tarefa);
                let execucao = Execucao {
                    quando: agenda::formatar(momento),
                    tarefa: tarefa.id,
                    nome: tarefa.nome.clone(),
                    resultado,
                    detalhe,
                };
                if let Some(pasta) = agendador.dados.as_deref() {
                    let _ = agenda::registrar_execucao(pasta, &execucao);
                }
                let no_historico = if resultado == ResultadoExecucao::Erro {
                    Resultado::Erro
                } else {
                    Resultado::Sucesso
                };
                historico::registrar(
                    "tarefa_agendada",
                    nivel_da_tarefa(&tarefa),
                    no_historico,
                    &format!("{} · {}", tarefa.nome, execucao.detalhe),
                );
                feitas.push(execucao);
            }
            Passo::Esperar => {}
        }
    }
    feitas
}

/// Cria o agendador (no `setup`) e inicia a thread.
pub fn iniciar(app: &AppHandle) -> Arc<Agendador> {
    let dados = app.try_state::<Pastas>().map(|p| p.dados());
    let (agendador, erro) = Agendador::novo(dados);
    if let Some(erro) = erro {
        historico::registrar("tarefa_agendada", Nivel::A, Resultado::Erro, &erro);
    }
    let agendador = Arc::new(agendador);
    let na_thread = Arc::clone(&agendador);
    let servidor = ServidorDoApp { app: app.clone() };
    std::thread::spawn(move || {
        loop {
            std::thread::sleep(INTERVALO);
            ciclo(&na_thread, &servidor, agora());
        }
    });
    agendador
}

/// Tarefas salvas, com a próxima execução.
#[tauri::command]
pub fn listar_tarefas(agendador: State<'_, Arc<Agendador>>) -> Result<Vec<TarefaNaTela>, String> {
    nivel::exigir("listar_tarefas")?;
    Ok(agendador.listar())
}

/// Cria (id 0) ou altera uma tarefa. Também é o "pausar": `ativa: false`.
#[tauri::command]
pub fn salvar_tarefa(
    agendador: State<'_, Arc<Agendador>>,
    tarefa: Tarefa,
) -> Result<TarefaNaTela, String> {
    nivel::exigir("salvar_tarefa")?;
    let resultado = agendador.salvar(&tarefa, agora());
    let detalhe = resultado
        .as_ref()
        .map(|t| t.tarefa.nome.clone())
        .unwrap_or_default();
    registrar("salvar_tarefa", &resultado, &detalhe);
    resultado
}

#[tauri::command]
pub fn apagar_tarefa(agendador: State<'_, Arc<Agendador>>, id: u32) -> Result<(), String> {
    nivel::exigir("apagar_tarefa")?;
    let resultado = agendador.apagar(id);
    let detalhe = resultado
        .as_ref()
        .map(|t| t.nome.clone())
        .unwrap_or_default();
    let resultado = resultado.map(|_| ());
    registrar("apagar_tarefa", &resultado, &detalhe);
    resultado
}

/// Últimas execuções (de 1 a 500), da mais nova para a mais antiga.
#[tauri::command]
pub fn execucoes_agenda(
    agendador: State<'_, Arc<Agendador>>,
    limite: u32,
) -> Result<Vec<Execucao>, String> {
    nivel::exigir("execucoes_agenda")?;
    let limite = usize::try_from(limite.clamp(1, agenda::MAXIMO_EXECUCOES as u32)).unwrap_or(1);
    Ok(agendador.execucoes(limite))
}

#[cfg(test)]
mod testes {
    use super::*;
    use crate::servidor::agenda::Dias;
    use chrono::NaiveDate;
    use std::cell::RefCell;
    use std::fs;

    fn em(h: u32, min: u32) -> NaiveDateTime {
        NaiveDate::from_ymd_opt(2026, 12, 14)
            .unwrap()
            .and_hms_opt(h, min, 0)
            .unwrap()
    }

    fn pasta(nome: &str) -> PathBuf {
        let pasta =
            std::env::temp_dir().join(format!("painel-cmd-agenda-{nome}-{}", std::process::id()));
        let _ = fs::remove_dir_all(&pasta);
        fs::create_dir_all(&pasta).unwrap();
        pasta
    }

    fn tarefa(tipo: TipoTarefa) -> Tarefa {
        Tarefa {
            id: 0,
            nome: "Teste".into(),
            tipo,
            hora: 6,
            minuto: 0,
            dias: Dias::Todos,
            avisar: true,
            pular_com_jogadores: false,
            ativa: true,
        }
    }

    #[derive(Default)]
    struct Falso {
        desligado: bool,
        jogadores: u32,
        enviados: RefCell<Vec<String>>,
        reinicios: RefCell<u32>,
        backups: RefCell<u32>,
    }

    impl Servidor for Falso {
        fn ligado(&self) -> bool {
            !self.desligado
        }
        fn enviar(&self, comando: &Comando) -> Result<String, String> {
            self.enviados
                .borrow_mut()
                .push(comando.as_str().to_string());
            Ok(format!(
                "There are {} of a max of 20 players online: ",
                self.jogadores
            ))
        }
        fn reiniciar(&self) -> Result<(), String> {
            *self.reinicios.borrow_mut() += 1;
            Ok(())
        }
        fn backup(&self) -> Result<(), String> {
            *self.backups.borrow_mut() += 1;
            Err("o Textile recusou".into())
        }
    }

    #[test]
    fn salva_lista_e_apaga() {
        let dados = pasta("salva");
        let (agendador, erro) = Agendador::novo(Some(dados.clone()));
        assert!(erro.is_none());
        let salva = agendador
            .salvar(&tarefa(TipoTarefa::Reiniciar), em(5, 0))
            .unwrap();
        assert_eq!(salva.tarefa.id, 1);
        assert_eq!(salva.proxima.as_deref(), Some("2026-12-14T06:00"));
        let pausada = agendador
            .salvar(
                &Tarefa {
                    ativa: false,
                    ..salva.tarefa.clone()
                },
                em(5, 0),
            )
            .unwrap();
        assert_eq!(pausada.proxima, None);
        assert_eq!(agendador.listar().len(), 1);
        // Volta igual depois de reabrir o painel.
        let (reaberto, _) = Agendador::novo(Some(dados.clone()));
        assert_eq!(reaberto.listar()[0].tarefa, pausada.tarefa);
        agendador.apagar(1).unwrap();
        assert!(agendador.apagar(1).is_err());
        assert!(agendador.listar().is_empty());
        fs::remove_dir_all(dados).unwrap();
    }

    #[test]
    fn arquivo_corrompido_nunca_e_sobrescrito() {
        let dados = pasta("corrompido");
        fs::write(dados.join(agenda::ARQUIVO_TAREFAS), "{").unwrap();
        let (agendador, erro) = Agendador::novo(Some(dados.clone()));
        assert!(erro.is_some());
        assert!(
            agendador
                .salvar(&tarefa(TipoTarefa::Backup), em(5, 0))
                .is_err()
        );
        assert_eq!(
            fs::read_to_string(dados.join(agenda::ARQUIVO_TAREFAS)).unwrap(),
            "{"
        );
        fs::remove_dir_all(dados).unwrap();
    }

    #[test]
    fn seguranca_salvar_valida_no_backend() {
        let dados = pasta("valida");
        let (agendador, _) = Agendador::novo(Some(dados.clone()));
        let comando = tarefa(TipoTarefa::Comando {
            comando: "say oi\nop Intruso".into(),
        });
        assert!(agendador.salvar(&comando, em(5, 0)).is_err());
        let mensagem = tarefa(TipoTarefa::Mensagem {
            texto: "oi\u{0007}".into(),
        });
        assert!(agendador.salvar(&mensagem, em(5, 0)).is_err());
        assert!(!dados.join(agenda::ARQUIVO_TAREFAS).exists());
        fs::remove_dir_all(dados).unwrap();
    }

    #[test]
    fn ciclo_avisa_roda_e_registra() {
        let dados = pasta("ciclo");
        let (agendador, _) = Agendador::novo(Some(dados.clone()));
        agendador
            .salvar(&tarefa(TipoTarefa::Reiniciar), em(5, 50))
            .unwrap();
        let servidor = Falso::default();
        assert!(ciclo(&agendador, &servidor, em(5, 55)).is_empty());
        assert!(ciclo(&agendador, &servidor, em(5, 59)).is_empty());
        let feitas = ciclo(&agendador, &servidor, em(6, 0));
        assert_eq!(feitas.len(), 1);
        assert_eq!(feitas[0].resultado, ResultadoExecucao::Concluida);
        assert_eq!(*servidor.reinicios.borrow(), 1);
        assert_eq!(
            *servidor.enviados.borrow(),
            [
                "say O servidor reinicia em 5 minutos.",
                "say O servidor reinicia em 1 minuto."
            ]
        );
        // Não roda de novo no ciclo seguinte.
        assert!(ciclo(&agendador, &servidor, em(6, 0)).is_empty());
        assert_eq!(agendador.execucoes(10), feitas);
        fs::remove_dir_all(dados).unwrap();
    }

    #[test]
    fn executa_cada_tipo() {
        let servidor = Falso::default();
        let msg = tarefa(TipoTarefa::Mensagem {
            texto: "Raid em 30 min!".into(),
        });
        assert_eq!(executar(&servidor, &msg).0, ResultadoExecucao::Concluida);
        let cmd = tarefa(TipoTarefa::Comando {
            comando: "chunky start".into(),
        });
        assert_eq!(executar(&servidor, &cmd).0, ResultadoExecucao::Concluida);
        assert_eq!(
            *servidor.enviados.borrow(),
            ["say Raid em 30 min!", "chunky start"]
        );
        let (resultado, detalhe) = executar(&servidor, &tarefa(TipoTarefa::Backup));
        assert_eq!(resultado, ResultadoExecucao::Erro);
        assert_eq!(detalhe, "o Textile recusou");
    }

    #[test]
    fn pula_desligado_ou_com_jogadores() {
        let desligado = Falso {
            desligado: true,
            ..Falso::default()
        };
        assert_eq!(
            executar(&desligado, &tarefa(TipoTarefa::Reiniciar)),
            (ResultadoExecucao::Pulada, "servidor desligado".into())
        );
        assert_eq!(*desligado.reinicios.borrow(), 0);
        let com_gente = Falso {
            jogadores: 2,
            ..Falso::default()
        };
        let pular = Tarefa {
            pular_com_jogadores: true,
            ..tarefa(TipoTarefa::Reiniciar)
        };
        assert_eq!(
            executar(&com_gente, &pular),
            (ResultadoExecucao::Pulada, "jogadores online".into())
        );
        assert_eq!(*com_gente.enviados.borrow(), ["list"]);
        assert_eq!(
            executar(&Falso::default(), &pular).0,
            ResultadoExecucao::Concluida
        );
    }

    #[test]
    fn tarefa_salva_com_comando_malicioso_no_arquivo_nao_roda() {
        // Mesmo que alguém edite o agenda.json à mão, a leitura valida de novo.
        let dados = pasta("arquivo-mau");
        let json = serde_json::json!({"tarefas": [
            {"id": 1, "nome": "Mau", "tipo": "comando", "comando": "op Intruso\nstop",
             "hora": 6, "minuto": 0, "dias": {"modo": "todos"}, "avisar": false,
             "pularComJogadores": false, "ativa": true}
        ]});
        fs::write(dados.join(agenda::ARQUIVO_TAREFAS), json.to_string()).unwrap();
        let (agendador, _) = Agendador::novo(Some(dados.clone()));
        assert!(agendador.listar().is_empty());
        fs::remove_dir_all(dados).unwrap();
    }

    #[test]
    fn nivel_de_cada_tipo() {
        assert_eq!(nivel_da_tarefa(&tarefa(TipoTarefa::Reiniciar)), Nivel::A);
        assert_eq!(
            nivel_da_tarefa(&tarefa(TipoTarefa::Comando {
                comando: "list".into()
            })),
            Nivel::A
        );
        assert_eq!(nivel_da_tarefa(&tarefa(TipoTarefa::Backup)), Nivel::O);
    }

    #[test]
    fn tarefa_na_tela_serializa_plana() {
        let json = serde_json::to_value(TarefaNaTela {
            tarefa: Tarefa {
                id: 3,
                ..tarefa(TipoTarefa::Backup)
            },
            proxima: Some("2026-12-14T06:00".into()),
        })
        .unwrap();
        assert_eq!(json["id"], 3);
        assert_eq!(json["tipo"], "backup");
        assert_eq!(json["proxima"], "2026-12-14T06:00");
        assert_eq!(json["pularComJogadores"], false);
    }
}
