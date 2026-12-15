//! Resetar o mundo sem apagar nada.
//!
//! 1. Tudo é conferido antes de mexer em qualquer coisa: o nome do mundo, a seed nova e o
//!    `server.properties` (lido e já com a seed trocada, ainda só na memória).
//! 2. O mundo atual vai para `backups/mundos-antigos/resetados/<mundo>_antigo_<data>`.
//!    Ele inteiro continua no disco e serve como backup: para voltar, basta mover de volta.
//! 3. Os dados do Legendary Monuments (`legendary-monuments-data/`, fora do mundo) são copiados
//!    para dentro do mundo antigo, em `_legendary-monuments-data/`. O original fica onde está.
//! 4. Se a seed mudou, o `server.properties` é gravado (com cópia de segurança).
//!
//! Se o passo 3 ou o 4 falhar, a cópia é apagada e o mundo volta para o nome original.
//! O servidor gera um mundo novo na próxima vez que ligar.

use std::collections::BTreeMap;
use std::fs;
use std::path::Path;
use std::time::SystemTime;

use serde::{Deserialize, Serialize};

use crate::seguranca::caminho::resolver_dentro;
use crate::servidor::copia::{TipoMundoAntigo, carimbo, destino_mundo_antigo, gravar_com_copia};
use crate::servidor::propriedades::{ARQUIVO, substituir};
use crate::servidor::restaurar::validar_mundo;

/// Pasta do Legendary Monuments na raiz do servidor.
pub const PASTA_MONUMENTOS: &str = "legendary-monuments-data";
/// Nome da cópia dentro do mundo antigo.
pub const COPIA_MONUMENTOS: &str = "_legendary-monuments-data";
/// Tamanho máximo de uma seed digitada.
pub const SEED_MAXIMO: usize = 64;
/// Limites da cópia do Legendary Monuments (são arquivos .json pequenos).
pub const LIMITE_ARQUIVOS: usize = 10_000;
pub const LIMITE_BYTES: u64 = 256 * 1024 * 1024;
/// Tamanho máximo do `server.properties` lido.
const LEITURA_MAXIMA: u64 = 256 * 1024;

/// O que fazer com a seed do mundo novo.
#[derive(Debug, Clone, PartialEq, Eq, Deserialize)]
#[serde(tag = "tipo", content = "valor", rename_all = "camelCase")]
pub enum NovaSeed {
    /// Deixa o `level-seed` como está.
    Manter,
    /// Esvazia o `level-seed`: o servidor sorteia uma.
    Aleatoria,
    /// Grava a seed digitada.
    Definir(String),
}

/// Resultado do reset.
#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Resetado {
    /// Pasta onde ficou o mundo anterior.
    pub mundo_antigo: String,
    /// Se os dados do Legendary Monuments foram guardados nele.
    pub monumentos_guardados: bool,
}

/// Limites da cópia (os testes usam limites pequenos).
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub struct Limites {
    pub arquivos: usize,
    pub bytes: u64,
}

impl Limites {
    pub const PADRAO: Self = Self {
        arquivos: LIMITE_ARQUIVOS,
        bytes: LIMITE_BYTES,
    };
}

/// Confere a seed digitada: de 1 a [`SEED_MAXIMO`] caracteres, só letras, números, `-` e `_`.
pub fn validar_seed(seed: &str) -> Result<String, String> {
    let seed = seed.trim();
    if seed.is_empty() {
        return Err("Digite a seed ou escolha uma aleatória.".into());
    }
    if seed.chars().count() > SEED_MAXIMO {
        return Err(format!(
            "A seed pode ter no máximo {SEED_MAXIMO} caracteres."
        ));
    }
    if !seed
        .chars()
        .all(|c| c.is_alphanumeric() || c == '-' || c == '_')
    {
        return Err("A seed só pode ter letras, números, - e _.".into());
    }
    Ok(seed.to_string())
}

/// Texto curto para o histórico.
pub fn descrever(seed: &NovaSeed) -> &'static str {
    match seed {
        NovaSeed::Manter => "seed mantida",
        NovaSeed::Aleatoria => "seed aleatória",
        NovaSeed::Definir(_) => "seed definida",
    }
}

/// Novo conteúdo do `server.properties`, ou `None` se a seed não muda.
fn novas_propriedades(base: &Path, seed: &NovaSeed) -> Result<Option<String>, String> {
    let valor = match seed {
        NovaSeed::Manter => return Ok(None),
        NovaSeed::Aleatoria => String::new(),
        NovaSeed::Definir(texto) => validar_seed(texto)?,
    };
    let caminho = resolver_dentro(base, ARQUIVO)?;
    let erro = || format!("Não foi possível ler o {ARQUIVO} do servidor.");
    let tamanho = fs::metadata(&caminho).map_err(|_| erro())?.len();
    if tamanho > LEITURA_MAXIMA {
        return Err(erro());
    }
    let conteudo = fs::read_to_string(&caminho).map_err(|_| erro())?;
    let mut chaves = BTreeMap::new();
    chaves.insert("level-seed", valor);
    Ok(Some(substituir(&conteudo, &chaves).0))
}

