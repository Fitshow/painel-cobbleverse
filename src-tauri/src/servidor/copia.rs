//! Cópia antes de alterar e gravação atômica dos arquivos do servidor (RNF-05, R10).
//!
//! Toda gravação de config, datapack ou mod passa por [`gravar_com_copia`]: o arquivo atual é
//! copiado para `backups/painel/<data-hora>/<caminho relativo>` e o novo conteúdo é gravado
//! num arquivo temporário na mesma pasta e só então renomeado por cima, para que uma queda de
//! energia no meio nunca deixe o arquivo pela metade. Todos os caminhos passam pela guarda.
#![cfg_attr(
    not(test),
    expect(
        dead_code,
        reason = "as gravações de configs, datapacks e mods entram nas telas da Fase 3 (#55, #56, #65)"
    )
)]

use std::fs::{self, File};
use std::io::Write;
use std::path::{Path, PathBuf};
use std::time::{Duration, SystemTime, UNIX_EPOCH};

use crate::seguranca::caminho::resolver_dentro;

/// Pasta das cópias, relativa à pasta do servidor.
pub const PASTA_COPIAS: &str = "backups/painel";
/// Pasta dos mundos guardados no reset e na restauração, relativa à pasta do servidor.
pub const PASTA_MUNDOS_ANTIGOS: &str = "backups/mundos-antigos";

/// Por qual processo o mundo foi guardado; cada um tem a sua subpasta.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum TipoMundoAntigo {
    /// Reset do mundo: `backups/mundos-antigos/resetados/`.
    Resetado,
    /// Mundo que estava no lugar antes de restaurar um backup:
    /// `backups/mundos-antigos/antes-de-restaurar/`.
    AntesDeRestaurar,
}

impl TipoMundoAntigo {
    pub fn pasta(self) -> &'static str {
        match self {
            Self::Resetado => "resetados",
            Self::AntesDeRestaurar => "antes-de-restaurar",
        }
    }
}

/// Destino de um mundo guardado: `backups/mundos-antigos/<tipo>/<nome>` (relativo e absoluto).
/// Cria as pastas se faltarem; recusa se o destino já existir.
pub fn destino_mundo_antigo(
    base: &Path,
    tipo: TipoMundoAntigo,
    nome: &str,
) -> Result<(String, PathBuf), String> {
    if nome.is_empty() || nome.contains(['/', '\\']) {
        return Err("Nome de pasta inválido para o mundo guardado.".into());
    }
    let subpasta = format!("{PASTA_MUNDOS_ANTIGOS}/{}", tipo.pasta());
    let pasta = resolver_dentro(base, &subpasta)?;
    fs::create_dir_all(&pasta)
        .map_err(|_| format!("Não foi possível criar a pasta {subpasta}."))?;
    let relativo = format!("{subpasta}/{nome}");
    let destino = resolver_dentro(base, &relativo)?;
    if destino.symlink_metadata().is_ok() {
        return Err("Já existe uma pasta com o nome do mundo guardado. Tente de novo.".into());
    }
    Ok((relativo, destino))
}

/// Por quantos dias as cópias são guardadas, se a configuração não disser outro valor.
pub const DIAS_PADRAO: u32 = 30;

const SEGUNDOS_POR_DIA: u64 = 86_400;

/// Copia o arquivo atual para `backups/painel/<data-hora>/<relativo>` antes de alterá-lo.
///
/// Devolve o caminho da cópia, ou `None` se o arquivo ainda não existe (nada a guardar).
/// Se já houver cópia desse arquivo no mesmo instante, a primeira é mantida, porque é ela
/// que tem o conteúdo original.
pub fn backup_antes_de_alterar(
    base: &Path,
    relativo: &str,
    agora: SystemTime,
) -> Result<Option<PathBuf>, String> {
    let origem = resolver_dentro(base, relativo)?;
    if !origem.is_file() {
        return Ok(None);
    }
    let destino = resolver_dentro(
        base,
        &format!("{PASTA_COPIAS}/{}/{relativo}", carimbo(agora)),
    )?;
    if destino.exists() {
        return Ok(Some(destino));
    }
    if let Some(pasta) = destino.parent() {
        fs::create_dir_all(pasta).map_err(|_| erro_copia())?;
    }
    fs::copy(&origem, &destino).map_err(|_| erro_copia())?;
    Ok(Some(destino))
}

