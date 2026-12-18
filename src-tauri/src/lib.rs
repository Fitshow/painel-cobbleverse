mod comandos;
mod seguranca;
mod servidor;

use std::collections::BTreeMap;
use std::path::PathBuf;
use std::sync::Arc;

use seguranca::nivel::{self, Nivel};
use tauri::Manager;

/// Lê o `server.properties` da pasta do servidor.
#[tauri::command]
fn ler_propriedades(pasta: String) -> Result<BTreeMap<String, String>, String> {
    nivel::exigir("ler_propriedades")?;
    servidor::propriedades::ler_da_pasta(&PathBuf::from(pasta))
}

/// Valida e normaliza um comando de console antes do envio.
#[tauri::command]
fn validar_comando(comando: String) -> Result<String, String> {
    nivel::exigir("validar_comando")?;
    servidor::comando::Comando::livre(&comando).map(|c| c.as_str().to_string())
}

/// Reconhece um evento (entrada, saída, servidor pronto/parando) numa linha do console.
#[tauri::command]
fn interpretar_linha_log(linha: String) -> Result<Option<servidor::log::Evento>, String> {
    nivel::exigir("interpretar_linha_log")?;
    Ok(servidor::log::interpretar(&linha))
}

/// Tabela comando → nível (V, O ou A), para o front mostrar o nível nas ações.
#[tauri::command]
fn niveis_acoes() -> Result<BTreeMap<&'static str, Nivel>, String> {
    nivel::exigir("niveis_acoes")?;
    Ok(nivel::tabela())
}

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    tauri::Builder::default()
        .plugin(tauri_plugin_notification::init())
        .setup(|app| {
            if let Some(pastas) = comandos::config::localizar_pastas() {
                servidor::historico::iniciar(&pastas.dados());
                app.manage(pastas);
            }
            let log = comandos::log::criar(app.handle());
            let gerenciador = comandos::servidor::criar_gerenciador(app.handle(), Arc::clone(&log));
            comandos::log::acompanhar_latest_log(
                app.handle().clone(),
                Arc::clone(&log),
                Arc::clone(&gerenciador),
            );
            let metricas = Arc::new(comandos::metricas::Metricas::default());
            let marcar = Arc::clone(&metricas);
            log.ao_receber(move |linha| marcar.ver_linha(linha));
            comandos::metricas::iniciar_coleta(Arc::clone(&metricas), Arc::clone(&gerenciador));
            app.manage(metricas);
            let relatorio = Arc::new(comandos::spark::RelatorioSpark::default());
            let ouvir = Arc::clone(&relatorio);
            log.ao_receber(move |linha| ouvir.ver_linha(linha));
            app.manage(relatorio);
            let backup = Arc::new(comandos::backups::BackupManual::default());
            let ouvir_backup = Arc::clone(&backup);
            log.ao_receber(move |linha| ouvir_backup.ver_linha(linha));
            app.manage(backup);
            let chunky = Arc::new(comandos::chunky::EstadoChunky::default());
            let ouvir_chunky = Arc::clone(&chunky);
            log.ao_receber(move |linha| ouvir_chunky.ver_linha(linha));
            app.manage(chunky);
            let sessoes = comandos::sessoes::iniciar(app.handle());
            let online = comandos::jogadores_online::iniciar(
                app.handle(),
                Arc::clone(&gerenciador),
                Arc::clone(&sessoes),
            );
            app.manage(sessoes);
            let ouvir_online = Arc::clone(&online);
            log.ao_receber(move |linha| {
                use comandos::jogadores_online::{agora, hoje};
                ouvir_online.ver_linha(linha, agora(), hoje());
            });
            app.manage(online);
            let estado_inicial = gerenciador.estado();
            app.manage(gerenciador);
            comandos::bandeja::criar(app.handle(), estado_inicial)?;
            app.manage(comandos::agenda::iniciar(app.handle()));
            let discord = comandos::discord::iniciar(app.handle());
            let ouvir_discord = Arc::clone(&discord);
            log.ao_receber(move |linha| {
                ouvir_discord.ao_ver_linha(linha, std::time::Instant::now());
            });
            app.manage(discord);
            app.manage(comandos::vigia::iniciar(app.handle(), &log));
            app.manage(log);
            app.manage(comandos::catalogo::CacheCatalogo::default());
            if cfg!(debug_assertions) {
                app.handle().plugin(
                    tauri_plugin_log::Builder::default()
                        .level(log::LevelFilter::Info)
                        .build(),
                )?;
            }
            Ok(())
        })
        .on_window_event(comandos::bandeja::ao_evento_da_janela)
        .invoke_handler(tauri::generate_handler![
            ler_propriedades,
            validar_comando,
            interpretar_linha_log,
            niveis_acoes,
            comandos::config::obter_config,
            comandos::config::salvar_config,
            comandos::config::testar_config,
            comandos::config::limites_memoria,
            comandos::servidor::iniciar_servidor,
            comandos::servidor::parar_servidor,
            comandos::servidor::forcar_parada,
            comandos::servidor::estado_servidor,
            comandos::log::linhas_recentes,
            comandos::console::enviar_comando,
            comandos::historico::listar_historico,
            comandos::rede::enderecos_rede,
            comandos::inicio::resumo_inicio,
            comandos::catalogo::catalogo,
            comandos::jogadores::listas_jogadores,
            comandos::jogadores::acao_jogador,
            comandos::jogadores::definir_whitelist,
            comandos::teleporte_itens::previa_teleporte,
            comandos::teleporte_itens::teleportar,
            comandos::teleporte_itens::previa_dar_item,
            comandos::teleporte_itens::dar_item,
            comandos::teleporte_itens::definir_modo_jogo,
            comandos::metricas::metricas_atuais,
            comandos::metricas::serie_metricas,
            comandos::spark::gerar_relatorio_spark,
            comandos::spark::estado_relatorio_spark,
            comandos::spark::abrir_relatorio_spark,
            comandos::backups::listar_backups,
            comandos::backups::espaco_backups,
            comandos::backups::fazer_backup,
            comandos::backups::estado_backup,
            comandos::backups::apagar_backup,
            comandos::backups::abrir_pasta_backups,
            comandos::backups::obter_config_textile,
            comandos::backups::salvar_config_textile,
            comandos::backups::restaurar_backup,
            comandos::propriedades::salvar_propriedades,
            comandos::regras::listar_game_rules,
            comandos::regras::salvar_game_rules,
            comandos::chunky::chunky_iniciar,
            comandos::chunky::chunky_acao,
            comandos::chunky::estado_chunky,
            comandos::bluemap::status_bluemap,
            comandos::localizar::localizar,
            comandos::ledger::buscar_ledger,
            comandos::mods::listar_pacotes,
            comandos::mods::alternar_pacote,
            comandos::mods::adicionar_mod,
            comandos::amigos::acesso_amigos,
            comandos::jogadores_online::jogadores_online,
            comandos::sessoes::historico_sessoes,
            comandos::sessoes::sessoes_jogador,
            comandos::amigos::salvar_mensagem_amigos,
            comandos::bandeja::escolher_ao_fechar,
            comandos::bandeja::sair_do_painel,
            comandos::agenda::listar_tarefas,
            comandos::agenda::salvar_tarefa,
            comandos::agenda::apagar_tarefa,
            comandos::agenda::execucoes_agenda,
            comandos::discord::status_discord,
            comandos::discord::definir_webhook_discord,
            comandos::discord::salvar_avisos_discord,
            comandos::discord::salvar_texto_aviso_discord,
            comandos::discord::testar_discord,
            comandos::vigia::obter_config_vigia,
            comandos::vigia::salvar_config_vigia,
            comandos::mundo::resetar_mundo,
            comandos::raids::obter_raids,
            comandos::raids::salvar_raids,
            comandos::avisos_spawn::obter_avisos_spawn,
            comandos::avisos_spawn::salvar_avisos_spawn,
            comandos::bluemap::abrir_bluemap
        ])
        .run(tauri::generate_context!())
        .expect("erro ao iniciar o Painel COBBLEVERSE");
}

#[cfg(test)]
mod testes {
    use super::*;

    #[test]
    fn validar_comando_repassa_a_normalizacao() {
        assert_eq!(validar_comando(" /list ".into()), Ok("list".into()));
        assert!(validar_comando("say oi\nop Intruso".into()).is_err());
    }

    #[test]
    fn interpretar_linha_log_repassa_o_evento() {
        assert_eq!(
            interpretar_linha_log(
                "[20:15:01] [Server thread/INFO]: Fulano1 joined the game".into()
            ),
            Ok(Some(servidor::log::Evento::Entrou("Fulano1".into())))
        );
        assert_eq!(interpretar_linha_log("qualquer coisa".into()), Ok(None));
    }

    #[test]
    fn niveis_acoes_devolve_a_tabela() {
        let tabela = niveis_acoes().unwrap();
        assert_eq!(tabela["enviar_comando"], Nivel::A);
        assert_eq!(tabela.len(), nivel::NIVEIS.len());
    }

    #[test]
    fn ler_propriedades_recusa_pasta_inexistente() {
        assert!(ler_propriedades("/caminho/que/nao/existe".into()).is_err());
    }
}
