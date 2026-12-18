//! Níveis de ação V (ver), O (operar) e A (administrar), num só lugar (RNF-06).
//!
//! Todo comando Tauri chama [`exigir`] com o próprio nome. Hoje não há login e tudo é
//! permitido, mas um comando fora da tabela é recusado, e o teste quebra se um comando do
//! `generate_handler!` ficar sem nível. A tabela vai para o front por `niveis_acoes`.

use std::collections::BTreeMap;

use serde::{Deserialize, Serialize};

/// Nível exigido por uma ação.
#[derive(Debug, Clone, Copy, PartialEq, Eq, PartialOrd, Ord, Serialize, Deserialize)]
pub enum Nivel {
    /// Ver: só lê.
    V,
    /// Operar: ações do dia a dia que não destroem nada.
    O,
    /// Administrar: destrutivas ou que mudam o servidor.
    A,
}

/// Comando Tauri → nível. Comando novo entra aqui, ou o teste quebra.
pub const NIVEIS: &[(&str, Nivel)] = &[
    ("ler_propriedades", Nivel::V),
    ("validar_comando", Nivel::V),
    ("interpretar_linha_log", Nivel::V),
    ("obter_config", Nivel::V),
    ("salvar_config", Nivel::A),
    ("testar_config", Nivel::V),
    ("limites_memoria", Nivel::V),
    ("niveis_acoes", Nivel::V),
    ("iniciar_servidor", Nivel::O),
    ("parar_servidor", Nivel::A),
    ("forcar_parada", Nivel::A),
    ("estado_servidor", Nivel::V),
    ("linhas_recentes", Nivel::V),
    ("enviar_comando", Nivel::A),
    ("listar_historico", Nivel::V),
    ("enderecos_rede", Nivel::V),
    ("resumo_inicio", Nivel::V),
    ("catalogo", Nivel::V),
    ("listas_jogadores", Nivel::V),
    ("acao_jogador", Nivel::A),
    ("definir_whitelist", Nivel::A),
    ("previa_teleporte", Nivel::V),
    ("teleportar", Nivel::A),
    ("previa_dar_item", Nivel::V),
    ("dar_item", Nivel::A),
    ("definir_modo_jogo", Nivel::A),
    ("metricas_atuais", Nivel::V),
    ("serie_metricas", Nivel::V),
    ("gerar_relatorio_spark", Nivel::O),
    ("estado_relatorio_spark", Nivel::V),
    ("abrir_relatorio_spark", Nivel::V),
    ("listar_backups", Nivel::V),
    ("espaco_backups", Nivel::V),
    ("fazer_backup", Nivel::O),
    ("estado_backup", Nivel::V),
    ("apagar_backup", Nivel::A),
    ("abrir_pasta_backups", Nivel::V),
    ("obter_config_textile", Nivel::V),
    ("salvar_config_textile", Nivel::A),
    ("restaurar_backup", Nivel::A),
    ("resetar_mundo", Nivel::A),
    ("obter_raids", Nivel::V),
    ("salvar_raids", Nivel::A),
    ("obter_avisos_spawn", Nivel::V),
    ("salvar_avisos_spawn", Nivel::A),
    ("salvar_propriedades", Nivel::A),
    ("listar_game_rules", Nivel::V),
    ("salvar_game_rules", Nivel::A),
    ("chunky_iniciar", Nivel::O),
    ("chunky_acao", Nivel::O),
    ("estado_chunky", Nivel::V),
    ("status_bluemap", Nivel::V),
    ("abrir_bluemap", Nivel::V),
    ("localizar", Nivel::O),
    ("buscar_ledger", Nivel::O),
    ("listar_pacotes", Nivel::V),
    ("alternar_pacote", Nivel::A),
    ("adicionar_mod", Nivel::A),
    ("acesso_amigos", Nivel::V),
    ("jogadores_online", Nivel::V),
    ("historico_sessoes", Nivel::V),
    ("sessoes_jogador", Nivel::V),
    ("salvar_mensagem_amigos", Nivel::A),
    ("escolher_ao_fechar", Nivel::O),
    ("sair_do_painel", Nivel::A),
    ("listar_tarefas", Nivel::V),
    ("salvar_tarefa", Nivel::A),
    ("apagar_tarefa", Nivel::A),
    ("execucoes_agenda", Nivel::V),
    ("status_discord", Nivel::V),
    ("definir_webhook_discord", Nivel::A),
    ("salvar_avisos_discord", Nivel::A),
    ("salvar_texto_aviso_discord", Nivel::A),
    ("testar_discord", Nivel::O),
    ("obter_config_vigia", Nivel::V),
    ("salvar_config_vigia", Nivel::A),
];

