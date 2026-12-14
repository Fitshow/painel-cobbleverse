//! Backups do Textile Backup: pasta configurada, listagem, origem pelo nome, espaço, comentário
//! do `backup start` e acompanhamento até terminar. Todo acesso a arquivo passa pela guarda de
//! caminhos.

use std::fs;
use std::path::{Path, PathBuf};
use std::time::SystemTime;

use serde::Serialize;

use crate::seguranca::caminho::resolver_dentro;
use crate::servidor::historico::iso8601;
use crate::servidor::metricas::{TipoMarcador, marcador_da_linha};

/// Pasta padrão do Textile Backup.
pub const PASTA_PADRAO: &str = "backup";
/// Chaves da pasta na configuração: `path` no Textile 3 e `backupDirectoryPath` nos antigos.
const CHAVES_PASTA: [&str; 2] = ["path", "backupDirectoryPath"];
/// Configuração do Textile Backup, de onde sai a pasta.
pub const ARQUIVO_CONFIG: &str = "config/textile_backup.json5";
/// Abaixo disso, a tela avisa que o disco está acabando.
pub const POUCO_ESPACO_BYTES: u64 = 10 * 1024 * 1024 * 1024;
/// Comentário do `backup start`: curto e sem caracteres que mexam no comando ou no nome do arquivo.
pub const TAMANHO_MAXIMO_COMENTARIO: usize = 32;
/// Comentário dos backups feitos antes de resetar o mundo (#63).
pub const COMENTARIO_ANTES_RESET: &str = "antes_reset";
/// Comentário que o Textile põe nos backups feitos ao desligar o servidor.
const COMENTARIO_AO_DESLIGAR: &str = "shutdown";
/// A recusa do comando chega logo; depois disso, um erro de comando é de outra coisa.
const LIMITE_RECUSA_S: u64 = 10;
/// Um backup grande pode demorar; depois disso sem resposta, vira erro.
pub const LIMITE_ESPERA_S: u64 = 30 * 60;
/// Extensões dos arquivos que o Textile gera.
pub const EXTENSOES: &[&str] = &[".tar.gz", ".tar.xz", ".tar.zst", ".tar.bz2", ".tar", ".zip"];
/// Limite de arquivos olhados na listagem.
const ENTRADAS_MAXIMAS: usize = 5_000;
const LEITURA_MAXIMA_CONFIG: u64 = 64 * 1024;

/// De onde veio o backup, pelo comentário no nome.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize)]
#[serde(rename_all = "snake_case")]
pub enum Origem {
    Automatico,
    Manual,
    AntesReset,
    AoDesligar,
}

/// Um backup da pasta (`Backup` no front).
#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Backup {
    /// Caminho dentro da pasta de backups, com `/` (ex.: `world/2026-12-10_18.00.00.zip`).
    pub arquivo: String,
    /// Data e hora do nome do arquivo (hora do PC) ou, sem data no nome, da modificação (UTC).
    pub criado_em: String,
    /// Comentário dado no `backup start`.
    pub nome: Option<String>,
    pub origem: Origem,
    pub tamanho_bytes: u64,
}

/// Espaço do disco e dos backups.
#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct EspacoBackups {
    pub livre_bytes: Option<u64>,
    pub total_bytes: Option<u64>,
    pub usado_bytes: u64,
    /// Menos de 10 GB livres.
    pub pouco_espaco: bool,
}

pub fn espaco(livre: Option<u64>, total: Option<u64>, usado: u64) -> EspacoBackups {
    EspacoBackups {
        livre_bytes: livre,
        total_bytes: total,
        usado_bytes: usado,
        pouco_espaco: livre.is_some_and(|l| l < POUCO_ESPACO_BYTES),
    }
}

/// Valor de `"chave": "texto"` num JSON5 simples (sem escapes).
fn valor_texto(conteudo: &str, chave: &str) -> Option<String> {
    for linha in conteudo.lines() {
        let linha = linha.trim();
        if linha.starts_with("//") {
            continue;
        }
        let Some(resto) = linha
            .strip_prefix(&format!("\"{chave}\""))
            .or_else(|| linha.strip_prefix(chave))
        else {
            continue;
        };
        let Some(resto) = resto.trim_start().strip_prefix(':') else {
            continue;
        };
        let resto = resto.trim_start();
        let aspas = resto.chars().next().filter(|c| *c == '"' || *c == '\'')?;
        let fim = resto[1..].find(aspas)?;
        return Some(resto[1..=fim].to_string());
    }
    None
}

