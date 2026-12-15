//! Ícone na bandeja do Windows, o X da janela e a saída do painel. As decisões ficam em
//! `servidor::bandeja`; aqui só o Tauri.
//!
//! Tudo é montado no Rust (`TrayIconBuilder`), então o front não ganha permissão nova em
//! `capabilities/`: ele só ouve os eventos `painel://…` e chama os dois comandos abaixo.

use std::sync::Arc;

use tauri::menu::{Menu, MenuEvent, MenuItem, PredefinedMenuItem};
use tauri::tray::{MouseButton, MouseButtonState, TrayIcon, TrayIconBuilder, TrayIconEvent};
use tauri::{AppHandle, Emitter, Manager, State, Window, WindowEvent, Wry};

use crate::comandos::historico::registrar;
use crate::comandos::servidor::iniciar_e_registrar;
use crate::seguranca::nivel;
use crate::servidor::bandeja::{
    self, AoFechar, DecisaoFechar, DecisaoSair, ItemServidor, Preferencias, decidir_ao_fechar,
    decidir_ao_sair,
};
use crate::servidor::pastas::Pastas;
use crate::servidor::processo::{ESPERA_PARAR, Estado, Gerenciador};

/// Janela principal (a de `tauri.conf.json`).
pub const JANELA: &str = "main";
/// Primeira vez no X: a tela pergunta se fica na bandeja ou sai.
pub const EVENTO_FECHAR: &str = "painel://fechar";
/// Sair com o servidor ligado: a tela pergunta se deve pará-lo.
pub const EVENTO_SAIR: &str = "painel://sair";
/// "Parar servidor" na bandeja: a tela abre a mesma confirmação da barra superior.
pub const EVENTO_PARAR: &str = "painel://parar";
/// Erro de uma ação da bandeja (ex.: Iniciar), para a tela mostrar.
pub const EVENTO_ERRO: &str = "painel://erro";

const ID_ABRIR: &str = "abrir";
const ID_SERVIDOR: &str = "servidor";
const ID_SAIR: &str = "sair";

/// Item do servidor no menu, para trocar o texto quando o estado muda.
pub struct ItemDoServidor(MenuItem<Wry>);

/// Cria o ícone e o menu da bandeja. Chamado no `setup`, depois do gerenciador.
pub fn criar(app: &AppHandle, estado: Estado) -> tauri::Result<()> {
    let (texto, ativo) = ItemServidor::de_estado(estado).rotulo();
    let abrir = MenuItem::with_id(app, ID_ABRIR, "Abrir o painel", true, None::<&str>)?;
    let servidor = MenuItem::with_id(app, ID_SERVIDOR, texto, ativo, None::<&str>)?;
    let separador = PredefinedMenuItem::separator(app)?;
    let sair = MenuItem::with_id(app, ID_SAIR, "Sair", true, None::<&str>)?;
    let menu = Menu::with_items(app, &[&abrir, &servidor, &separador, &sair])?;
    let mut icone = TrayIconBuilder::with_id("principal")
        .tooltip("Painel COBBLEVERSE")
        .menu(&menu)
        .show_menu_on_left_click(false)
        .on_menu_event(ao_clicar_no_menu)
        .on_tray_icon_event(ao_clicar_no_icone);
    if let Some(imagem) = app.default_window_icon() {
        icone = icone.icon(imagem.clone());
    }
    icone.build(app)?;
    app.manage(ItemDoServidor(servidor));
    Ok(())
}

/// Troca o texto do item do servidor. Chamado a cada mudança de estado, às vezes sob a trava
/// do gerenciador: por isso só agenda a troca na thread principal, sem esperar.
pub fn atualizar(app: &AppHandle, estado: Estado) {
    let app_principal = app.clone();
    let _ = app.run_on_main_thread(move || {
        if let Some(item) = app_principal.try_state::<ItemDoServidor>() {
            let (texto, ativo) = ItemServidor::de_estado(estado).rotulo();
            let _ = item.0.set_text(texto);
            let _ = item.0.set_enabled(ativo);
        }
    });
}

fn ao_clicar_no_icone(icone: &TrayIcon<Wry>, evento: TrayIconEvent) {
    if let TrayIconEvent::Click {
        button: MouseButton::Left,
        button_state: MouseButtonState::Up,
        ..
    } = evento
    {
        mostrar(icone.app_handle());
    }
}

fn ao_clicar_no_menu(app: &AppHandle, evento: MenuEvent) {
    match evento.id().as_ref() {
        ID_ABRIR => mostrar(app),
        ID_SERVIDOR => acionar_servidor(app),
        ID_SAIR => pedir_saida(app),
        _ => {}
    }
}

/// Iniciar roda direto (nível O, vai para o histórico); Parar abre a confirmação da tela.
fn acionar_servidor(app: &AppHandle) {
    let estado = app.state::<Arc<Gerenciador>>().estado();
    match ItemServidor::de_estado(estado) {
        ItemServidor::Iniciar => {
            let app = app.clone();
            std::thread::spawn(move || {
                if let Err(erro) = iniciar_e_registrar(&app) {
                    mostrar(&app);
                    let _ = app.emit(EVENTO_ERRO, erro);
                }
            });
        }
        ItemServidor::Parar => {
            mostrar(app);
            let _ = app.emit(EVENTO_PARAR, ());
        }
        ItemServidor::Aguardar => {}
    }
}