/// Grava `conteudo` em `relativo` de forma atômica: temporário na mesma pasta e renomear.
pub fn gravar_atomico(base: &Path, relativo: &str, conteudo: &[u8]) -> Result<(), String> {
    let caminho = resolver_dentro(base, relativo)?;
    gravar_atomico_com(&caminho, |arquivo| arquivo.write_all(conteudo))
}

/// Faz a cópia de segurança e depois grava o novo conteúdo de forma atômica.
pub fn gravar_com_copia(
    base: &Path,
    relativo: &str,
    conteudo: &[u8],
    agora: SystemTime,
) -> Result<Option<PathBuf>, String> {
    let copia = backup_antes_de_alterar(base, relativo, agora)?;
    gravar_atomico(base, relativo, conteudo)?;
    Ok(copia)
}

/// Apaga as cópias com mais de `dias` dias. Devolve quantas pastas foram apagadas.
///
/// Só mexe em pastas de `backups/painel` cujo nome é uma data-hora do painel; outros nomes,
/// arquivos e links são ignorados.
pub fn limpar_copias_antigas(base: &Path, dias: u32, agora: SystemTime) -> Result<usize, String> {
    let pasta = resolver_dentro(base, PASTA_COPIAS)?;
    if !pasta.is_dir() {
        return Ok(0);
    }
    let limite = agora
        .checked_sub(Duration::from_secs(u64::from(dias) * SEGUNDOS_POR_DIA))
        .unwrap_or(UNIX_EPOCH);
    let entradas = fs::read_dir(&pasta).map_err(|_| erro_limpeza())?;
    let mut apagadas = 0;
    for entrada in entradas.flatten() {
        let eh_pasta = entrada.file_type().is_ok_and(|t| t.is_dir());
        let nome = entrada.file_name();
        let Some(quando) = nome.to_str().and_then(ler_carimbo) else {
            continue;
        };
        if eh_pasta && quando < limite {
            fs::remove_dir_all(entrada.path()).map_err(|_| erro_limpeza())?;
            apagadas += 1;
        }
    }
    Ok(apagadas)
}

/// Grava num temporário ao lado do destino e renomeia por cima; se algo falhar, o original fica.
fn gravar_atomico_com(
    caminho: &Path,
    escrever: impl FnOnce(&mut File) -> std::io::Result<()>,
) -> Result<(), String> {
    let pasta = caminho.parent().ok_or_else(erro_gravacao)?;
    let nome = caminho
        .file_name()
        .and_then(|n| n.to_str())
        .ok_or_else(erro_gravacao)?;
    fs::create_dir_all(pasta).map_err(|_| erro_gravacao())?;
    let temporario = pasta.join(format!(".{nome}.painel-tmp"));

    let resultado = (|| {
        let mut arquivo = File::create(&temporario)?;
        escrever(&mut arquivo)?;
        arquivo.sync_all()?;
        drop(arquivo);
        fs::rename(&temporario, caminho)
    })();
    if resultado.is_err() {
        let _ = fs::remove_file(&temporario);
        return Err(erro_gravacao());
    }
    Ok(())
}

fn erro_copia() -> String {
    "Não foi possível guardar a cópia do arquivo antes de alterar.".into()
}

fn erro_gravacao() -> String {
    "Não foi possível gravar o arquivo; o original foi mantido.".into()
}

fn erro_limpeza() -> String {
    "Não foi possível apagar as cópias antigas.".into()
}

/// Data-hora em UTC no formato `AAAA-MM-DD_HH-MM-SS-mmm`, seguro para nome de pasta.
pub fn carimbo(instante: SystemTime) -> String {
    let duracao = instante.duration_since(UNIX_EPOCH).unwrap_or_default();
    let segundos = duracao.as_secs();
    let (ano, mes, dia) = data_civil(segundos / SEGUNDOS_POR_DIA);
    let resto = segundos % SEGUNDOS_POR_DIA;
    format!(
        "{ano:04}-{mes:02}-{dia:02}_{:02}-{:02}-{:02}-{:03}",
        resto / 3600,
        resto / 60 % 60,
        resto % 60,
        duracao.subsec_millis()
    )
}