/// Pasta de backups, relativa à pasta do servidor: a do Textile ou `backup`.
pub fn pasta_backups(base: &Path) -> String {
    resolver_dentro(base, ARQUIVO_CONFIG)
        .ok()
        .filter(|c| fs::metadata(c).is_ok_and(|m| m.is_file() && m.len() <= LEITURA_MAXIMA_CONFIG))
        .and_then(|c| fs::read_to_string(c).ok())
        .and_then(|texto| {
            CHAVES_PASTA
                .iter()
                .find_map(|chave| valor_texto(&texto, chave))
        })
        .map(|p| p.trim().trim_end_matches(['/', '\\']).to_string())
        .filter(|p| !p.is_empty())
        .unwrap_or_else(|| PASTA_PADRAO.to_string())
}

/// Extensão de backup do nome, se tiver.
fn extensao(nome: &str) -> Option<&'static str> {
    EXTENSOES
        .iter()
        .copied()
        .find(|e| nome.ends_with(e) && nome.len() > e.len())
}

/// `2026.12.10_18-00-00` (o padrão do Textile 3) ou `2026-12-10_18.00.00` vira
/// `2026-12-10T18:00:00`.
fn data_do_nome(texto: &str) -> Option<String> {
    let b = texto.as_bytes();
    let formato = b.len() == 19
        && [4, 7, 13, 16].iter().all(|&i| matches!(b[i], b'-' | b'.'))
        && b[10] == b'_'
        && b.iter()
            .enumerate()
            .all(|(i, c)| [4, 7, 10, 13, 16].contains(&i) || c.is_ascii_digit());
    formato.then(|| {
        format!(
            "{}-{}-{}T{}:{}:{}",
            &texto[..4],
            &texto[5..7],
            &texto[8..10],
            &texto[11..13],
            &texto[14..16],
            &texto[17..19]
        )
    })
}

/// Data e comentário do nome de um arquivo do Textile (`<data>#<comentário>.zip`).
/// `None` se não for um arquivo de backup.
pub fn ler_nome(nome: &str) -> Option<(Option<String>, Option<String>)> {
    let sem_extensao = &nome[..nome.len() - extensao(nome)?.len()];
    let (data, comentario) = match sem_extensao.split_once('#') {
        Some((d, c)) => (
            d,
            Some(c.trim()).filter(|c| !c.is_empty()).map(String::from),
        ),
        None => (sem_extensao, None),
    };
    Some((data_do_nome(data), comentario))
}

/// Origem pelo comentário: sem comentário é automático.
pub fn origem(comentario: Option<&str>) -> Origem {
    match comentario {
        None => Origem::Automatico,
        Some(c) if c.eq_ignore_ascii_case(COMENTARIO_ANTES_RESET) => Origem::AntesReset,
        Some(c) if c.eq_ignore_ascii_case(COMENTARIO_AO_DESLIGAR) => Origem::AoDesligar,
        Some(_) => Origem::Manual,
    }
}

fn backup_de(caminho: &Path, relativo: String, meta: &fs::Metadata) -> Option<Backup> {
    let nome = caminho.file_name()?.to_str()?;
    let (data, comentario) = ler_nome(nome)?;
    let criado_em =
        data.unwrap_or_else(|| iso8601(meta.modified().unwrap_or(SystemTime::UNIX_EPOCH)));
    let origem = origem(comentario.as_deref());
    Some(Backup {
        arquivo: relativo,
        criado_em,
        origem,
        // O "shutdown" é do Textile, não um nome dado por alguém.
        nome: comentario.filter(|_| origem != Origem::AoDesligar),
        tamanho_bytes: meta.len(),
    })
}

