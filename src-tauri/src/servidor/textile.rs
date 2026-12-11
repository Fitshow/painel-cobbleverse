//! Configuração do Textile Backup (`config/textile_backup.json5`): intervalo, quantos manter,
//! backup ao desligar e pular sem jogadores. A gravação troca só esses valores e mantém o resto
//! do arquivo (comentários, ordem e as outras chaves).

use serde::{Deserialize, Serialize};

/// Intervalos aceitos, em segundos: 1, 2, 3, 4, 5, 6 ou 12 horas, ou uma vez por dia.
pub const INTERVALOS_S: &[u64] = &[3_600, 7_200, 10_800, 14_400, 18_000, 21_600, 43_200, 86_400];
/// Quantos backups manter.
pub const MANTER_MINIMO: u32 = 1;
pub const MANTER_MAXIMO: u32 = 100;

const CHAVE_INTERVALO: &str = "backupInterval";
const CHAVE_MANTER: &str = "backupsToKeep";
const CHAVE_AO_DESLIGAR: &str = "shutdownBackup";
const CHAVE_COM_SERVIDOR_VAZIO: &str = "doBackupsOnEmptyServer";

/// O que a tela de Backups edita.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct ConfigTextile {
    pub intervalo_s: u64,
    pub manter: u32,
    pub backup_ao_desligar: bool,
    pub pular_sem_jogadores: bool,
}

/// Padrões do Textile Backup, usados para o que o arquivo não disser.
impl Default for ConfigTextile {
    fn default() -> Self {
        Self {
            intervalo_s: 3_600,
            manter: 10,
            backup_ao_desligar: true,
            pular_sem_jogadores: true,
        }
    }
}

/// Recusa valores fora das listas e limites.
pub fn validar(config: &ConfigTextile) -> Result<(), String> {
    if !INTERVALOS_S.contains(&config.intervalo_s) {
        return Err(
            "Intervalo inválido: use 1, 2, 3, 4, 5, 6 ou 12 horas, ou uma vez por dia.".into(),
        );
    }
    if !(MANTER_MINIMO..=MANTER_MAXIMO).contains(&config.manter) {
        return Err(format!(
            "Quantos manter precisa ficar entre {MANTER_MINIMO} e {MANTER_MAXIMO}."
        ));
    }
    Ok(())
}

/// Posição do valor de `chave` numa linha (`"chave": valor,`), se a linha for dessa chave.
fn valor_na_linha<'a>(linha: &'a str, chave: &str) -> Option<(usize, &'a str)> {
    let resto = linha.trim_start();
    // Primeira chave na mesma linha da chave de abertura (`{ backupInterval: 3600,`).
    let resto = resto.strip_prefix('{').map_or(resto, str::trim_start);
    let depois = resto
        .strip_prefix(&format!("\"{chave}\""))
        .or_else(|| resto.strip_prefix(&format!("'{chave}'")))
        .or_else(|| {
            resto
                .strip_prefix(chave)
                .filter(|r| r.trim_start().starts_with(':'))
        })?;
    let dois_pontos = depois.trim_start().strip_prefix(':')?;
    let espacos = dois_pontos.len() - dois_pontos.trim_start().len();
    let valor_inicio = linha.len() - dois_pontos.len() + espacos;
    let valor = &linha[valor_inicio..];
    let fim = valor.find([',', '/', '}']).unwrap_or(valor.len());
    Some((valor_inicio, valor[..fim].trim_end()))
}

fn ler_valor<'a>(conteudo: &'a str, chave: &str) -> Option<&'a str> {
    conteudo
        .lines()
        .filter(|l| !l.trim_start().starts_with("//"))
        .find_map(|l| valor_na_linha(l, chave).map(|(_, v)| v))
}

/// Lê a configuração; o que faltar ou não der para ler fica com o padrão do Textile.
pub fn ler(conteudo: &str) -> ConfigTextile {
    let padrao = ConfigTextile::default();
    let numero = |chave| ler_valor(conteudo, chave).and_then(|v| v.parse::<u64>().ok());
    let booleano = |chave| ler_valor(conteudo, chave).and_then(|v| v.parse::<bool>().ok());
    ConfigTextile {
        intervalo_s: numero(CHAVE_INTERVALO).unwrap_or(padrao.intervalo_s),
        manter: numero(CHAVE_MANTER)
            .and_then(|n| u32::try_from(n).ok())
            .unwrap_or(padrao.manter),
        backup_ao_desligar: booleano(CHAVE_AO_DESLIGAR).unwrap_or(padrao.backup_ao_desligar),
        pular_sem_jogadores: booleano(CHAVE_COM_SERVIDOR_VAZIO)
            .map(|fazer| !fazer)
            .unwrap_or(padrao.pular_sem_jogadores),
    }
}