/// Copia `origem` para `destino` (que não pode existir), recusando links e respeitando os limites.
fn copiar_pasta(origem: &Path, destino: &Path, limites: Limites) -> Result<(), String> {
    let erro = || String::from("Não foi possível guardar os dados do Legendary Monuments.");
    let mut arquivos = 0usize;
    let mut bytes = 0u64;
    let mut pendentes = vec![(origem.to_path_buf(), destino.to_path_buf())];
    while let Some((de, para)) = pendentes.pop() {
        fs::create_dir(&para).map_err(|_| erro())?;
        for entrada in fs::read_dir(&de).map_err(|_| erro())? {
            let entrada = entrada.map_err(|_| erro())?;
            let tipo = entrada.file_type().map_err(|_| erro())?;
            let alvo = para.join(entrada.file_name());
            if tipo.is_symlink() {
                return Err(erro());
            }
            if tipo.is_dir() {
                pendentes.push((entrada.path(), alvo));
                continue;
            }
            arquivos += 1;
            bytes += entrada.metadata().map_err(|_| erro())?.len();
            if arquivos > limites.arquivos || bytes > limites.bytes {
                return Err(
                    "Os dados do Legendary Monuments são grandes demais para guardar.".into(),
                );
            }
            fs::copy(entrada.path(), alvo).map_err(|_| erro())?;
        }
    }
    Ok(())
}

/// Reseta o mundo. Quem chama garante que o servidor está desligado e que o nome foi confirmado.
pub fn resetar(
    base: &Path,
    mundo: &str,
    seed: &NovaSeed,
    agora: SystemTime,
) -> Result<Resetado, String> {
    resetar_com(base, mundo, seed, agora, Limites::PADRAO)
}

