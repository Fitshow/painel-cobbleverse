//! Comandos dos backups do Textile Backup: listar, espaço, fazer agora (e acompanhar), apagar e
//! abrir a pasta.

use std::fs;
use std::path::{Path, PathBuf};
use std::sync::{Arc, Mutex, MutexGuard};
use std::time::{Duration, SystemTime, UNIX_EPOCH};

use tauri::{AppHandle, Emitter, State};

use crate::comandos::config::{arquivo, obter_em};
use crate::comandos::console::enviar_com;
use crate::comandos::historico::registrar;
use crate::comandos::inicio::disco;
use crate::comandos::servidor::mundo_e_porta;
use crate::comandos::sistema;
use crate::seguranca::caminho::resolver_dentro;
use crate::seguranca::nivel;
use crate::servidor::backups::{
    self, Andamento, Backup, EspacoBackups, EstadoBackup, caminho_para_apagar,
    caminho_para_restaurar, comando_backup, pasta_backups, validar_comentario,
};
use crate::servidor::comando::Comando;
use crate::servidor::copia::gravar_com_copia;
use crate::servidor::processo::{Gerenciador, ja_rodando};
use crate::servidor::restaurar::{self, Progresso, Restaurado};
use crate::servidor::resumo::tamanho_pasta;
use crate::servidor::textile::{self, ConfigTextile};

/// Tamanho máximo do arquivo de configuração do Textile lido pelo painel.
const LEITURA_MAXIMA_CONFIG: u64 = 64 * 1024;
/// Aviso devolvido depois de gravar a configuração.
pub const AVISO_PROXIMO_INICIO: &str =
    "Configuração do Textile Backup salva. Vale a partir do próximo início do servidor.";

/// Quanto esperar a primeira resposta do `backup start`.
const ESPERA_INICIO: Duration = Duration::from_secs(2);

/// Backup pedido pelo painel, compartilhado entre o comando e o ouvinte do log.
#[derive(Default)]
pub struct BackupManual(Mutex<Andamento>);

fn agora() -> u64 {
    SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .map_or(0, |d| d.as_secs())
}

impl BackupManual {
    fn travar(&self) -> MutexGuard<'_, Andamento> {
        self.0.lock().unwrap_or_else(|e| e.into_inner())
    }

    /// Recebe cada linha do log (ligado no `setup`).
    pub fn ver_linha(&self, linha: &str) {
        self.travar().ver_linha(linha, agora());
    }

    pub fn estado(&self) -> EstadoBackup {
        self.travar().estado(agora())
    }
}

/// Pasta do servidor da configuração.
pub fn base(app: &AppHandle) -> Result<PathBuf, String> {
    let config = obter_em(&arquivo(app)?);
    if config.pasta_servidor.trim().is_empty() {
        return Err("Configure a pasta do servidor primeiro.".into());
    }
    Ok(PathBuf::from(config.pasta_servidor))
}

/// Espaço do disco e dos backups da pasta do servidor.
pub fn medir_espaco(base: &Path) -> EspacoBackups {
    let usado = tamanho_pasta(base, &pasta_backups(base)).unwrap_or(0);
    let (livre, total) = disco(base).unzip();
    backups::espaco(livre, total, usado)
}

/// Valida o comentário e envia `backup start`; o fim chega pelo log.
pub fn iniciar(
    andamento: &BackupManual,
    gerenciador: &Gerenciador,
    pasta: Option<&Path>,
    comentario: &str,
) -> Result<EstadoBackup, String> {
    let comentario = validar_comentario(comentario)?;
    let comando = Comando::livre(&comando_backup(comentario.as_deref()))?;
    andamento.travar().iniciar(agora())?;
    if let Err(erro) = enviar_com(gerenciador, &comando, pasta, ESPERA_INICIO) {
        andamento.travar().falhar(erro.clone());
        return Err(erro);
    }
    Ok(andamento.estado())
}

/// Apaga um backup da pasta de backups.
pub fn apagar(base: &Path, arquivo: &str) -> Result<(), String> {
    let caminho = caminho_para_apagar(base, arquivo)?;
    fs::remove_file(caminho).map_err(|_| "Não foi possível apagar o backup.".into())
}

