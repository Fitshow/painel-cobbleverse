//! Comandos do Chunky: `chunky_iniciar` (O), `chunky_acao` (O) e `estado_chunky` (V).

use std::path::PathBuf;
use std::sync::{Arc, Mutex, MutexGuard};
use std::time::Duration;

use tauri::{AppHandle, State};

use crate::comandos::config::{arquivo, obter_em};
use crate::comandos::console::enviar_com;
use crate::comandos::historico::registrar;
use crate::seguranca::nivel;
use crate::servidor::chunky::{
    AcaoChunky, Centro, ProgressoChunky, SituacaoChunky, comandos_acao, comandos_iniciar, ler_linha,
};
use crate::servidor::comando::Comando;
use crate::servidor::processo::Gerenciador;

/// Quanto esperar a resposta de cada comando do Chunky.
const ESPERA: Duration = Duration::from_secs(2);

/// Último progresso do Chunky lido do log.
#[derive(Default)]
pub struct EstadoChunky(Mutex<ProgressoChunky>);

impl EstadoChunky {
    fn travar(&self) -> MutexGuard<'_, ProgressoChunky> {
        self.0.lock().unwrap_or_else(|e| e.into_inner())
    }

    /// Recebe cada linha do log (ligado no `setup`).
    pub fn ver_linha(&self, linha: &str) {
        if let Some(novo) = ler_linha(linha) {
            let mut atual = self.travar();
            // "paused/cancelled" não trazem números: mantém os da última linha.
            if novo.chunks == 0 && novo.situacao != SituacaoChunky::Rodando {
                atual.situacao = novo.situacao;
            } else {
                *atual = novo;
            }
        }
    }

    pub fn atual(&self) -> ProgressoChunky {
        self.travar().clone()
    }
}

fn pasta(app: &AppHandle) -> Option<PathBuf> {
    arquivo(app)
        .ok()
        .map(|a| obter_em(&a).pasta_servidor)
        .filter(|p| !p.trim().is_empty())
        .map(PathBuf::from)
}

/// Envia os comandos em ordem; para no primeiro que falhar.
pub fn enviar_todos(
    gerenciador: &Gerenciador,
    comandos: &[Comando],
    pasta: Option<&std::path::Path>,
) -> Result<(), String> {
    for comando in comandos {
        enviar_com(gerenciador, comando, pasta, ESPERA)?;
    }
    Ok(())
}

/// Configura centro e raio e inicia a pré-geração do Overworld.
#[tauri::command]
pub async fn chunky_iniciar(
    app: AppHandle,
    estado: State<'_, Arc<EstadoChunky>>,
    gerenciador: State<'_, Arc<Gerenciador>>,
    centro: Centro,
    raio: u32,
) -> Result<ProgressoChunky, String> {
    nivel::exigir("chunky_iniciar")?;
    let detalhe = format!("raio {raio}");
    let gerenciador = Arc::clone(&gerenciador);
    let resultado = tauri::async_runtime::spawn_blocking(move || {
        let comandos = comandos_iniciar(&centro, raio)?;
        enviar_todos(&gerenciador, &comandos, pasta(&app).as_deref())
    })
    .await
    .unwrap_or_else(|_| Err("Não foi possível iniciar o Chunky.".into()));
    registrar::<()>("chunky_iniciar", &resultado, &detalhe);
    resultado.map(|()| estado.atual())
}

/// Pausa, continua ou cancela a pré-geração.
#[tauri::command]
pub async fn chunky_acao(
    app: AppHandle,
    estado: State<'_, Arc<EstadoChunky>>,
    gerenciador: State<'_, Arc<Gerenciador>>,
    acao: AcaoChunky,
) -> Result<ProgressoChunky, String> {
    nivel::exigir("chunky_acao")?;
    let gerenciador = Arc::clone(&gerenciador);
    let resultado = tauri::async_runtime::spawn_blocking(move || {
        enviar_todos(&gerenciador, &comandos_acao(acao)?, pasta(&app).as_deref())
    })
    .await
    .unwrap_or_else(|_| Err("Não foi possível falar com o Chunky.".into()));
    let detalhe = format!("{acao:?}").to_lowercase();
    registrar::<()>("chunky_acao", &resultado, &detalhe);
    resultado.map(|()| estado.atual())
}