/// Backups da pasta e das subpastas de um nível (o Textile separa por mundo), do mais novo para
/// o mais antigo. Não segue links. Pasta que não existe devolve a lista vazia.
pub fn listar(base: &Path) -> Result<Vec<Backup>, String> {
    let relativa = pasta_backups(base);
    let pasta = resolver_dentro(base, &relativa)?;
    let mut lista = Vec::new();
    let mut pendentes: Vec<(PathBuf, String)> = vec![(pasta, String::new())];
    let mut vistas = 0usize;
    while let Some((atual, prefixo)) = pendentes.pop() {
        let Ok(entradas) = fs::read_dir(&atual) else {
            continue;
        };
        for entrada in entradas.flatten() {
            vistas += 1;
            if vistas > ENTRADAS_MAXIMAS {
                break;
            }
            let Ok(meta) = entrada.path().symlink_metadata() else {
                continue;
            };
            let Some(nome) = entrada.file_name().to_str().map(String::from) else {
                continue;
            };
            let relativo = format!("{prefixo}{nome}");
            if meta.is_dir() && prefixo.is_empty() && nome != "painel" {
                pendentes.push((entrada.path(), format!("{relativo}/")));
            } else if meta.is_file()
                && let Some(b) = backup_de(&entrada.path(), relativo, &meta)
            {
                lista.push(b);
            }
        }
    }
    lista.sort_by(|a, b| {
        b.criado_em
            .cmp(&a.criado_em)
            .then_with(|| a.arquivo.cmp(&b.arquivo))
    });
    Ok(lista)
}

/// Caminho de um backup para apagar.
pub fn caminho_para_apagar(base: &Path, arquivo: &str) -> Result<PathBuf, String> {
    caminho_do_backup(base, arquivo)
}

/// Caminho de um backup `.zip` para restaurar (o painel só extrai zip).
pub fn caminho_para_restaurar(base: &Path, arquivo: &str) -> Result<PathBuf, String> {
    if !arquivo.ends_with(".zip") {
        return Err("Só backups .zip podem ser restaurados pelo painel.".into());
    }
    caminho_do_backup(base, arquivo)
}

/// Caminho de um backup da lista: só arquivo de backup de verdade (não pasta nem link),
/// dentro da pasta de backups e no máximo uma subpasta abaixo.
pub fn caminho_do_backup(base: &Path, arquivo: &str) -> Result<PathBuf, String> {
    let relativa = pasta_backups(base);
    if arquivo.matches(['/', '\\']).count() > 1 || extensao(arquivo).is_none() {
        return Err("Escolha um arquivo de backup da lista.".into());
    }
    let pasta = resolver_dentro(base, &relativa)?;
    let alvo = resolver_dentro(base, &format!("{relativa}/{arquivo}"))?;
    let meta = alvo
        .symlink_metadata()
        .map_err(|_| String::from("Esse backup não existe mais."))?;
    if !meta.is_file() || alvo == pasta || !alvo.starts_with(&pasta) {
        return Err("Escolha um arquivo de backup da lista.".into());
    }
    Ok(alvo)
}

/// Comentário do `backup start`: até 32 letras, números, espaço, `_` ou `-`. Vazio vira nenhum.
pub fn validar_comentario(texto: &str) -> Result<Option<String>, String> {
    let limpo = texto.trim();
    if limpo.is_empty() {
        return Ok(None);
    }
    let ok = limpo.chars().count() <= TAMANHO_MAXIMO_COMENTARIO
        && limpo
            .chars()
            .all(|c| c.is_ascii_alphanumeric() || matches!(c, ' ' | '_' | '-'));
    if !ok {
        return Err(format!(
            "Comentário inválido: use até {TAMANHO_MAXIMO_COMENTARIO} letras sem acento, números, espaço, _ ou -."
        ));
    }
    Ok(Some(limpo.to_string()))
}

/// Comando do Textile para fazer backup agora. O comentário vai entre aspas porque o Textile só
/// aceita espaço assim; `validar_comentario` garante que não há aspas nem barras dentro dele.
pub fn comando_backup(comentario: Option<&str>) -> String {
    match comentario {
        Some(c) => format!("backup start \"{c}\""),
        None => "backup start".into(),
    }
}

/// Situação do backup pedido pelo painel.
#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase", tag = "estado")]
pub enum EstadoBackup {
    Ocioso,
    EmAndamento { desde: u64 },
    Concluido { em: u64 },
    Erro { mensagem: String },
}

/// Mensagem da linha sem o cabeçalho do log: depois do primeiro `]: ` (logger comum) ou `): `
/// (`[Backup-Thread/INFO] (textile_backup): …`).
fn mensagem(linha: &str) -> &str {
    let fim = [linha.find("]: "), linha.find("): ")]
        .into_iter()
        .flatten()
        .min();
    fim.map_or(linha, |i| &linha[i + 3..]).trim()
}