pub(crate) fn resetar_com(
    base: &Path,
    mundo: &str,
    seed: &NovaSeed,
    agora: SystemTime,
    limites: Limites,
) -> Result<Resetado, String> {
    let caminho_mundo = validar_mundo(base, mundo)?;
    let tipo = caminho_mundo
        .symlink_metadata()
        .map_err(|_| String::from("O mundo não existe: não há o que resetar."))?;
    if !tipo.is_dir() {
        return Err("O mundo não é uma pasta: não há o que resetar.".into());
    }
    let propriedades = novas_propriedades(base, seed)?;
    let (nome_antigo, antigo) = destino_mundo_antigo(
        base,
        TipoMundoAntigo::Resetado,
        &format!("{mundo}_antigo_{}", carimbo(agora)),
    )?;
    let monumentos = resolver_dentro(base, PASTA_MONUMENTOS)?;
    let guardar = monumentos
        .symlink_metadata()
        .map(|m| m.is_dir())
        .unwrap_or(false);

    fs::rename(&caminho_mundo, &antigo).map_err(|_| {
        String::from("Não foi possível renomear o mundo. Ele está aberto em outro programa?")
    })?;
    let copia = antigo.join(COPIA_MONUMENTOS);
    let desfazer = |erro: String| {
        let _ = fs::remove_dir_all(&copia);
        match fs::rename(&antigo, &caminho_mundo) {
            Ok(()) => erro,
            Err(_) => {
                format!("{erro} O mundo ficou em {nome_antigo}; renomeie de volta para {mundo}.")
            }
        }
    };
    if guardar {
        copiar_pasta(&monumentos, &copia, limites).map_err(desfazer)?;
    }
    if let Some(conteudo) = propriedades {
        gravar_com_copia(base, ARQUIVO, conteudo.as_bytes(), agora).map_err(desfazer)?;
    }
    Ok(Resetado {
        mundo_antigo: nome_antigo,
        monumentos_guardados: guardar,
    })
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::servidor::maliciosas::maliciosas;
    use std::path::PathBuf;
    use std::time::{Duration, UNIX_EPOCH};

    fn pasta_teste(nome: &str) -> PathBuf {
        let p = std::env::temp_dir().join(format!("painel-resetar-{nome}-{}", std::process::id()));
        let _ = fs::remove_dir_all(&p);
        fs::create_dir_all(&p).unwrap();
        p
    }

    fn agora() -> SystemTime {
        UNIX_EPOCH + Duration::from_secs(1_800_000_000)
    }

    fn servidor(nome: &str) -> PathBuf {
        let base = pasta_teste(nome);
        fs::write(
            base.join(ARQUIVO),
            "# comentario\nlevel-name=world\nlevel-seed=123\nmotd=Oi\n",
        )
        .unwrap();
        fs::create_dir_all(base.join("world/region")).unwrap();
        fs::write(base.join("world/level.dat"), "antigo").unwrap();
        fs::write(base.join("world/region/r.0.0.mca"), "regiao").unwrap();
        fs::create_dir_all(base.join("legendary-monuments-data/sub")).unwrap();
        fs::write(
            base.join("legendary-monuments-data/shrine_progress.json"),
            "{\"world_1\":{}}",
        )
        .unwrap();
        fs::write(base.join("legendary-monuments-data/sub/a.json"), "{}").unwrap();
        base
    }

    fn propriedades(base: &Path) -> String {
        fs::read_to_string(base.join(ARQUIVO)).unwrap()
    }

    #[test]
    fn sequencia_completa_com_seed_definida() {
        let base = servidor("completa");
        let r = resetar(
            &base,
            "world",
            &NovaSeed::Definir(" nova_Seed-1 ".into()),
            agora(),
        )
        .unwrap();
        assert!(
            r.mundo_antigo
                .starts_with("backups/mundos-antigos/resetados/world_antigo_")
        );
        assert!(r.monumentos_guardados);
        assert!(!base.join("world").exists());
        let antigo = base.join(&r.mundo_antigo);
        assert_eq!(
            fs::read_to_string(antigo.join("level.dat")).unwrap(),
            "antigo"
        );
        assert_eq!(
            fs::read_to_string(antigo.join("region/r.0.0.mca")).unwrap(),
            "regiao"
        );
        assert_eq!(
            fs::read_to_string(antigo.join("_legendary-monuments-data/shrine_progress.json"))
                .unwrap(),
            "{\"world_1\":{}}"
        );
        assert!(
            antigo
                .join("_legendary-monuments-data/sub/a.json")
                .is_file()
        );
        assert!(
            base.join("legendary-monuments-data/shrine_progress.json")
                .is_file()
        );
        assert_eq!(
            propriedades(&base),
            "# comentario\nlevel-name=world\nlevel-seed=nova_Seed-1\nmotd=Oi\n"
        );
        assert!(base.join("backups/painel").is_dir());
        fs::remove_dir_all(base).unwrap();
    }

    #[test]
    fn manter_nao_mexe_no_server_properties() {
        let base = servidor("manter");
        let antes = propriedades(&base);
        let r = resetar(&base, "world", &NovaSeed::Manter, agora()).unwrap();
        assert!(base.join(&r.mundo_antigo).join("level.dat").is_file());
        assert_eq!(propriedades(&base), antes);
        assert!(!base.join("backups/painel").exists());
        fs::remove_dir_all(base).unwrap();
    }

    #[test]
    fn aleatoria_esvazia_a_seed() {
        let base = servidor("aleatoria");
        resetar(&base, "world", &NovaSeed::Aleatoria, agora()).unwrap();
        assert!(propriedades(&base).contains("\nlevel-seed=\n"));
        fs::remove_dir_all(base).unwrap();
    }

    #[test]
    fn sem_legendary_monuments_so_renomeia() {
        let base = servidor("sem-monumentos");
        fs::remove_dir_all(base.join("legendary-monuments-data")).unwrap();
        let r = resetar(&base, "world", &NovaSeed::Manter, agora()).unwrap();
        assert!(!r.monumentos_guardados);
        assert!(!base.join(&r.mundo_antigo).join(COPIA_MONUMENTOS).exists());
        fs::remove_dir_all(base).unwrap();
    }

    #[test]
    fn falha_na_copia_devolve_o_mundo() {
        let base = servidor("falha-copia");
        let antes = propriedades(&base);
        let pouco = Limites {
            arquivos: 1,
            bytes: LIMITE_BYTES,
        };
        let erro = resetar_com(&base, "world", &NovaSeed::Aleatoria, agora(), pouco).unwrap_err();
        assert!(erro.contains("grandes demais"), "{erro}");
        assert_eq!(
            fs::read_to_string(base.join("world/level.dat")).unwrap(),
            "antigo"
        );
        assert!(!base.join("world").join(COPIA_MONUMENTOS).exists());
        let sobras: Vec<_> = fs::read_dir(base.join("backups/mundos-antigos/resetados"))
            .unwrap()
            .filter_map(|e| e.ok())
            .filter(|e| e.file_name().to_string_lossy().contains("_antigo_"))
            .collect();
        assert!(sobras.is_empty());
        assert_eq!(propriedades(&base), antes);
        fs::remove_dir_all(base).unwrap();
    }

    #[test]
    fn falha_por_tamanho_tambem_devolve_o_mundo() {
        let base = servidor("falha-bytes");
        let pouco = Limites {
            arquivos: LIMITE_ARQUIVOS,
            bytes: 3,
        };
        assert!(resetar_com(&base, "world", &NovaSeed::Manter, agora(), pouco).is_err());
        assert!(base.join("world/level.dat").is_file());
        fs::remove_dir_all(base).unwrap();
    }

    #[test]
    fn seed_invalida_nao_mexe_em_nada() {
        let base = servidor("seed-ruim");
        for ruim in [
            "",
            "   ",
            "a b",
            "x=1",
            "a\nlevel-name=../fora",
            "ç;rm",
            &"9".repeat(65),
        ] {
            assert!(
                resetar(&base, "world", &NovaSeed::Definir(ruim.into()), agora()).is_err(),
                "{ruim:?}"
            );
        }
        assert!(base.join("world/level.dat").is_file());
        assert!(propriedades(&base).contains("level-seed=123"));
        fs::remove_dir_all(base).unwrap();
    }

    #[test]
    fn seed_aceita_letras_e_limite() {
        assert_eq!(validar_seed("-42").unwrap(), "-42");
        assert_eq!(validar_seed("Pokémon").unwrap(), "Pokémon");
        assert!(validar_seed(&"a".repeat(SEED_MAXIMO)).is_ok());
    }

    #[test]
    fn mundo_inexistente_ou_arquivo_e_recusado() {
        let base = servidor("inexistente");
        assert!(resetar(&base, "outro", &NovaSeed::Manter, agora()).is_err());
        fs::write(base.join("arquivo"), "x").unwrap();
        assert!(resetar(&base, "arquivo", &NovaSeed::Manter, agora()).is_err());
        fs::remove_dir_all(base).unwrap();
    }

    #[test]
    fn destino_existente_e_recusado() {
        let base = servidor("destino");
        let nome = format!("world_antigo_{}", carimbo(agora()));
        fs::create_dir_all(base.join("backups/mundos-antigos/resetados").join(&nome)).unwrap();
        assert!(resetar(&base, "world", &NovaSeed::Manter, agora()).is_err());
        assert!(base.join("world/level.dat").is_file());
        fs::remove_dir_all(base).unwrap();
    }

    #[test]
    fn sem_server_properties_so_recusa_se_a_seed_muda() {
        let base = servidor("sem-props");
        fs::remove_file(base.join(ARQUIVO)).unwrap();
        assert!(resetar(&base, "world", &NovaSeed::Aleatoria, agora()).is_err());
        assert!(base.join("world/level.dat").is_file());
        assert!(resetar(&base, "world", &NovaSeed::Manter, agora()).is_ok());
        fs::remove_dir_all(base).unwrap();
    }

    #[test]
    fn server_properties_grande_demais_e_recusado() {
        let base = servidor("props-grande");
        fs::write(base.join(ARQUIVO), "a".repeat(LEITURA_MAXIMA as usize + 1)).unwrap();
        assert!(resetar(&base, "world", &NovaSeed::Aleatoria, agora()).is_err());
        assert!(base.join("world/level.dat").is_file());
        fs::remove_dir_all(base).unwrap();
    }

    #[test]
    fn seguranca_nomes_de_mundo_maliciosos() {
        let base = servidor("maliciosos");
        for nome in maliciosas("caminhos") {
            assert!(
                resetar(&base, &nome, &NovaSeed::Manter, agora()).is_err(),
                "{nome:?}"
            );
        }
        assert!(base.join("world/level.dat").is_file());
        fs::remove_dir_all(base).unwrap();
    }

    #[test]
    fn seed_vem_do_json_da_tela() {
        let manter: NovaSeed = serde_json::from_str(r#"{"tipo":"manter"}"#).unwrap();
        assert_eq!(manter, NovaSeed::Manter);
        let aleatoria: NovaSeed = serde_json::from_str(r#"{"tipo":"aleatoria"}"#).unwrap();
        assert_eq!(aleatoria, NovaSeed::Aleatoria);
        let definir: NovaSeed = serde_json::from_str(r#"{"tipo":"definir","valor":"7"}"#).unwrap();
        assert_eq!(definir, NovaSeed::Definir("7".into()));
        assert!(serde_json::from_str::<NovaSeed>(r#"{"tipo":"apagar"}"#).is_err());
        assert_eq!(descrever(&manter), "seed mantida");
        assert_eq!(descrever(&aleatoria), "seed aleatória");
        assert_eq!(descrever(&definir), "seed definida");
    }
}