/// Conteúdo atual da configuração do Textile (vazio se ainda não existe).
fn ler_config_textile(base: &Path) -> Result<String, String> {
    let caminho = resolver_dentro(base, backups::ARQUIVO_CONFIG)?;
    match fs::metadata(&caminho) {
        Err(_) => Ok(String::new()),
        Ok(meta) if !meta.is_file() || meta.len() > LEITURA_MAXIMA_CONFIG => {
            Err("O arquivo de configuração do Textile Backup não pôde ser lido.".into())
        }
        Ok(_) => fs::read_to_string(&caminho)
            .map_err(|_| "O arquivo de configuração do Textile Backup não pôde ser lido.".into()),
    }
}

/// Configuração do Textile da pasta do servidor (padrões do Textile no que faltar).
pub fn obter_textile(base: &Path) -> Result<ConfigTextile, String> {
    Ok(textile::ler(&ler_config_textile(base)?))
}

/// Grava os quatro valores, com cópia antes, mantendo o resto do arquivo.
pub fn salvar_textile(base: &Path, config: &ConfigTextile) -> Result<String, String> {
    let novo = textile::aplicar(&ler_config_textile(base)?, config)?;
    gravar_com_copia(
        base,
        backups::ARQUIVO_CONFIG,
        novo.as_bytes(),
        SystemTime::now(),
    )?;
    Ok(AVISO_PROXIMO_INICIO.into())
}

/// Restaura um backup no lugar do mundo, só com o servidor desligado (inclusive fora do painel).
pub fn restaurar_backup_em(
    base: &Path,
    gerenciador: &Gerenciador,
    arquivo: &str,
    progresso: impl FnMut(Progresso),
) -> Result<Restaurado, String> {
    let zip = caminho_para_restaurar(base, arquivo)?;
    let (mundo, porta) = mundo_e_porta(base);
    if gerenciador.tem_processo() || ja_rodando(base, &mundo, porta) {
        return Err("Desligue o servidor antes de restaurar um backup.".into());
    }
    restaurar::restaurar(base, &mundo, &zip, SystemTime::now(), progresso)
}

/// Backups do Textile, do mais novo para o mais antigo.
#[tauri::command]
pub fn listar_backups(app: AppHandle) -> Result<Vec<Backup>, String> {
    nivel::exigir("listar_backups")?;
    backups::listar(&base(&app)?)
}

/// Espaço livre e total do disco e quanto os backups ocupam (aviso abaixo de 10 GB).
#[tauri::command]
pub fn espaco_backups(app: AppHandle) -> Result<EspacoBackups, String> {
    nivel::exigir("espaco_backups")?;
    Ok(medir_espaco(&base(&app)?))
}

/// Faz um backup agora (`backup start [comentário]`); acompanhe por `estado_backup`.
#[tauri::command]
pub async fn fazer_backup(
    app: AppHandle,
    andamento: State<'_, Arc<BackupManual>>,
    gerenciador: State<'_, Arc<Gerenciador>>,
    comentario: Option<String>,
) -> Result<EstadoBackup, String> {
    nivel::exigir("fazer_backup")?;
    let comentario = comentario.unwrap_or_default();
    let pasta = base(&app).ok();
    let andamento = Arc::clone(&andamento);
    let gerenciador = Arc::clone(&gerenciador);
    let texto = comentario.clone();
    let resultado = tauri::async_runtime::spawn_blocking(move || {
        iniciar(&andamento, &gerenciador, pasta.as_deref(), &texto)
    })
    .await
    .unwrap_or_else(|_| Err("Não foi possível iniciar o backup.".into()));
    registrar("fazer_backup", &resultado, comentario.trim());
    resultado
}

/// Situação do backup pedido pelo painel.
#[tauri::command]
pub fn estado_backup(andamento: State<'_, Arc<BackupManual>>) -> Result<EstadoBackup, String> {
    nivel::exigir("estado_backup")?;
    Ok(andamento.estado())
}

/// Apaga um backup (nível A). Só arquivo de backup dentro da pasta de backups.
#[tauri::command]
pub fn apagar_backup(app: AppHandle, arquivo: String) -> Result<(), String> {
    nivel::exigir("apagar_backup")?;
    let resultado = base(&app).and_then(|b| apagar(&b, &arquivo));
    registrar("apagar_backup", &resultado, &arquivo);
    resultado
}

/// Intervalo, quantos manter, backup ao desligar e pular sem jogadores.
#[tauri::command]
pub fn obter_config_textile(app: AppHandle) -> Result<ConfigTextile, String> {
    nivel::exigir("obter_config_textile")?;
    obter_textile(&base(&app)?)
}