/// Lê um nome de pasta no formato de [`carimbo`]; qualquer outro nome dá `None`.
fn ler_carimbo(nome: &str) -> Option<SystemTime> {
    let bytes = nome.as_bytes();
    let separadores_ok = nome.len() == 23
        && [4, 7, 13, 16, 19].iter().all(|&i| bytes[i] == b'-')
        && bytes[10] == b'_';
    if !separadores_ok {
        return None;
    }
    let numero = |de: usize, ate: usize| -> Option<u64> {
        let parte = &nome[de..ate];
        parte
            .bytes()
            .all(|b| b.is_ascii_digit())
            .then(|| parte.parse().ok())
            .flatten()
    };
    let (ano, mes, dia) = (numero(0, 4)?, numero(5, 7)?, numero(8, 10)?);
    let (hora, minuto, segundo) = (numero(11, 13)?, numero(14, 16)?, numero(17, 19)?);
    let milis = numero(20, 23)?;
    let valido = ano >= 1970
        && (1..=12).contains(&mes)
        && (1..=31).contains(&dia)
        && hora < 24
        && minuto < 60
        && segundo < 60;
    if !valido {
        return None;
    }
    let dias = dias_desde_1970(ano, mes, dia);
    let segundos = dias * SEGUNDOS_POR_DIA + hora * 3600 + minuto * 60 + segundo;
    Some(UNIX_EPOCH + Duration::from_secs(segundos) + Duration::from_millis(milis))
}

/// Converte dias desde 1970-01-01 em (ano, mês, dia) do calendário gregoriano.
pub fn data_civil(dias: u64) -> (u64, u64, u64) {
    // Algoritmo "civil_from_days" de Howard Hinnant, para datas a partir de 1970.
    let z = dias + 719_468;
    let era = z / 146_097;
    let doe = z % 146_097;
    let yoe = (doe - doe / 1460 + doe / 36_524 - doe / 146_096) / 365;
    let doy = doe - (365 * yoe + yoe / 4 - yoe / 100);
    let mp = (5 * doy + 2) / 153;
    let dia = doy - (153 * mp + 2) / 5 + 1;
    let mes = if mp < 10 { mp + 3 } else { mp - 9 };
    let ano = yoe + era * 400 + u64::from(mes <= 2);
    (ano, mes, dia)
}

/// Dias desde 1970-01-01 até a data (inverso de [`data_civil`]).
fn dias_desde_1970(ano: u64, mes: u64, dia: u64) -> u64 {
    let ano = if mes <= 2 { ano - 1 } else { ano };
    let era = ano / 400;
    let yoe = ano % 400;
    let mp = if mes > 2 { mes - 3 } else { mes + 9 };
    let doy = (153 * mp + 2) / 5 + dia - 1;
    let doe = yoe * 365 + yoe / 4 - yoe / 100 + doy;
    (era * 146_097 + doe).saturating_sub(719_468)
}

#[cfg(test)]
mod testes {
    use super::*;
    use crate::servidor::maliciosas::maliciosas;

    struct Temp(PathBuf);

    impl Temp {
        fn nova(nome: &str) -> Self {
            let pasta =
                std::env::temp_dir().join(format!("painel-copia-{nome}-{}", std::process::id()));
            let _ = fs::remove_dir_all(&pasta);
            fs::create_dir_all(pasta.join("config/cobblemon")).unwrap();
            fs::write(pasta.join("server.properties"), "difficulty=easy\n").unwrap();
            fs::write(pasta.join("config/cobblemon/main.json"), "{}").unwrap();
            Temp(pasta)
        }

        fn ler(&self, relativo: &str) -> String {
            fs::read_to_string(self.0.join(relativo)).unwrap()
        }
    }

    impl Drop for Temp {
        fn drop(&mut self) {
            let _ = fs::remove_dir_all(&self.0);
        }
    }

    /// 2026-12-10 01:23:45.678 UTC.
    fn instante() -> SystemTime {
        UNIX_EPOCH + Duration::from_millis(1_796_865_825_678)
    }

    fn dias(n: u64) -> Duration {
        Duration::from_secs(n * SEGUNDOS_POR_DIA)
    }