/// Nível de um comando, se ele estiver na tabela.
pub fn nivel_de(comando: &str) -> Option<Nivel> {
    NIVEIS
        .iter()
        .find(|(nome, _)| *nome == comando)
        .map(|(_, nivel)| *nivel)
}

/// Confere se a ação pode rodar. Sem login, todo comando da tabela é permitido; comando fora
/// da tabela é recusado, para nunca rodar algo sem nível.
pub fn exigir(comando: &str) -> Result<Nivel, String> {
    nivel_de(comando).ok_or_else(|| String::from("Ação sem nível definido; o painel recusou."))
}

/// Tabela para o front mostrar o nível nas ações.
pub fn tabela() -> BTreeMap<&'static str, Nivel> {
    NIVEIS.iter().copied().collect()
}

#[cfg(test)]
mod testes {
    use super::*;

    const LIB: &str = include_str!("../lib.rs");
    const COMANDOS_CONFIG: &str = include_str!("../comandos/config.rs");
    const COMANDOS_SERVIDOR: &str = include_str!("../comandos/servidor.rs");
    const COMANDOS_LOG: &str = include_str!("../comandos/log.rs");
    const COMANDOS_CONSOLE: &str = include_str!("../comandos/console.rs");
    const COMANDOS_HISTORICO: &str = include_str!("../comandos/historico.rs");
    const COMANDOS_REDE: &str = include_str!("../comandos/rede.rs");
    const COMANDOS_INICIO: &str = include_str!("../comandos/inicio.rs");
    const COMANDOS_CATALOGO: &str = include_str!("../comandos/catalogo.rs");
    const COMANDOS_JOGADORES: &str = include_str!("../comandos/jogadores.rs");
    const COMANDOS_JOGADORES_ONLINE: &str = include_str!("../comandos/jogadores_online.rs");
    const COMANDOS_SESSOES: &str = include_str!("../comandos/sessoes.rs");
    const COMANDOS_TELEPORTE_ITENS: &str = include_str!("../comandos/teleporte_itens.rs");
    const COMANDOS_METRICAS: &str = include_str!("../comandos/metricas.rs");
    const COMANDOS_SPARK: &str = include_str!("../comandos/spark.rs");
    const COMANDOS_BACKUPS: &str = include_str!("../comandos/backups.rs");
    const COMANDOS_PROPRIEDADES: &str = include_str!("../comandos/propriedades.rs");
    const COMANDOS_REGRAS: &str = include_str!("../comandos/regras.rs");
    const COMANDOS_CHUNKY: &str = include_str!("../comandos/chunky.rs");
    const COMANDOS_BLUEMAP: &str = include_str!("../comandos/bluemap.rs");
    const COMANDOS_LOCALIZAR: &str = include_str!("../comandos/localizar.rs");
    const COMANDOS_LEDGER: &str = include_str!("../comandos/ledger.rs");
    const COMANDOS_MODS: &str = include_str!("../comandos/mods.rs");
    const COMANDOS_AMIGOS: &str = include_str!("../comandos/amigos.rs");
    const COMANDOS_BANDEJA: &str = include_str!("../comandos/bandeja.rs");
    const COMANDOS_AGENDA: &str = include_str!("../comandos/agenda.rs");
    const COMANDOS_DISCORD: &str = include_str!("../comandos/discord.rs");
    const COMANDOS_VIGIA: &str = include_str!("../comandos/vigia.rs");
    const COMANDOS_MUNDO: &str = include_str!("../comandos/mundo.rs");
    const COMANDOS_RAIDS: &str = include_str!("../comandos/raids.rs");
    const COMANDOS_AVISOS_SPAWN: &str = include_str!("../comandos/avisos_spawn.rs");