/// Grava a configuração do Textile (nível A); vale no próximo início do servidor.
#[tauri::command]
pub fn salvar_config_textile(app: AppHandle, config: ConfigTextile) -> Result<String, String> {
    nivel::exigir("salvar_config_textile")?;
    let resultado = base(&app).and_then(|b| salvar_textile(&b, &config));
    let detalhe = format!(
        "a cada {} h, manter {}",
        config.intervalo_s / 3600,
        config.manter
    );
    registrar("salvar_config_textile", &resultado, &detalhe);
    resultado
}

/// Restaura um backup .zip (nível A). Emite `backup://restauracao` com o progresso.
#[tauri::command]
pub async fn restaurar_backup(
    app: AppHandle,
    gerenciador: State<'_, Arc<Gerenciador>>,
    arquivo: String,
) -> Result<Restaurado, String> {
    nivel::exigir("restaurar_backup")?;
    let gerenciador = Arc::clone(&gerenciador);
    let nome = arquivo.clone();
    let emissor = app.clone();
    let resultado = tauri::async_runtime::spawn_blocking(move || {
        let base = base(&emissor)?;
        restaurar_backup_em(&base, &gerenciador, &nome, |p| {
            let _ = emissor.emit("backup://restauracao", p);
        })
    })
    .await
    .unwrap_or_else(|_| Err("Não foi possível restaurar o backup.".into()));
    registrar("restaurar_backup", &resultado, &arquivo);
    resultado
}

/// Abre a pasta de backups no Explorador.
#[tauri::command]
pub fn abrir_pasta_backups(app: AppHandle) -> Result<(), String> {
    nivel::exigir("abrir_pasta_backups")?;
    let base = base(&app)?;
    let pasta = resolver_dentro(&base, &pasta_backups(&base))?;
    if !pasta.is_dir() {
        return Err("A pasta de backups ainda não existe. Ela aparece no primeiro backup.".into());
    }
    sistema::abrir(pasta.as_os_str())
}

#[cfg(test)]
mod testes {
    use super::*;
    use crate::servidor::processo::{Estado, Ouvinte};

    struct Mudo;
    impl Ouvinte for Mudo {
        fn estado(&self, _: Estado) {}
    }

    fn pasta_teste(nome: &str) -> PathBuf {
        let p =
            std::env::temp_dir().join(format!("painel-cmd-backups-{nome}-{}", std::process::id()));
        let _ = fs::remove_dir_all(&p);
        fs::create_dir_all(&p).unwrap();
        p
    }

    #[test]
    fn comentario_invalido_nao_comeca() {
        let a = BackupManual::default();
        let g = Gerenciador::novo(Box::new(Mudo));
        assert!(
            iniciar(&a, &g, None, "evento; stop")
                .unwrap_err()
                .contains("Comentário")
        );
        assert_eq!(a.estado(), EstadoBackup::Ocioso);
    }

    #[test]
    fn sem_servidor_nem_rcon_vira_erro() {
        let a = BackupManual::default();
        let g = Gerenciador::novo(Box::new(Mudo));
        assert!(iniciar(&a, &g, None, "").is_err());
        assert!(matches!(a.estado(), EstadoBackup::Erro { .. }));
    }

    #[test]
    fn apaga_e_mede() {
        let base = pasta_teste("apagar");
        fs::create_dir_all(base.join("backup")).unwrap();
        fs::write(base.join("backup/2026-12-10_18.00.00.zip"), [0u8; 64]).unwrap();
        fs::write(base.join("server.properties"), "motd=x").unwrap();
        let espaco = medir_espaco(&base);
        assert_eq!(espaco.usado_bytes, 64);
        apagar(&base, "2026-12-10_18.00.00.zip").unwrap();
        assert!(!base.join("backup/2026-12-10_18.00.00.zip").exists());
        assert!(apagar(&base, "../server.properties").is_err());
        assert!(base.join("server.properties").exists());
        fs::remove_dir_all(base).unwrap();
    }