    #[test]
    fn carimbo_tem_o_formato_certo() {
        assert_eq!(carimbo(instante()), "2026-12-10_01-23-45-678");
        assert_eq!(carimbo(UNIX_EPOCH), "1970-01-01_00-00-00-000");
        assert_eq!(
            carimbo(UNIX_EPOCH + Duration::from_secs(951_782_400)),
            "2000-02-29_00-00-00-000"
        );
    }

    #[test]
    fn carimbo_volta_ao_mesmo_instante() {
        for ms in [0, 951_782_400_000, 1_796_865_825_678, 4_102_444_799_999] {
            let t = UNIX_EPOCH + Duration::from_millis(ms);
            assert_eq!(ler_carimbo(&carimbo(t)), Some(t), "falhou em {ms}");
        }
    }

    #[test]
    fn ler_carimbo_recusa_outros_nomes() {
        for nome in [
            "",
            "manual",
            "2026-12-10",
            "2026-12-10_01-23-45-67",
            "2026-13-10_01-23-45-678",
            "2026-12-00_01-23-45-678",
            "2026-12-10_24-00-00-000",
            "2026-12-10_01-60-00-000",
            "2026-12-10_01-23-60-000",
            "1969-12-31_23-59-59-999",
            "2026-12-10 01-23-45-678",
            "2026-12-10_01:23:45-678",
            "+026-12-10_01-23-45-678",
            "2026-12-10_01-23-45-+78",
        ] {
            assert_eq!(ler_carimbo(nome), None, "aceitou {nome:?}");
        }
    }

    #[test]
    fn copia_com_a_estrutura_certa() {
        let t = Temp::nova("estrutura");
        let copia = backup_antes_de_alterar(&t.0, "config/cobblemon/main.json", instante())
            .unwrap()
            .unwrap();
        let esperado =
            t.0.canonicalize()
                .unwrap()
                .join("backups/painel/2026-12-10_01-23-45-678/config/cobblemon/main.json");
        assert_eq!(copia, esperado);
        assert_eq!(fs::read_to_string(copia).unwrap(), "{}");
    }

    #[test]
    fn arquivo_novo_nao_tem_copia() {
        let t = Temp::nova("novo");
        assert_eq!(
            backup_antes_de_alterar(&t.0, "config/novo.json", instante()),
            Ok(None)
        );
        assert!(!t.0.join(PASTA_COPIAS).exists());
    }

    #[test]
    fn mesma_hora_mantem_a_primeira_copia() {
        let t = Temp::nova("mesma-hora");
        gravar_com_copia(&t.0, "server.properties", b"difficulty=hard\n", instante()).unwrap();
        let copia = gravar_com_copia(
            &t.0,
            "server.properties",
            b"difficulty=peaceful\n",
            instante(),
        )
        .unwrap()
        .unwrap();
        assert_eq!(fs::read_to_string(copia).unwrap(), "difficulty=easy\n");
        assert_eq!(t.ler("server.properties"), "difficulty=peaceful\n");
    }

    #[test]
    fn gravar_com_copia_guarda_o_original_e_grava_o_novo() {
        let t = Temp::nova("gravar");
        let copia = gravar_com_copia(&t.0, "server.properties", b"difficulty=hard\n", instante())
            .unwrap()
            .unwrap();
        assert_eq!(fs::read_to_string(copia).unwrap(), "difficulty=easy\n");
        assert_eq!(t.ler("server.properties"), "difficulty=hard\n");
        assert!(!t.0.join(".server.properties.painel-tmp").exists());
    }

    #[test]
    fn gravar_atomico_cria_pastas_e_arquivo_novo() {
        let t = Temp::nova("atomico-novo");
        gravar_atomico(&t.0, "world/datapacks/Servidor-Regras/pack.mcmeta", b"{}").unwrap();
        assert_eq!(t.ler("world/datapacks/Servidor-Regras/pack.mcmeta"), "{}");
    }

    #[test]
    fn falha_no_meio_da_gravacao_mantem_o_original() {
        let t = Temp::nova("falha");
        let caminho = resolver_dentro(&t.0, "server.properties").unwrap();
        let erro = gravar_atomico_com(&caminho, |arquivo| {
            arquivo.write_all(b"diffic")?;
            Err(std::io::Error::other("queda de energia"))
        })
        .unwrap_err();
        assert_eq!(erro, erro_gravacao());
        assert_eq!(t.ler("server.properties"), "difficulty=easy\n");
        assert!(!t.0.join(".server.properties.painel-tmp").exists());
    }