/// O servidor recusou o comando do backup (a resposta vem logo depois do envio).
fn recusa_do_comando(linha: &str) -> Option<&'static str> {
    let m = mensagem(linha).to_lowercase();
    if m.starts_with("unknown or incomplete command") {
        Some("O Textile Backup não está instalado neste servidor.")
    } else if m.starts_with("incorrect argument for command") {
        Some("O Textile Backup não aceitou o comando do backup. Tente sem comentário.")
    } else {
        None
    }
}

/// Erro do Textile que a linha indica, já em português.
pub fn erro_do_textile(linha: &str) -> Option<&'static str> {
    let m = mensagem(linha).to_lowercase();
    // O Textile assina as próprias linhas; nome de jogador não tem espaço, então não imita isso.
    let m = m.strip_prefix("[textile backup] ").unwrap_or(&m);
    if m.starts_with('<') || m.starts_with('[') || m.starts_with('*') {
        return None;
    }
    let falhou = ["went wrong", "failed", "exception", "error"]
        .iter()
        .any(|p| m.contains(p));
    (m.contains("backup") && falhou)
        .then_some("O Textile Backup não conseguiu terminar o backup. Veja o console.")
}

/// O backup em curso. Só ouve o log enquanto está em andamento.
#[derive(Debug, Clone)]
pub struct Andamento {
    estado: EstadoBackup,
}

impl Default for Andamento {
    fn default() -> Self {
        Self {
            estado: EstadoBackup::Ocioso,
        }
    }
}

impl Andamento {
    pub fn iniciar(&mut self, agora: u64) -> Result<(), String> {
        if matches!(self.estado(agora), EstadoBackup::EmAndamento { .. }) {
            return Err("Já há um backup em andamento. Espere ele terminar.".into());
        }
        self.estado = EstadoBackup::EmAndamento { desde: agora };
        Ok(())
    }

    pub fn falhar(&mut self, mensagem: String) {
        self.estado = EstadoBackup::Erro { mensagem };
    }

    pub fn ver_linha(&mut self, linha: &str, agora: u64) {
        let EstadoBackup::EmAndamento { desde } = self.estado else {
            return;
        };
        let recusa =
            recusa_do_comando(linha).filter(|_| agora.saturating_sub(desde) <= LIMITE_RECUSA_S);
        if let Some(erro) = recusa {
            self.falhar(erro.into());
        } else if marcador_da_linha(linha, agora).is_some_and(|m| m.tipo == TipoMarcador::Backup) {
            self.estado = EstadoBackup::Concluido { em: agora };
        } else if let Some(erro) = erro_do_textile(linha) {
            self.falhar(erro.into());
        }
    }

    pub fn estado(&mut self, agora: u64) -> EstadoBackup {
        if let EstadoBackup::EmAndamento { desde } = self.estado
            && agora.saturating_sub(desde) > LIMITE_ESPERA_S
        {
            self.falhar("O Textile Backup não avisou o fim do backup. Veja o console.".into());
        }
        self.estado.clone()
    }
}

#[cfg(test)]
mod testes {
    use super::*;
    use crate::servidor::maliciosas::maliciosas;

    struct Pasta(PathBuf);
    impl Pasta {
        fn nova(nome: &str) -> Self {
            let p =
                std::env::temp_dir().join(format!("painel-backups-{nome}-{}", std::process::id()));
            let _ = fs::remove_dir_all(&p);
            fs::create_dir_all(&p).unwrap();
            Self(p)
        }
        fn arquivo(&self, relativo: &str, bytes: usize) {
            let c = self.0.join(relativo);
            fs::create_dir_all(c.parent().unwrap()).unwrap();
            fs::write(c, vec![0u8; bytes]).unwrap();
        }
    }
    impl Drop for Pasta {
        fn drop(&mut self) {
            let _ = fs::remove_dir_all(&self.0);
        }
    }

