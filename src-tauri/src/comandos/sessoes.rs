//! Histórico de sessões (#42): o rastreio da #32 avisa cada mudança na lista de online, e aqui
//! ela vira entradas e saídas em `sessoes.json`. Ao abrir o painel, os logs antigos
//! (`logs/*.log.gz`) entram uma vez, numa thread, com o que veio antes do registro ao vivo.
//!
//! Comandos `historico_sessoes` (V) e `sessoes_jogador` (V).

use std::collections::BTreeSet;
use std::path::{Path, PathBuf};
use std::sync::{Arc, Mutex, MutexGuard};
use std::thread;

use chrono::{FixedOffset, Local, Offset};
use tauri::{AppHandle, Manager, State};

use crate::comandos::config::{arquivo, obter_em};
use crate::comandos::jogadores_online::{Online, agora};
use crate::seguranca::nivel;
use crate::servidor::pastas::Pastas;
use crate::servidor::sessoes::{
    Historico, ResumoSessoes, SessaoDoDia, ler_log_gz, logs_antigos, minutos_da_semana,
    sessoes_do_jogador,
};
use crate::servidor::validacao::NomeJogador;

/// Com alguém online, o "visto" vai para o disco no máximo uma vez por minuto.
const INTERVALO_VISTO_S: u64 = 60;

pub struct Sessoes {
    pasta_dados: Option<PathBuf>,
    historico: Mutex<Historico>,
    gravado_em: Mutex<u64>,
}

fn travar<T>(m: &Mutex<T>) -> MutexGuard<'_, T> {
    m.lock().unwrap_or_else(|e| e.into_inner())
}

/// Fuso de agora, para a semana começar na segunda local.
pub fn fuso() -> FixedOffset {
    Local::now().offset().fix()
}

impl Sessoes {
    /// Lê o arquivo, fecha as sessões que ficaram abertas com o painel fechado e poda o velho.
    pub fn abrir(pasta_dados: Option<PathBuf>, agora: u64) -> Self {
        let mut historico = pasta_dados
            .as_deref()
            .map_or_else(|| Historico::novo(agora), |p| Historico::ler(p, agora));
        historico.abrir(agora);
        historico.podar(agora);
        let sessoes = Self {
            pasta_dados,
            historico: Mutex::new(historico),
            gravado_em: Mutex::new(agora),
        };
        sessoes.gravar(&travar(&sessoes.historico));
        sessoes
    }

    fn gravar(&self, historico: &Historico) {
        if let Some(pasta) = &self.pasta_dados {
            let _ = historico.gravar(pasta);
        }
    }

    /// Lista de online de agora, vinda do rastreio.
    pub fn observar(&self, online: &[String], agora: u64) {
        let mut historico = travar(&self.historico);
        let mudou = historico.observar(online, agora);
        let mut gravado = travar(&self.gravado_em);
        let visto_velho = !online.is_empty() && agora.saturating_sub(*gravado) >= INTERVALO_VISTO_S;
        if mudou || visto_velho {
            *gravado = agora;
            self.gravar(&historico);
        }
    }

    /// Importa os logs antigos da pasta `logs` que ainda não entraram. Cada arquivo é lido sem
    /// travar o histórico.
    pub fn importar_logs(&self, pasta_logs: &Path, agora: u64, fuso: FixedOffset) {
        let mut mudou = false;
        for (caminho, data) in logs_antigos(pasta_logs, agora, fuso) {
            let chave = caminho.to_string_lossy().into_owned();
            if travar(&self.historico).importados.contains(&chave) {
                continue;
            }
            // Arquivo que não abre ou corrompido entra vazio, para não ser relido sempre.
            let registros = ler_log_gz(&caminho, data, fuso).unwrap_or_default();
            travar(&self.historico).importar(chave, registros);
            mudou = true;
        }
        if mudou {
            let mut historico = travar(&self.historico);
            historico.podar(agora);
            self.gravar(&historico);
        }
    }

    pub fn resumo(
        &self,
        online: &BTreeSet<String>,
        agora: u64,
        fuso: FixedOffset,
    ) -> Vec<ResumoSessoes> {
        let sessoes = travar(&self.historico).sessoes(online, agora);
        minutos_da_semana(&sessoes, agora, fuso)
    }

    /// Sessões da semana de um jogador; o nome segue a regra do Minecraft.
    pub fn do_jogador(
        &self,
        jogador: &str,
        online: &BTreeSet<String>,
        agora: u64,
        fuso: FixedOffset,
    ) -> Result<Vec<SessaoDoDia>, String> {
        let nome = NomeJogador::novo(jogador)?;
        let sessoes = travar(&self.historico).sessoes(online, agora);
        Ok(sessoes_do_jogador(&sessoes, &nome, agora, fuso))
    }
}

/// Cria (no `setup`) e importa os logs antigos numa thread.
pub fn iniciar(app: &AppHandle) -> Arc<Sessoes> {
    let pasta_dados = app.try_state::<Pastas>().map(|p| p.dados());
    let sessoes = Arc::new(Sessoes::abrir(pasta_dados, agora()));
    let pasta_servidor = arquivo(app)
        .ok()
        .map(|a| obter_em(&a).pasta_servidor)
        .filter(|p| !p.trim().is_empty())
        .map(PathBuf::from);
    if let Some(pasta) = pasta_servidor {
        let importar = Arc::clone(&sessoes);
        thread::spawn(move || importar.importar_logs(&pasta.join("logs"), agora(), fuso()));
    }
    sessoes
}