    #[test]
    fn falha_ao_criar_o_temporario_mantem_o_original() {
        let t = Temp::nova("falha-temp");
        fs::create_dir(t.0.join(".server.properties.painel-tmp")).unwrap();
        assert!(gravar_atomico(&t.0, "server.properties", b"x").is_err());
        assert_eq!(t.ler("server.properties"), "difficulty=easy\n");
    }

    #[test]
    fn limpa_so_copias_antigas_do_painel() {
        let t = Temp::nova("limpar");
        let agora = instante();
        backup_antes_de_alterar(&t.0, "server.properties", agora - dias(31)).unwrap();
        backup_antes_de_alterar(&t.0, "server.properties", agora - dias(29)).unwrap();
        backup_antes_de_alterar(&t.0, "server.properties", agora).unwrap();
        let copias = t.0.join(PASTA_COPIAS);
        fs::create_dir_all(copias.join("manual")).unwrap();
        fs::write(copias.join("2000-01-01_00-00-00-000"), "arquivo, não pasta").unwrap();

        assert_eq!(limpar_copias_antigas(&t.0, DIAS_PADRAO, agora), Ok(1));
        let mut restantes: Vec<_> = fs::read_dir(&copias)
            .unwrap()
            .map(|e| e.unwrap().file_name().into_string().unwrap())
            .collect();
        restantes.sort();
        assert_eq!(
            restantes,
            [
                "2000-01-01_00-00-00-000",
                &carimbo(agora - dias(29)),
                &carimbo(agora),
                "manual"
            ]
        );
    }

    #[test]
    fn limpeza_configuravel_e_sem_pasta() {
        let t = Temp::nova("limpar-config");
        assert_eq!(limpar_copias_antigas(&t.0, DIAS_PADRAO, instante()), Ok(0));
        backup_antes_de_alterar(&t.0, "server.properties", instante() - dias(8)).unwrap();
        assert_eq!(limpar_copias_antigas(&t.0, 10, instante()), Ok(0));
        assert_eq!(limpar_copias_antigas(&t.0, 7, instante()), Ok(1));
        backup_antes_de_alterar(&t.0, "server.properties", UNIX_EPOCH).unwrap();
        assert_eq!(limpar_copias_antigas(&t.0, u32::MAX, instante()), Ok(0));
    }

    #[test]
    fn usa_a_guarda_de_caminhos() {
        let t = Temp::nova("guarda");
        for caminho in maliciosas("caminhos") {
            assert!(
                backup_antes_de_alterar(&t.0, &caminho, instante()).is_err(),
                "copiou {caminho:?}"
            );
            assert!(
                gravar_atomico(&t.0, &caminho, b"x").is_err(),
                "gravou {caminho:?}"
            );
        }
        assert!(gravar_com_copia(&t.0, "../fora.txt", b"x", instante()).is_err());
        assert!(!t.0.parent().unwrap().join("fora.txt").exists());
    }

    #[cfg(unix)]
    #[test]
    fn nao_grava_nem_limpa_por_link_para_fora() {
        use std::os::unix::fs::symlink;
        let t = Temp::nova("link");
        let fora = Temp::nova("link-fora");
        symlink(
            fora.0.join("server.properties"),
            t.0.join("config/link.properties"),
        )
        .unwrap();
        assert!(gravar_com_copia(&t.0, "config/link.properties", b"x", instante()).is_err());
        assert_eq!(fora.ler("server.properties"), "difficulty=easy\n");

        fs::create_dir_all(t.0.join("backups")).unwrap();
        symlink(&fora.0, t.0.join(PASTA_COPIAS)).unwrap();
        assert!(limpar_copias_antigas(&t.0, 0, instante()).is_err());
        assert!(fora.0.join("server.properties").exists());
    }

    #[test]
    fn erros_nao_mostram_caminho_interno() {
        let t = Temp::nova("erros");
        let interno = t.0.to_string_lossy().to_string();
        for erro in [erro_copia(), erro_gravacao(), erro_limpeza()] {
            assert!(!erro.contains(&interno));
        }
        let erro = gravar_atomico(&t.0, "../x", b"x").unwrap_err();
        assert!(!erro.contains(&interno));
    }
}