    #[test]
    fn pasta_vem_da_config_do_textile() {
        let t = Pasta::nova("config");
        assert_eq!(pasta_backups(&t.0), "backup");
        t.arquivo(ARQUIVO_CONFIG, 0);
        fs::write(
            t.0.join(ARQUIVO_CONFIG),
            "{\n  // comentário\n  \"backupInterval\": 3600,\n  \"backupDirectoryPath\": \"backups/textile/\",\n}\n",
        )
        .unwrap();
        assert_eq!(pasta_backups(&t.0), "backups/textile");
        fs::write(t.0.join(ARQUIVO_CONFIG), "{ backupDirectoryPath: 'meus' }").unwrap();
        assert_eq!(pasta_backups(&t.0), "backup");
        fs::write(t.0.join(ARQUIVO_CONFIG), "backupDirectoryPath: 'meus',\n").unwrap();
        assert_eq!(pasta_backups(&t.0), "meus");
        fs::write(
            t.0.join(ARQUIVO_CONFIG),
            "{\n  \"pathAntigo\": 1,\n  // A path to the backup folder\n  \"path\": \"copias/\",\n}\n",
        )
        .unwrap();
        assert_eq!(pasta_backups(&t.0), "copias");
    }

    #[test]
    fn le_data_e_comentario_do_nome() {
        assert_eq!(
            ler_nome("2026-12-10_18.00.00.zip"),
            Some((Some("2026-12-10T18:00:00".into()), None))
        );
        assert_eq!(
            ler_nome("2026-12-10_18.00.00#antes do evento.tar.gz"),
            Some((
                Some("2026-12-10T18:00:00".into()),
                Some("antes do evento".into())
            ))
        );
        // Nome do Textile 3 no servidor.
        assert_eq!(
            ler_nome("2026.12.10_18-31-14#shutdown.zip"),
            Some((Some("2026-12-10T18:31:14".into()), Some("shutdown".into())))
        );
        assert_eq!(ler_nome("2026/12/10_18-31-14.zip"), Some((None, None)));
        assert_eq!(ler_nome("qualquer.zip"), Some((None, None)));
        assert_eq!(ler_nome("2026-12-10_18.00.00.txt"), None);
        assert_eq!(ler_nome(".zip"), None);
        assert_eq!(ler_nome("2026-13-10_18.00.0a.zip"), Some((None, None)));
    }

    #[test]
    fn origem_pelo_nome() {
        assert_eq!(origem(None), Origem::Automatico);
        assert_eq!(origem(Some("antes do evento")), Origem::Manual);
        assert_eq!(origem(Some("antes_reset")), Origem::AntesReset);
        assert_eq!(origem(Some("ANTES_RESET")), Origem::AntesReset);
        assert_eq!(origem(Some("shutdown")), Origem::AoDesligar);
        assert_eq!(
            serde_json::to_value(Origem::AntesReset).unwrap(),
            serde_json::json!("antes_reset")
        );
    }

    #[test]
    fn lista_com_arquivos_de_teste() {
        let t = Pasta::nova("lista");
        assert_eq!(listar(&t.0), Ok(vec![]));
        t.arquivo("backup/2026-12-09_06.00.00.zip", 100);
        t.arquivo(
            "backup/world/2026-12-10_18.00.00#antes do evento.tar.gz",
            300,
        );
        t.arquivo("backup/world/2026-12-10_19.00.00#antes_reset.zip", 50);
        t.arquivo("backup/notas.txt", 10);
        t.arquivo("backup/world/fundo/2026-12-11_00.00.00.zip", 10);
        t.arquivo("backup/painel/2026-12-11_01.00.00.zip", 10);
        let lista = listar(&t.0).unwrap();
        assert_eq!(
            lista.iter().map(|b| b.arquivo.as_str()).collect::<Vec<_>>(),
            [
                "world/2026-12-10_19.00.00#antes_reset.zip",
                "world/2026-12-10_18.00.00#antes do evento.tar.gz",
                "2026-12-09_06.00.00.zip",
            ]
        );
        assert_eq!(lista[1].nome.as_deref(), Some("antes do evento"));
        assert_eq!(lista[1].origem, Origem::Manual);
        assert_eq!(lista[1].tamanho_bytes, 300);
        assert_eq!(lista[0].origem, Origem::AntesReset);
        assert_eq!(lista[2].origem, Origem::Automatico);
        assert_eq!(lista[2].criado_em, "2026-12-09T06:00:00");
    }

    #[test]
    fn lista_os_nomes_do_textile_3() {
        let t = Pasta::nova("textile3");
        t.arquivo("backup/world/2026.12.10_18-31-14#shutdown.zip", 1);
        t.arquivo("backup/world/2026.12.14_13-14-30.zip", 1);
        let lista = listar(&t.0).unwrap();
        assert_eq!(lista[0].criado_em, "2026-12-14T13:14:30");
        assert_eq!(lista[0].origem, Origem::Automatico);
        assert_eq!(lista[1].criado_em, "2026-12-10T18:31:14");
        assert_eq!(lista[1].origem, Origem::AoDesligar);
        assert_eq!(lista[1].nome, None);
    }