/// Novo conteúdo com os quatro valores trocados. Chave que não existe entra antes do `}` final;
/// o resto do arquivo fica igual. Arquivo vazio vira um objeto só com essas chaves.
pub fn aplicar(conteudo: &str, config: &ConfigTextile) -> Result<String, String> {
    validar(config)?;
    let pares = [
        (CHAVE_INTERVALO, config.intervalo_s.to_string()),
        (CHAVE_MANTER, config.manter.to_string()),
        (CHAVE_AO_DESLIGAR, config.backup_ao_desligar.to_string()),
        (
            CHAVE_COM_SERVIDOR_VAZIO,
            (!config.pular_sem_jogadores).to_string(),
        ),
    ];
    let quebra = if conteudo.contains("\r\n") {
        "\r\n"
    } else {
        "\n"
    };
    let mut linhas: Vec<String> = conteudo.lines().map(String::from).collect();
    let mut faltando = Vec::new();
    for (chave, valor) in &pares {
        let achada = linhas.iter().enumerate().find_map(|(i, linha)| {
            if linha.trim_start().starts_with("//") {
                return None;
            }
            valor_na_linha(linha, chave).map(|(inicio, antigo)| (i, inicio, antigo.len()))
        });
        match achada {
            Some((i, inicio, tamanho)) => linhas[i].replace_range(inicio..inicio + tamanho, valor),
            None => faltando.push(format!("  \"{chave}\": {valor},")),
        }
    }
    if !faltando.is_empty() {
        let Some(fim) = linhas.iter().rposition(|l| l.trim() == "}") else {
            if conteudo.trim().is_empty() {
                let corpo = faltando.join(quebra);
                return Ok(format!("{{{quebra}{corpo}{quebra}}}{quebra}"));
            }
            return Err("Não foi possível entender o arquivo do Textile Backup.".into());
        };
        // A última entrada antes do `}` precisa de vírgula para receber as novas.
        if let Some(anterior) = linhas[..fim]
            .iter_mut()
            .rev()
            .find(|l| !l.trim().is_empty() && !l.trim_start().starts_with("//"))
            && !anterior.trim_end().ends_with([',', '{'])
        {
            anterior.push(',');
        }
        for (i, linha) in faltando.into_iter().enumerate() {
            linhas.insert(fim + i, linha);
        }
    }
    let mut saida = linhas.join(quebra);
    if conteudo.ends_with('\n') || conteudo.is_empty() {
        saida.push_str(quebra);
    }
    Ok(saida)
}

#[cfg(test)]
mod testes {
    use super::*;
    use proptest::prelude::*;

    const EXEMPLO: &str = "{\n  // Intervalo entre backups, em segundos\n  \"backupInterval\": 3600,\n  \"restoreDelay\": 30,\n  \"doBackupsOnEmptyServer\": false,\n  \"shutdownBackup\": true,\n  \"backupsToKeep\": 10, // quantos ficam\n  \"format\": \"ZIP\",\n  \"backupDirectoryPath\": \"backup\"\n}\n";

    #[test]
    fn le_o_arquivo_e_usa_padrao_no_que_falta() {
        assert_eq!(
            ler(EXEMPLO),
            ConfigTextile {
                intervalo_s: 3600,
                manter: 10,
                backup_ao_desligar: true,
                pular_sem_jogadores: true
            }
        );
        assert_eq!(ler(""), ConfigTextile::default());
        let outro = ler(
            "{ backupInterval: 86400,\n backupsToKeep : 3,\n shutdownBackup: false,\n doBackupsOnEmptyServer: true }",
        );
        assert_eq!(outro.intervalo_s, 86400);
        assert_eq!(outro.manter, 3);
        assert!(!outro.backup_ao_desligar);
        assert!(!outro.pular_sem_jogadores);
        assert_eq!(ler("\"backupsToKeep\": \"dez\"").manter, 10);
        assert_eq!(ler("// \"backupsToKeep\": 99\n").manter, 10);
    }