/// Último progresso do Chunky: chunks, porcentagem, velocidade e tempo restante.
#[tauri::command]
pub fn estado_chunky(estado: State<'_, Arc<EstadoChunky>>) -> Result<ProgressoChunky, String> {
    nivel::exigir("estado_chunky")?;
    Ok(estado.atual())
}

#[cfg(test)]
mod testes {
    use super::*;
    use crate::servidor::processo::{Estado, Ouvinte};

    struct Mudo;
    impl Ouvinte for Mudo {
        fn estado(&self, _: Estado) {}
    }

    #[test]
    fn acompanha_o_progresso_pelo_log() {
        let e = EstadoChunky::default();
        assert_eq!(e.atual().situacao, SituacaoChunky::Ocioso);
        e.ver_linha("[1] [Chunky/INFO]: [Chunky] Task running for minecraft:overworld. Processed: 500 chunks (5.00%), ETA: 0:10:00, Rate: 50.0 cps, Current: 1, 2");
        e.ver_linha("[1] [Server thread/INFO]: <Fulano1> oi");
        assert_eq!(e.atual().chunks, 500);
        e.ver_linha("[1] [Server thread/INFO]: [Chunky] Task paused for minecraft:overworld.");
        let pausado = e.atual();
        assert_eq!(pausado.situacao, SituacaoChunky::Pausado);
        assert_eq!(pausado.chunks, 500);
        e.ver_linha("[1] [Chunky/INFO]: [Chunky] Task finished for minecraft:overworld. Processed: 10000 chunks (100.00%), Total time: 0:20:00");
        let concluido = e.atual();
        assert_eq!(concluido.situacao, SituacaoChunky::Concluido);
        assert_eq!(concluido.chunks, 10000, "a linha final traz os números");
    }

    #[test]
    fn sem_servidor_nem_rcon_nao_envia() {
        let g = Gerenciador::novo(Box::new(Mudo));
        let comandos = comandos_iniciar(&Centro::Spawn, 100).unwrap();
        assert!(enviar_todos(&g, &comandos, None).is_err());
    }

    #[cfg(unix)]
    #[test]
    fn envia_os_comandos_em_ordem_ao_servidor_falso() {
        use std::fs;
        use std::os::unix::fs::PermissionsExt;
        use std::process::{Command, Stdio};

        let pasta = std::env::temp_dir().join(format!("painel-chunky-{}", std::process::id()));
        let _ = fs::remove_dir_all(&pasta);
        fs::create_dir_all(&pasta).unwrap();
        let recebidos = pasta.join("recebidos.txt");
        let script = pasta.join("java-falso");
        fs::write(
            &script,
            format!(
                "#!/bin/sh\necho '[20:10:00] [Server thread/INFO]: Done (1s)! For help, type \"help\"'\nwhile read l; do\n  [ \"$l\" = stop ] && exit 0\n  echo \"$l\" >> '{}'\n  echo \"[20:12:00] [Server thread/INFO]: ok\"\ndone\n",
                recebidos.display()
            ),
        )
        .unwrap();
        fs::set_permissions(&script, fs::Permissions::from_mode(0o755)).unwrap();
        for _ in 0..100 {
            if Command::new(&script)
                .stdin(Stdio::null())
                .stdout(Stdio::null())
                .status()
                .is_ok()
            {
                break;
            }
            std::thread::sleep(Duration::from_millis(20));
        }
        let g = Gerenciador::novo(Box::new(Mudo));
        g.iniciar(&script, &[], &pasta, false).unwrap();
        assert!(g.aguardar_fora_de(Estado::Iniciando, Duration::from_secs(5)));
        let comandos = comandos_iniciar(&Centro::Coordenadas { x: 10, z: -20 }, 2000).unwrap();
        enviar_todos(&g, &comandos, Some(&pasta)).unwrap();
        enviar_todos(
            &g,
            &comandos_acao(AcaoChunky::Cancelar).unwrap(),
            Some(&pasta),
        )
        .unwrap();
        assert_eq!(g.parar(Duration::from_secs(5)), Ok(true));
        assert_eq!(
            fs::read_to_string(&recebidos).unwrap(),
            "chunky world minecraft:overworld\nchunky center 10 -20\nchunky radius 2000\nchunky start\nchunky cancel\nchunky confirm\n"
        );
        fs::remove_dir_all(&pasta).unwrap();
    }
}