    fn fontes() -> String {
        [
            LIB,
            COMANDOS_CONFIG,
            COMANDOS_SERVIDOR,
            COMANDOS_LOG,
            COMANDOS_CONSOLE,
            COMANDOS_HISTORICO,
            COMANDOS_REDE,
            COMANDOS_INICIO,
            COMANDOS_CATALOGO,
            COMANDOS_JOGADORES,
            COMANDOS_JOGADORES_ONLINE,
            COMANDOS_SESSOES,
            COMANDOS_TELEPORTE_ITENS,
            COMANDOS_METRICAS,
            COMANDOS_SPARK,
            COMANDOS_BACKUPS,
            COMANDOS_PROPRIEDADES,
            COMANDOS_REGRAS,
            COMANDOS_CHUNKY,
            COMANDOS_BLUEMAP,
            COMANDOS_LOCALIZAR,
            COMANDOS_LEDGER,
            COMANDOS_MODS,
            COMANDOS_AMIGOS,
            COMANDOS_BANDEJA,
            COMANDOS_AGENDA,
            COMANDOS_DISCORD,
            COMANDOS_VIGIA,
            COMANDOS_MUNDO,
            COMANDOS_RAIDS,
            COMANDOS_AVISOS_SPAWN,
        ]
        .concat()
    }

    /// Nomes dos comandos registrados no `generate_handler!` do `lib.rs`.
    fn comandos_registrados() -> Vec<String> {
        let inicio = LIB
            .find("generate_handler![")
            .expect("sem generate_handler!")
            + "generate_handler![".len();
        let fim = inicio + LIB[inicio..].find(']').expect("generate_handler! sem ]");
        LIB[inicio..fim]
            .split(',')
            .map(|c| c.trim().rsplit("::").next().unwrap_or("").to_string())
            .filter(|c| !c.is_empty())
            .collect()
    }

    #[test]
    fn todo_comando_registrado_tem_nivel() {
        let registrados = comandos_registrados();
        assert!(registrados.len() >= 7);
        for comando in &registrados {
            assert!(nivel_de(comando).is_some(), "{comando} está sem nível");
        }
    }

    #[test]
    fn tabela_nao_tem_comando_que_nao_existe_nem_repetido() {
        let registrados = comandos_registrados();
        for (nome, _) in NIVEIS {
            assert!(
                registrados.iter().any(|c| c == nome),
                "{nome} não está no generate_handler!"
            );
        }
        assert_eq!(tabela().len(), NIVEIS.len(), "comando repetido na tabela");
    }

    #[test]
    fn todo_comando_confere_o_proprio_nivel() {
        let fontes = fontes();
        for comando in comandos_registrados() {
            let chamada = format!("nivel::exigir(\"{comando}\")");
            assert!(fontes.contains(&chamada), "{comando} não chama {chamada}");
        }
    }

    #[test]
    fn todo_comando_que_age_vai_para_o_historico() {
        let fontes = fontes();
        for (nome, nivel) in NIVEIS {
            if *nivel != Nivel::V {
                let chamada = format!("registrar(\"{nome}\"");
                let chamada_tipada = format!("registrar::<()>(\"{nome}\"");
                assert!(
                    fontes.contains(&chamada) || fontes.contains(&chamada_tipada),
                    "{nome} é {nivel:?} e não registra no histórico"
                );
            }
        }
    }

    #[test]
    fn exigir_permite_os_da_tabela_e_recusa_o_resto() {
        assert_eq!(exigir("ler_propriedades"), Ok(Nivel::V));
        assert_eq!(exigir("salvar_config"), Ok(Nivel::A));
        for desconhecido in ["", "apagar_mundo", "LER_PROPRIEDADES", "ler_propriedades\n"] {
            assert!(exigir(desconhecido).is_err(), "permitiu {desconhecido:?}");
        }
    }

    #[test]
    fn comandos_destrutivos_sao_nivel_a() {
        // Parar, kick, ban, restaurar, apagar, resetar, mods e console livre.
        let destrutivos = [
            "parar",
            "reiniciar",
            "kick",
            "ban",
            "restaurar",
            "apagar",
            "resetar",
            "mod",
            "console",
            "enviar_comando",
            "salvar",
            "forcar",
        ];
        for (nome, nivel) in NIVEIS {
            if destrutivos.iter().any(|d| nome.contains(d)) {
                assert_eq!(*nivel, Nivel::A, "{nome} é destrutivo e precisa ser A");
            }
        }
    }

    #[test]
    fn serializa_como_letra() {
        assert_eq!(serde_json::to_string(&Nivel::O).unwrap(), "\"O\"");
        let json = serde_json::to_value(tabela()).unwrap();
        assert_eq!(json["salvar_config"], "A");
        assert_eq!(json["ler_propriedades"], "V");
    }
}