    #[test]
    fn le_e_grava_a_config_do_textile_com_copia() {
        let base = pasta_teste("textile");
        assert_eq!(obter_textile(&base), Ok(ConfigTextile::default()));
        let nova = ConfigTextile {
            intervalo_s: 43_200,
            manter: 7,
            backup_ao_desligar: false,
            pular_sem_jogadores: true,
        };
        assert_eq!(
            salvar_textile(&base, &nova).as_deref(),
            Ok(AVISO_PROXIMO_INICIO)
        );
        assert_eq!(obter_textile(&base), Ok(nova));
        // Segunda gravação guarda o arquivo anterior em backups/painel.
        let outra = ConfigTextile { manter: 8, ..nova };
        salvar_textile(&base, &outra).unwrap();
        assert_eq!(obter_textile(&base).unwrap().manter, 8);
        assert!(base.join("backups/painel").is_dir());
        let ruim = ConfigTextile {
            intervalo_s: 60,
            ..nova
        };
        assert!(salvar_textile(&base, &ruim).is_err());
        assert_eq!(obter_textile(&base).unwrap().manter, 8);
        fs::remove_dir_all(base).unwrap();
    }

    #[test]
    fn config_do_textile_no_limite_e_lida_e_um_byte_a_mais_nao() {
        let base = pasta_teste("textile-limite");
        let nova = ConfigTextile {
            manter: 9,
            ..ConfigTextile::default()
        };
        salvar_textile(&base, &nova).unwrap();
        let caminho = base.join(backups::ARQUIVO_CONFIG);
        let mut texto = fs::read_to_string(&caminho).unwrap();
        texto.push_str(&"\n".repeat(64 * 1024 - texto.len()));
        fs::write(&caminho, &texto).unwrap();
        assert_eq!(obter_textile(&base), Ok(nova));
        fs::write(&caminho, format!("{texto}\n")).unwrap();
        assert!(obter_textile(&base).is_err());
        fs::remove_dir_all(base).unwrap();
    }

    fn zip_de_mundo() -> Vec<u8> {
        use std::io::{Cursor, Write};
        let mut z = zip::ZipWriter::new(Cursor::new(Vec::new()));
        z.start_file("level.dat", zip::write::SimpleFileOptions::default())
            .unwrap();
        z.write_all(b"restaurado").unwrap();
        z.finish().unwrap().into_inner()
    }

    #[test]
    fn restaura_com_servidor_desligado() {
        let base = pasta_teste("restaurar");
        fs::write(
            base.join("server.properties"),
            "server-port=0\nlevel-name=world\n",
        )
        .unwrap();
        fs::create_dir_all(base.join("world")).unwrap();
        fs::write(base.join("world/level.dat"), "antigo").unwrap();
        fs::create_dir_all(base.join("backup")).unwrap();
        fs::write(base.join("backup/2026-12-10_18.00.00.zip"), zip_de_mundo()).unwrap();
        let g = Gerenciador::novo(Box::new(Mudo));
        let mut avisos = 0;
        let r = restaurar_backup_em(&base, &g, "2026-12-10_18.00.00.zip", |_| avisos += 1).unwrap();
        assert!(avisos >= 2);
        assert_eq!(
            fs::read_to_string(base.join("world/level.dat")).unwrap(),
            "restaurado"
        );
        let anterior = r.mundo_anterior.unwrap();
        assert_eq!(
            fs::read_to_string(base.join(anterior).join("level.dat")).unwrap(),
            "antigo"
        );
        fs::remove_dir_all(base).unwrap();
    }

    #[test]
    fn seguranca_recusa_com_servidor_ligado_fora_do_painel() {
        let base = pasta_teste("restaurar-ligado");
        let ouvindo = std::net::TcpListener::bind("127.0.0.1:0").unwrap();
        let porta = ouvindo.local_addr().unwrap().port();
        fs::write(
            base.join("server.properties"),
            format!("server-port={porta}\nlevel-name=world\n"),
        )
        .unwrap();
        fs::create_dir_all(base.join("world")).unwrap();
        fs::write(base.join("world/level.dat"), "antigo").unwrap();
        fs::create_dir_all(base.join("backup")).unwrap();
        fs::write(base.join("backup/b.zip"), zip_de_mundo()).unwrap();
        let g = Gerenciador::novo(Box::new(Mudo));
        let erro = restaurar_backup_em(&base, &g, "b.zip", |_| {}).unwrap_err();
        assert!(erro.contains("Desligue o servidor"), "{erro}");
        assert_eq!(
            fs::read_to_string(base.join("world/level.dat")).unwrap(),
            "antigo"
        );
        drop(ouvindo);
        fs::remove_dir_all(base).unwrap();
    }