/// Minutos jogados nesta semana por jogador, do maior para o menor.
#[tauri::command]
pub fn historico_sessoes(
    sessoes: State<'_, Arc<Sessoes>>,
    online: State<'_, Arc<Online>>,
) -> Result<Vec<ResumoSessoes>, String> {
    nivel::exigir("historico_sessoes")?;
    Ok(sessoes.resumo(&online.nomes_online(), agora(), fuso()))
}

/// Entradas e saídas de um jogador nesta semana, para o "Ver sessões".
#[tauri::command]
pub fn sessoes_jogador(
    sessoes: State<'_, Arc<Sessoes>>,
    online: State<'_, Arc<Online>>,
    jogador: String,
) -> Result<Vec<SessaoDoDia>, String> {
    nivel::exigir("sessoes_jogador")?;
    sessoes.do_jogador(&jogador, &online.nomes_online(), agora(), fuso())
}

#[cfg(test)]
mod testes {
    use super::*;
    use crate::servidor::maliciosas::maliciosas;
    use crate::servidor::sessoes::ARQUIVO;
    use flate2::Compression;
    use flate2::write::GzEncoder;
    use std::fs;
    use std::io::Write;

    fn fuso() -> FixedOffset {
        FixedOffset::west_opt(3 * 3600).unwrap()
    }

    fn pasta(nome: &str) -> PathBuf {
        let p =
            std::env::temp_dir().join(format!("painel-cmd-sessoes-{nome}-{}", std::process::id()));
        let _ = fs::remove_dir_all(&p);
        fs::create_dir_all(&p).unwrap();
        p
    }

    // 2026-12-16 (quarta) 12:00 em UTC-3.
    const AGORA: u64 = 1_797_433_200;

    #[test]
    fn observa_grava_e_soma_a_semana() {
        let p = pasta("observa");
        let s = Sessoes::abrir(Some(p.clone()), AGORA);
        s.observar(&["Fulano1".into()], AGORA);
        s.observar(&[], AGORA + 45 * 60);
        let lido = Historico::ler(&p, AGORA);
        assert_eq!(lido.registros.len(), 2);
        let resumo = s.resumo(&BTreeSet::new(), AGORA + 3600, fuso());
        assert_eq!(resumo[0].nome, "Fulano1");
        assert_eq!(resumo[0].minutos_semana, 45);
        let dia = s
            .do_jogador("fulano1", &BTreeSet::new(), AGORA + 3600, fuso())
            .unwrap();
        assert_eq!(dia.len(), 1);
        assert_eq!(dia[0].dia, "2026-12-16");
        assert_eq!(dia[0].saida, Some(AGORA + 45 * 60));
        fs::remove_dir_all(p).unwrap();
    }

    #[test]
    fn visto_vai_para_o_disco_uma_vez_por_minuto() {
        let p = pasta("visto");
        let s = Sessoes::abrir(Some(p.clone()), AGORA);
        s.observar(&["Fulano1".into()], AGORA);
        s.observar(&["Fulano1".into()], AGORA + 30);
        assert_eq!(Historico::ler(&p, 0).visto, AGORA);
        s.observar(&["Fulano1".into()], AGORA + 61);
        assert_eq!(Historico::ler(&p, 0).visto, AGORA + 61);
        // O painel fechou: ao abrir, a sessão termina no último visto gravado.
        let s = Sessoes::abrir(Some(p.clone()), AGORA + 7200);
        let resumo = s.resumo(&BTreeSet::new(), AGORA + 7200, fuso());
        assert_eq!(resumo[0].minutos_semana, 1);
        fs::remove_dir_all(p).unwrap();
    }

    #[test]
    fn importa_os_logs_antigos_uma_vez() {
        let dados = pasta("importa-dados");
        let logs = pasta("importa-logs");
        let log = "[10:00:00] [Server thread/INFO]: Visitante joined the game\n[10:20:00] [Server thread/INFO]: Visitante left the game\n";
        let mut e = GzEncoder::new(Vec::new(), Compression::default());
        e.write_all(log.as_bytes()).unwrap();
        fs::write(logs.join("2026-12-15-1.log.gz"), e.finish().unwrap()).unwrap();
        // Corrompido: entra vazio e não é relido.
        fs::write(logs.join("2026-12-15-2.log.gz"), b"nao e gzip").unwrap();
        let s = Sessoes::abrir(Some(dados.clone()), AGORA);
        s.importar_logs(&logs, AGORA, fuso());
        s.importar_logs(&logs, AGORA, fuso());
        let lido = Historico::ler(&dados, AGORA);
        assert_eq!(lido.importados.len(), 2);
        assert_eq!(
            s.resumo(&BTreeSet::new(), AGORA, fuso())[0].minutos_semana,
            20
        );
        assert!(
            fs::read_to_string(dados.join(ARQUIVO))
                .unwrap()
                .contains("Visitante")
        );
        fs::remove_dir_all(dados).unwrap();
        fs::remove_dir_all(logs).unwrap();
    }

    #[test]
    fn sem_pasta_de_dados_funciona_so_na_memoria() {
        let s = Sessoes::abrir(None, AGORA);
        s.observar(&["Fulano1".into()], AGORA);
        let online = BTreeSet::from(["fulano1".to_string()]);
        assert_eq!(s.resumo(&online, AGORA + 120, fuso())[0].minutos_semana, 2);
    }

    #[test]
    fn seguranca_nome_validado_no_comando_de_sessoes() {
        let s = Sessoes::abrir(None, AGORA);
        for ruim in maliciosas("nomesJogador") {
            if NomeJogador::novo(&ruim).is_ok() {
                continue;
            }
            assert!(
                s.do_jogador(&ruim, &BTreeSet::new(), AGORA, fuso())
                    .is_err(),
                "{ruim:?}"
            );
        }
    }
}