    #[test]
    fn arquivo_sem_data_usa_a_modificacao() {
        let t = Pasta::nova("sem-data");
        t.arquivo("backup/mundo.zip", 1);
        let lista = listar(&t.0).unwrap();
        assert!(lista[0].criado_em.ends_with('Z'), "{}", lista[0].criado_em);
    }

    #[test]
    fn calculo_de_espaco() {
        let gb = 1024 * 1024 * 1024;
        assert!(espaco(Some(9 * gb), Some(100 * gb), 3 * gb).pouco_espaco);
        assert!(!espaco(Some(10 * gb), Some(100 * gb), 3 * gb).pouco_espaco);
        let sem_disco = espaco(None, None, 5);
        assert!(!sem_disco.pouco_espaco);
        assert_eq!(sem_disco.usado_bytes, 5);
        assert_eq!(
            serde_json::to_value(espaco(Some(1), Some(2), 3)).unwrap(),
            serde_json::json!({"livreBytes": 1, "totalBytes": 2, "usadoBytes": 3, "poucoEspaco": true})
        );
    }

    #[test]
    fn comando_do_backup() {
        assert_eq!(comando_backup(None), "backup start");
        assert_eq!(
            comando_backup(Some("antes do evento")),
            "backup start \"antes do evento\""
        );
    }

    #[test]
    fn acompanha_ate_terminar() {
        let mut a = Andamento::default();
        assert_eq!(a.estado(0), EstadoBackup::Ocioso);
        a.iniciar(100).unwrap();
        assert!(a.iniciar(101).is_err());
        a.ver_linha(
            "[18:00:01] [Server thread/INFO]: <Fulano1> backup done",
            101,
        );
        assert_eq!(a.estado(101), EstadoBackup::EmAndamento { desde: 100 });
        a.ver_linha(
            "[18:00:05] [Backup-Thread/INFO] (textile_backup): Done! Backup created",
            105,
        );
        assert_eq!(a.estado(106), EstadoBackup::Concluido { em: 105 });
        a.iniciar(200).unwrap();
        a.ver_linha(
            "[18:10:00] [Backup-Thread/ERROR] (textile_backup): Something went wrong while creating backup!",
            201,
        );
        assert!(matches!(a.estado(202), EstadoBackup::Erro { .. }));
        a.iniciar(300).unwrap();
        a.ver_linha(
            "[1] [Server thread/INFO]: Unknown or incomplete command, see below for error",
            301,
        );
        assert!(
            matches!(a.estado(301), EstadoBackup::Erro { mensagem } if mensagem.contains("não está instalado"))
        );
        a.iniciar(400).unwrap();
        assert!(matches!(
            a.estado(400 + LIMITE_ESPERA_S + 1),
            EstadoBackup::Erro { .. }
        ));
        a.ver_linha("[1] (textile_backup): Done! Backup created", 5000);
        assert!(matches!(a.estado(5000), EstadoBackup::Erro { .. }));
    }

    #[test]
    fn recusa_e_erro_do_textile_encerram_o_backup() {
        let recusa = "[13:07:07] [Server thread/INFO]: Incorrect argument for command";
        let mut a = Andamento::default();
        a.iniciar(100).unwrap();
        a.ver_linha(recusa, 101);
        assert!(
            matches!(a.estado(101), EstadoBackup::Erro { mensagem } if mensagem.contains("não aceitou"))
        );
        // Tempo depois, a recusa é de outro comando digitado no console.
        a.iniciar(200).unwrap();
        a.ver_linha(recusa, 200 + LIMITE_RECUSA_S + 1);
        assert_eq!(a.estado(220), EstadoBackup::EmAndamento { desde: 200 });
        a.ver_linha(
            "[1] [pool-10-thread-1/ERROR]: [Textile Backup] An exception occurred when trying to create new backup file!",
            221,
        );
        assert!(matches!(a.estado(221), EstadoBackup::Erro { .. }));
    }