    #[test]
    fn seguranca_so_restaura_zip_da_pasta_de_backups() {
        let base = pasta_teste("restaurar-caminho");
        fs::write(base.join("server.properties"), "server-port=0\n").unwrap();
        fs::create_dir_all(base.join("backup")).unwrap();
        fs::write(base.join("backup/a.tar.gz"), b"x").unwrap();
        fs::write(base.join("fora.zip"), zip_de_mundo()).unwrap();
        let g = Gerenciador::novo(Box::new(Mudo));
        for arquivo in ["a.tar.gz", "../fora.zip", "/etc/x.zip", "nao-existe.zip"] {
            assert!(
                restaurar_backup_em(&base, &g, arquivo, |_| {}).is_err(),
                "{arquivo}"
            );
        }
        fs::remove_dir_all(base).unwrap();
    }

    #[cfg(unix)]
    #[test]
    fn seguranca_recusa_com_servidor_ligado_pelo_painel() {
        use std::os::unix::fs::PermissionsExt;
        let base = pasta_teste("restaurar-painel");
        let script = base.join("java-falso");
        fs::write(
            &script,
            "#!/bin/sh\nwhile read l; do [ \"$l\" = stop ] && exit 0; done\n",
        )
        .unwrap();
        fs::set_permissions(&script, fs::Permissions::from_mode(0o755)).unwrap();
        for _ in 0..100 {
            if std::process::Command::new(&script)
                .stdin(std::process::Stdio::null())
                .status()
                .is_ok()
            {
                break;
            }
            std::thread::sleep(Duration::from_millis(20));
        }
        fs::write(base.join("server.properties"), "server-port=0\n").unwrap();
        fs::create_dir_all(base.join("backup")).unwrap();
        fs::write(base.join("backup/b.zip"), zip_de_mundo()).unwrap();
        let g = Gerenciador::novo(Box::new(Mudo));
        g.iniciar(&script, &[], &base, false).unwrap();
        assert!(
            restaurar_backup_em(&base, &g, "b.zip", |_| {})
                .unwrap_err()
                .contains("Desligue")
        );
        assert_eq!(g.parar(Duration::from_secs(5)), Ok(true));
        fs::remove_dir_all(base).unwrap();
    }

    #[cfg(unix)]
    #[test]
    fn faz_backup_com_servidor_falso_e_acompanha_ate_terminar() {
        use std::os::unix::fs::PermissionsExt;
        use std::process::{Command, Stdio};
        use std::thread;

        struct Repassa(Arc<BackupManual>);
        impl Ouvinte for Repassa {
            fn estado(&self, _: Estado) {}
            fn linha(&self, l: &str) {
                self.0.ver_linha(l);
            }
        }

        let pasta = pasta_teste("falso");
        let script = pasta.join("java-falso");
        fs::write(
            &script,
            "#!/bin/sh\necho '[20:10:00] [Server thread/INFO]: Done (1s)! For help, type \"help\"'\nwhile read l; do\n  [ \"$l\" = stop ] && exit 0\n  echo \"[20:12:00] [Server thread/INFO]: recebido: $l\"\n  echo '[20:12:01] [Backup-Thread/INFO] (textile_backup): Starting backup'\n  echo '[20:12:03] [Backup-Thread/INFO] (textile_backup): Done! Backup created'\ndone\n",
        )
        .unwrap();
        fs::set_permissions(&script, fs::Permissions::from_mode(0o755)).unwrap();
        for _ in 0..100 {
            let ok = Command::new(&script)
                .stdin(Stdio::null())
                .stdout(Stdio::null())
                .status()
                .is_ok();
            if ok {
                break;
            }
            thread::sleep(Duration::from_millis(20));
        }
        let a = Arc::new(BackupManual::default());
        let g = Gerenciador::novo(Box::new(Repassa(Arc::clone(&a))));
        g.iniciar(&script, &[], &pasta, false).unwrap();
        assert!(g.aguardar_fora_de(Estado::Iniciando, Duration::from_secs(5)));

        iniciar(&a, &g, Some(&pasta), " antes do evento ").unwrap();
        let limite = std::time::Instant::now() + Duration::from_secs(5);
        while matches!(a.estado(), EstadoBackup::EmAndamento { .. })
            && std::time::Instant::now() < limite
        {
            thread::sleep(Duration::from_millis(20));
        }
        assert!(matches!(a.estado(), EstadoBackup::Concluido { .. }));
        assert_eq!(g.parar(Duration::from_secs(5)), Ok(true));
        fs::remove_dir_all(&pasta).unwrap();
    }
}