    #[test]
    fn grava_preservando_o_resto_do_arquivo() {
        let nova = ConfigTextile {
            intervalo_s: 21_600,
            manter: 24,
            backup_ao_desligar: false,
            pular_sem_jogadores: false,
        };
        let saida = aplicar(EXEMPLO, &nova).unwrap();
        assert_eq!(
            saida,
            EXEMPLO
                .replace("\"backupInterval\": 3600", "\"backupInterval\": 21600")
                .replace(
                    "\"doBackupsOnEmptyServer\": false",
                    "\"doBackupsOnEmptyServer\": true"
                )
                .replace("\"shutdownBackup\": true", "\"shutdownBackup\": false")
                .replace("\"backupsToKeep\": 10,", "\"backupsToKeep\": 24,")
        );
        assert_eq!(ler(&saida), nova);
        // Gravar de novo o que já está lá não muda nada.
        assert_eq!(aplicar(&saida, &nova).unwrap(), saida);
    }

    #[test]
    fn chave_que_falta_entra_antes_do_fim() {
        let conteudo = "{\n  \"format\": \"ZIP\"\n}\n";
        let saida = aplicar(conteudo, &ConfigTextile::default()).unwrap();
        assert!(
            saida.starts_with("{\n  \"format\": \"ZIP\",\n  \"backupInterval\": 3600,\n"),
            "{saida}"
        );
        assert!(
            saida.ends_with("  \"doBackupsOnEmptyServer\": false,\n}\n"),
            "{saida}"
        );
        assert_eq!(ler(&saida), ConfigTextile::default());
    }

    #[test]
    fn arquivo_vazio_vira_objeto_e_crlf_e_mantido() {
        let saida = aplicar("", &ConfigTextile::default()).unwrap();
        assert!(saida.starts_with("{\n  \"backupInterval\": 3600,"));
        assert_eq!(ler(&saida), ConfigTextile::default());
        let crlf = EXEMPLO.replace('\n', "\r\n");
        let saida = aplicar(
            &crlf,
            &ConfigTextile {
                manter: 5,
                ..ConfigTextile::default()
            },
        )
        .unwrap();
        assert!(saida.contains("\"backupsToKeep\": 5, // quantos ficam\r\n"));
        assert!(!saida.replace("\r\n", "").contains('\n'));
        assert!(aplicar("[1, 2]", &ConfigTextile::default()).is_err());
    }

    #[test]
    fn json_do_front() {
        let json = serde_json::json!({"intervaloS": 7200, "manter": 5, "backupAoDesligar": false, "pularSemJogadores": true});
        let config: ConfigTextile = serde_json::from_value(json).unwrap();
        assert_eq!(config.intervalo_s, 7200);
        assert!(serde_json::from_value::<ConfigTextile>(serde_json::json!({"intervaloS": 7200, "manter": 5, "backupAoDesligar": false, "pularSemJogadores": true, "backupDirectoryPath": "/etc"})).is_err());
    }

    #[test]
    fn seguranca_valores_fora_das_listas_recusados() {
        for intervalo in [0, 1, 1800, 3599, 3601, 25_200, 28_800, 86_401, u64::MAX] {
            let c = ConfigTextile {
                intervalo_s: intervalo,
                ..ConfigTextile::default()
            };
            assert!(validar(&c).is_err(), "{intervalo}");
            assert!(aplicar(EXEMPLO, &c).is_err());
        }
        for manter in [0, 101, u32::MAX] {
            let c = ConfigTextile {
                manter,
                ..ConfigTextile::default()
            };
            assert!(validar(&c).is_err(), "{manter}");
        }
        for &intervalo in INTERVALOS_S {
            let c = ConfigTextile {
                intervalo_s: intervalo,
                ..ConfigTextile::default()
            };
            assert!(validar(&c).is_ok());
        }
    }

    proptest! {
        #[test]
        fn gravar_nunca_perde_linhas_alheias(
            intervalo in prop::sample::select(INTERVALOS_S.to_vec()),
            manter in MANTER_MINIMO..=MANTER_MAXIMO,
            ao_desligar: bool,
            pular: bool,
        ) {
            let nova = ConfigTextile { intervalo_s: intervalo, manter, backup_ao_desligar: ao_desligar, pular_sem_jogadores: pular };
            let saida = aplicar(EXEMPLO, &nova).unwrap();
            prop_assert_eq!(ler(&saida), nova);
            prop_assert_eq!(saida.lines().count(), EXEMPLO.lines().count());
            for linha in ["  \"restoreDelay\": 30,", "  \"format\": \"ZIP\",", "  // Intervalo entre backups, em segundos", "  \"backupDirectoryPath\": \"backup\""] {
                prop_assert!(saida.contains(linha));
            }
        }
    }
}