    #[test]
    fn chat_nao_derruba_o_backup() {
        let mut a = Andamento::default();
        a.iniciar(1).unwrap();
        for linha in [
            "[1] [Server thread/INFO]: <Fulano1> backup failed lol",
            "[1] [Server thread/INFO]: [Fulano1] backup error",
            "[1] [Server thread/INFO]: * Fulano1 backup exception",
        ] {
            a.ver_linha(linha, 2);
            assert_eq!(
                a.estado(2),
                EstadoBackup::EmAndamento { desde: 1 },
                "{linha}"
            );
        }
    }

    #[test]
    fn seguranca_comentario_validado() {
        assert_eq!(validar_comentario("  "), Ok(None));
        assert_eq!(
            validar_comentario(" antes do evento "),
            Ok(Some("antes do evento".into()))
        );
        assert_eq!(
            validar_comentario("ABC_123-x"),
            Ok(Some("ABC_123-x".into()))
        );
        for texto in [
            "a".repeat(33),
            "#oi".into(),
            "evento; stop".into(),
            "evento\nstop".into(),
            "çã".into(),
            "../x".into(),
            "a/b".into(),
            "{CustomName:'x'}".into(),
        ] {
            assert!(validar_comentario(&texto).is_err(), "{texto:?}");
        }
        for texto in maliciosas("comandos")
            .into_iter()
            .chain(maliciosas("textoServidor"))
        {
            // Só espaço vira "sem comentário"; o resto é recusado. Nunca vira comentário.
            assert!(
                !matches!(validar_comentario(&texto), Ok(Some(_))),
                "{texto:?}"
            );
        }
    }

    #[test]
    fn seguranca_apaga_so_arquivos_da_pasta_de_backups() {
        let t = Pasta::nova("apagar");
        t.arquivo("backup/2026-12-09_06.00.00.zip", 1);
        t.arquivo("backup/world/2026-12-10_18.00.00.zip", 1);
        t.arquivo("backup/world/fundo/2026-12-11_00.00.00.zip", 1);
        t.arquivo("world/level.zip", 1);
        t.arquivo("server.properties", 1);
        t.arquivo("backup/pasta.zip/dentro.txt", 1);
        assert!(caminho_para_apagar(&t.0, "2026-12-09_06.00.00.zip").is_ok());
        assert!(caminho_para_apagar(&t.0, "world/2026-12-10_18.00.00.zip").is_ok());
        for arquivo in [
            "../world/level.zip",
            "../server.properties",
            "world/fundo/2026-12-11_00.00.00.zip",
            "pasta.zip",
            "nao-existe.zip",
            "notas.txt",
            "",
            "/etc/passwd.zip",
            "C:\\Windows\\x.zip",
            "..\\server.properties",
        ] {
            assert!(caminho_para_apagar(&t.0, arquivo).is_err(), "{arquivo}");
        }
        for arquivo in maliciosas("caminhos")
            .into_iter()
            .chain(maliciosas("entradasZip"))
        {
            assert!(caminho_para_apagar(&t.0, &arquivo).is_err(), "{arquivo}");
        }
    }

    #[cfg(unix)]
    #[test]
    fn seguranca_nao_apaga_link_nem_segue_link_para_fora() {
        let t = Pasta::nova("link");
        let fora = Pasta::nova("link-fora");
        fora.arquivo("importante.zip", 1);
        t.arquivo("backup/ok.zip", 1);
        std::os::unix::fs::symlink(fora.0.join("importante.zip"), t.0.join("backup/atalho.zip"))
            .unwrap();
        std::os::unix::fs::symlink(&fora.0, t.0.join("backup/mundo")).unwrap();
        assert!(caminho_para_apagar(&t.0, "atalho.zip").is_err());
        assert!(caminho_para_apagar(&t.0, "mundo/importante.zip").is_err());
        let lista = listar(&t.0).unwrap();
        assert_eq!(lista.len(), 1);
        assert!(fora.0.join("importante.zip").exists());
    }

    #[test]
    fn seguranca_pasta_do_textile_fora_do_servidor_e_recusada() {
        let t = Pasta::nova("fora");
        t.arquivo(ARQUIVO_CONFIG, 0);
        fs::write(
            t.0.join(ARQUIVO_CONFIG),
            "\"backupDirectoryPath\": \"../../outro\"",
        )
        .unwrap();
        assert!(listar(&t.0).is_err());
        assert!(caminho_para_apagar(&t.0, "x.zip").is_err());
    }
}