fn janela(app: &AppHandle) -> Option<tauri::WebviewWindow> {
    app.get_webview_window(JANELA)
}

/// Mostra a janela (mesmo escondida ou minimizada) e dá o foco.
pub fn mostrar(app: &AppHandle) {
    if let Some(janela) = janela(app) {
        let _ = janela.show();
        let _ = janela.unminimize();
        let _ = janela.set_focus();
    }
}

fn esconder(app: &AppHandle) {
    if let Some(janela) = janela(app) {
        let _ = janela.hide();
    }
}

/// Sai na hora com o servidor desligado; ligado, mostra a janela e pergunta se deve pará-lo.
pub fn pedir_saida(app: &AppHandle) {
    let estado = app.state::<Arc<Gerenciador>>().estado();
    match decidir_ao_sair(estado) {
        DecisaoSair::Sair => app.exit(0),
        DecisaoSair::PerguntarParar => {
            mostrar(app);
            let _ = app.emit(EVENTO_SAIR, ());
        }
    }
}

fn preferencias(app: &AppHandle) -> Preferencias {
    app.try_state::<Pastas>()
        .map(|pastas| bandeja::ler(&pastas.dados()))
        .unwrap_or_default()
}

/// O X da janela nunca fecha direto: esconde, pergunta ou segue para a saída.
pub fn ao_evento_da_janela(janela: &Window, evento: &WindowEvent) {
    let WindowEvent::CloseRequested { api, .. } = evento else {
        return;
    };
    if janela.label() != JANELA {
        return;
    }
    api.prevent_close();
    let app = janela.app_handle();
    match decidir_ao_fechar(preferencias(app)) {
        DecisaoFechar::Esconder => {
            let _ = janela.hide();
        }
        DecisaoFechar::Perguntar => {
            let _ = app.emit(EVENTO_FECHAR, ());
        }
        DecisaoFechar::Sair => pedir_saida(app),
    }
}

/// Resposta da pergunta do X: `bandeja` ou `sair`; com `lembrar`, a escolha fica salva.
#[tauri::command]
pub fn escolher_ao_fechar(app: AppHandle, escolha: String, lembrar: bool) -> Result<(), String> {
    nivel::exigir("escolher_ao_fechar")?;
    let resultado = AoFechar::de_texto(&escolha).and_then(|escolha| {
        if lembrar {
            let pastas = app
                .try_state::<Pastas>()
                .ok_or_else(|| String::from("Não achei a pasta de dados do painel."))?;
            bandeja::gravar(
                &pastas.dados(),
                Preferencias {
                    ao_fechar: Some(escolha),
                },
            )?;
        }
        Ok(escolha)
    });
    let detalhe = match (&resultado, lembrar) {
        (Ok(AoFechar::Bandeja), true) => "bandeja, lembrar",
        (Ok(AoFechar::Bandeja), false) => "bandeja",
        (Ok(AoFechar::Sair), true) => "sair, lembrar",
        (Ok(AoFechar::Sair), false) => "sair",
        (Err(_), _) => "",
    };
    registrar("escolher_ao_fechar", &resultado, detalhe);
    match resultado? {
        AoFechar::Bandeja => esconder(&app),
        AoFechar::Sair => pedir_saida(&app),
    }
    Ok(())
}

/// Sai do painel. Com `parar_servidor`, para o servidor antes (até 60 s); se ele não parar, o
/// painel continua aberto. Sem, o servidor continua ligado e o painel volta a acompanhá-lo
/// pelo log e pelo RCON na próxima abertura.
#[tauri::command]
pub async fn sair_do_painel(
    app: AppHandle,
    gerenciador: State<'_, Arc<Gerenciador>>,
    parar_servidor: bool,
) -> Result<(), String> {
    nivel::exigir("sair_do_painel")?;
    let gerenciador = Arc::clone(&gerenciador);
    let precisa_parar =
        parar_servidor && decidir_ao_sair(gerenciador.estado()) != DecisaoSair::Sair;
    let resultado = if precisa_parar {
        tauri::async_runtime::spawn_blocking(move || gerenciador.parar(ESPERA_PARAR))
            .await
            .map_err(|_| String::from("Não foi possível parar o servidor."))
            .and_then(|r| r)
            .and_then(|parou| {
                parou.then_some(()).ok_or_else(|| {
                    String::from("O servidor não parou em 60 s; o painel continua aberto.")
                })
            })
    } else {
        Ok(())
    };
    let detalhe = if parar_servidor {
        "parando o servidor"
    } else {
        "servidor continua ligado"
    };
    registrar("sair_do_painel", &resultado, detalhe);
    resultado?;
    app.exit(0);
    Ok(())
}
