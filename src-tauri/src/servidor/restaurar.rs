//! Restaurar um backup `.zip` do Textile com segurança.
//!
//! 1. O zip inteiro é conferido antes de mexer em qualquer coisa: nenhum caminho pode sair da
//!    pasta (`../`, absoluto, unidade do Windows), nenhum link, no máximo [`LIMITE_ARQUIVOS`]
//!    arquivos e [`LIMITE_TOTAL_BYTES`] descompactados, sem taxa de compressão absurda (zip bomb),
//!    e precisa ter o `level.dat` do mundo.
//! 2. Extrai numa pasta nova ao lado do mundo (`<mundo>_restaurando_<data>`), conferindo que cada
//!    arquivo não passa do tamanho declarado.
//! 3. Só então guarda o mundo atual em
//!    `backups/mundos-antigos/antes-de-restaurar/<mundo>_antes_restaurar_<data>` e põe a pasta
//!    nova no lugar. Se algo falhar, a pasta nova é apagada e o mundo atual continua onde estava.

use std::fs::{self, File};
use std::io::{self, Read, Seek, Write};
use std::path::{Component, Path, PathBuf};
use std::time::SystemTime;

use serde::Serialize;
use zip::ZipArchive;

use crate::seguranca::caminho::resolver_dentro;
use crate::servidor::copia::{TipoMundoAntigo, carimbo, destino_mundo_antigo};

/// Soma máxima dos tamanhos descompactados.
pub const LIMITE_TOTAL_BYTES: u64 = 64 * 1024 * 1024 * 1024;
/// Número máximo de entradas no zip.
pub const LIMITE_ARQUIVOS: usize = 200_000;
/// Acima de 1 MiB, um arquivo não pode descompactar mais de 1000 vezes o tamanho compactado.
pub const RAZAO_MAXIMA: u64 = 1_000;
const RAZAO_A_PARTIR_DE: u64 = 1024 * 1024;

/// Progresso da extração, emitido para a tela.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Progresso {
    pub feito_bytes: u64,
    pub total_bytes: u64,
}

/// Resultado da restauração: onde ficou o mundo anterior (se havia um).
#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Restaurado {
    pub mundo_anterior: Option<String>,
}

/// Limites da conferência (os padrões valem em produção; os testes usam limites pequenos).
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub struct Limites {
    pub arquivos: usize,
    pub total_bytes: u64,
}

impl Limites {
    pub const PADRAO: Self = Self {
        arquivos: LIMITE_ARQUIVOS,
        total_bytes: LIMITE_TOTAL_BYTES,
    };
}

/// O que a conferência descobriu sobre o zip.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct Plano {
    /// Pasta de cima a tirar dos nomes (`world/`), quando o zip guarda o mundo dentro dela.
    pub prefixo: String,
    pub total_bytes: u64,
    pub arquivos: usize,
}

/// Nome da entrada só com partes normais, separadas por `/`.
fn nome_seguro(caminho: &Path) -> Option<String> {
    let mut partes = Vec::new();
    for parte in caminho.components() {
        match parte {
            Component::Normal(p) => partes.push(p.to_str()?.to_string()),
            _ => return None,
        }
    }
    (!partes.is_empty()).then(|| partes.join("/"))
}

/// Nome cru que nenhum backup legítimo tem: absoluto, com `..` ou com unidade do Windows. O
/// `enclosed_name` do crate já neutraliza alguns (tira a `/` do começo), mas aqui recusamos.
fn nome_cru_suspeito(nome: &str) -> bool {
    let b = nome.as_bytes();
    nome.starts_with(['/', '\\'])
        || nome.split(['/', '\\']).any(|parte| parte == "..")
        || (b.len() >= 2 && b[1] == b':')
        || nome.contains('\0')
}

/// Confere o zip inteiro sem extrair nada.
pub fn planejar<R: Read + Seek>(
    zip: &mut ZipArchive<R>,
    limites: Limites,
) -> Result<Plano, String> {
    if zip.len() > limites.arquivos {
        return Err(format!(
            "O backup tem arquivos demais (mais de {}); restauração recusada.",
            limites.arquivos
        ));
    }
    let mut total = 0u64;
    let mut nomes = Vec::with_capacity(zip.len());
    for i in 0..zip.len() {
        let entrada = zip
            .by_index_raw(i)
            .map_err(|_| String::from("O arquivo do backup está corrompido."))?;
        if nome_cru_suspeito(&String::from_utf8_lossy(entrada.name_raw())) {
            return Err(
                "O backup tem caminhos fora da pasta do mundo; restauração recusada.".into(),
            );
        }
        let nome = entrada
            .enclosed_name()
            .as_deref()
            .and_then(nome_seguro)
            .ok_or_else(|| {
                String::from("O backup tem caminhos fora da pasta do mundo; restauração recusada.")
            })?;
        if entrada.is_symlink() {
            return Err("O backup tem links; restauração recusada.".into());
        }
        let tamanho = entrada.size();
        if tamanho > RAZAO_A_PARTIR_DE && tamanho / entrada.compressed_size().max(1) > RAZAO_MAXIMA
        {
            return Err("O backup parece uma bomba de compressão; restauração recusada.".into());
        }
        total = total
            .checked_add(tamanho)
            .filter(|t| *t <= limites.total_bytes)
            .ok_or_else(|| String::from("O backup é grande demais para restaurar pelo painel."))?;
        nomes.push((nome, entrada.is_dir()));
    }
    let prefixo = if nomes.iter().any(|(n, dir)| !dir && n == "level.dat") {
        String::new()
    } else {
        let pasta = nomes.iter().find_map(|(n, dir)| {
            let (pasta, resto) = n.split_once('/')?;
            (!dir && resto == "level.dat").then(|| format!("{pasta}/"))
        });
        match pasta {
            Some(p)
                if nomes
                    .iter()
                    .all(|(n, _)| n.starts_with(&p) || format!("{n}/") == p) =>
            {
                p
            }
            _ => {
                return Err(
                    "Esse arquivo não parece um backup do mundo: falta o level.dat.".into(),
                );
            }
        }
    };
    Ok(Plano {
        prefixo,
        total_bytes: total,
        arquivos: nomes.len(),
    })
}

/// Extrai o zip já conferido para `destino` (uma pasta nova e vazia).
pub fn extrair<R: Read + Seek>(
    zip: &mut ZipArchive<R>,
    plano: &Plano,
    destino: &Path,
    mut progresso: impl FnMut(Progresso),
) -> Result<(), String> {
    let mut feito = 0u64;
    let mut ultimo_aviso = 0u64;
    let passo = (plano.total_bytes / 100).max(1);
    progresso(Progresso {
        feito_bytes: 0,
        total_bytes: plano.total_bytes,
    });
    for i in 0..zip.len() {
        let mut entrada = zip
            .by_index(i)
            .map_err(|_| String::from("O arquivo do backup está corrompido."))?;
        let nome = entrada
            .enclosed_name()
            .as_deref()
            .and_then(nome_seguro)
            .ok_or_else(|| String::from("O backup tem caminhos fora da pasta do mundo."))?;
        let Some(relativo) = nome.strip_prefix(&plano.prefixo).filter(|r| !r.is_empty()) else {
            continue;
        };
        let alvo: PathBuf = destino.join(relativo);
        if entrada.is_dir() {
            fs::create_dir_all(&alvo).map_err(|_| erro_escrita())?;
            continue;
        }
        if let Some(pasta) = alvo.parent() {
            fs::create_dir_all(pasta).map_err(|_| erro_escrita())?;
        }
        let declarado = entrada.size();
        let mut saida = File::create_new(&alvo).map_err(|_| erro_escrita())?;
        let copiado = io::copy(&mut (&mut entrada).take(declarado + 1), &mut saida)
            .map_err(|_| String::from("O arquivo do backup está corrompido."))?;
        if copiado > declarado {
            return Err("O backup mente o tamanho de um arquivo; restauração recusada.".into());
        }
        saida.flush().map_err(|_| erro_escrita())?;
        feito = feito.saturating_add(copiado);
        if feito > plano.total_bytes {
            return Err("O backup é maior do que diz; restauração recusada.".into());
        }
        if feito - ultimo_aviso >= passo {
            ultimo_aviso = feito;
            progresso(Progresso {
                feito_bytes: feito,
                total_bytes: plano.total_bytes,
            });
        }
    }
    progresso(Progresso {
        feito_bytes: plano.total_bytes,
        total_bytes: plano.total_bytes,
    });
    Ok(())
}

fn erro_escrita() -> String {
    "Não foi possível gravar os arquivos do mundo restaurado.".into()
}

/// Nome do mundo do `server.properties`: uma pasta só, dentro do servidor.
pub(crate) fn validar_mundo(base: &Path, mundo: &str) -> Result<PathBuf, String> {
    if mundo.is_empty() || mundo.contains(['/', '\\']) {
        return Err("O nome do mundo no server.properties é inválido.".into());
    }
    resolver_dentro(base, mundo)
}

/// Restaura `zip` no lugar do mundo. Quem chama garante que o servidor está desligado.
pub fn restaurar(
    base: &Path,
    mundo: &str,
    zip: &Path,
    agora: SystemTime,
    progresso: impl FnMut(Progresso),
) -> Result<Restaurado, String> {
    let caminho_mundo = validar_mundo(base, mundo)?;
    let arquivo = File::open(zip).map_err(|_| String::from("Esse backup não existe mais."))?;
    let mut leitor = ZipArchive::new(io::BufReader::new(arquivo))
        .map_err(|_| String::from("Esse arquivo não é um zip válido."))?;
    let plano = planejar(&mut leitor, Limites::PADRAO)?;

    let marca = carimbo(agora);
    let nome_temporario = format!("{mundo}_restaurando_{marca}");
    let temporario = resolver_dentro(base, &nome_temporario)?;
    fs::create_dir(&temporario).map_err(|_| erro_escrita())?;
    let desfazer = |erro: String| {
        let _ = fs::remove_dir_all(&temporario);
        erro
    };
    extrair(&mut leitor, &plano, &temporario, progresso).map_err(desfazer)?;

    let anterior = if caminho_mundo.symlink_metadata().is_ok() {
        let (nome, destino) = destino_mundo_antigo(
            base,
            TipoMundoAntigo::AntesDeRestaurar,
            &format!("{mundo}_antes_restaurar_{marca}"),
        )
        .map_err(desfazer)?;
        fs::rename(&caminho_mundo, &destino).map_err(|_| {
            desfazer(
                "Não foi possível guardar o mundo atual (algum programa está com ele aberto?)."
                    .into(),
            )
        })?;
        Some((nome, destino))
    } else {
        None
    };
    if fs::rename(&temporario, &caminho_mundo).is_err() {
        if let Some((_, destino)) = &anterior {
            let _ = fs::rename(destino, &caminho_mundo);
        }
        return Err(desfazer(
            "Não foi possível pôr o mundo restaurado no lugar; o mundo atual foi mantido.".into(),
        ));
    }
    Ok(Restaurado {
        mundo_anterior: anterior.map(|(nome, _)| nome),
    })
}

#[cfg(test)]
mod testes {
    use super::*;
    use std::io::Cursor;
    use std::time::{Duration, UNIX_EPOCH};
    use zip::write::SimpleFileOptions;
    use zip::{CompressionMethod, ZipWriter};

    struct Pasta(PathBuf);
    impl Pasta {
        fn nova(nome: &str) -> Self {
            let p = std::env::temp_dir()
                .join(format!("painel-restaurar-{nome}-{}", std::process::id()));
            let _ = fs::remove_dir_all(&p);
            fs::create_dir_all(&p).unwrap();
            Self(p)
        }
        fn arquivo(&self, relativo: &str, conteudo: &[u8]) {
            let c = self.0.join(relativo);
            fs::create_dir_all(c.parent().unwrap()).unwrap();
            fs::write(c, conteudo).unwrap();
        }
        fn ler(&self, relativo: &str) -> String {
            fs::read_to_string(self.0.join(relativo)).unwrap()
        }
    }
    impl Drop for Pasta {
        fn drop(&mut self) {
            let _ = fs::remove_dir_all(&self.0);
        }
    }

    fn zip_com(entradas: &[(&str, &[u8])], metodo: CompressionMethod) -> Vec<u8> {
        let mut escritor = ZipWriter::new(Cursor::new(Vec::new()));
        let opcoes = SimpleFileOptions::default().compression_method(metodo);
        for (nome, conteudo) in entradas {
            if nome.ends_with('/') {
                escritor.add_directory(*nome, opcoes).unwrap();
            } else {
                escritor.start_file(*nome, opcoes).unwrap();
                escritor.write_all(conteudo).unwrap();
            }
        }
        escritor.finish().unwrap().into_inner()
    }

    fn mundo_de_teste() -> Vec<u8> {
        zip_com(
            &[
                ("level.dat", b"novo"),
                ("region/", b""),
                ("region/r.0.0.mca", &[7u8; 5000]),
                ("playerdata/abc.dat", b"jogador"),
            ],
            CompressionMethod::Deflated,
        )
    }

    fn agora() -> SystemTime {
        UNIX_EPOCH + Duration::from_secs(1_796_900_000)
    }

    #[test]
    fn restaura_com_zip_de_teste() {
        let t = Pasta::nova("ok");
        t.arquivo("world/level.dat", b"antigo");
        t.arquivo("world/region/r.9.9.mca", b"x");
        t.arquivo("backup/b.zip", &mundo_de_teste());
        let mut avisos = Vec::new();
        let r = restaurar(&t.0, "world", &t.0.join("backup/b.zip"), agora(), |p| {
            avisos.push(p)
        })
        .unwrap();
        let anterior = r.mundo_anterior.unwrap();
        assert!(
            anterior.starts_with(
                "backups/mundos-antigos/antes-de-restaurar/world_antes_restaurar_2026-"
            ),
            "{anterior}"
        );
        assert_eq!(t.ler("world/level.dat"), "novo");
        assert_eq!(t.ler("world/playerdata/abc.dat"), "jogador");
        assert_eq!(
            fs::read(t.0.join("world/region/r.0.0.mca")).unwrap().len(),
            5000
        );
        assert!(!t.0.join("world/region/r.9.9.mca").exists());
        assert_eq!(t.ler(&format!("{anterior}/level.dat")), "antigo");
        assert_eq!(avisos.first().unwrap().feito_bytes, 0);
        let ultimo = avisos.last().unwrap();
        assert_eq!(ultimo.feito_bytes, ultimo.total_bytes);
        assert_eq!(ultimo.total_bytes, 4 + 5000 + 7);
        assert!(
            !fs::read_dir(&t.0)
                .unwrap()
                .flatten()
                .any(|e| e.file_name().to_string_lossy().contains("restaurando"))
        );
    }

    #[test]
    fn zip_com_a_pasta_do_mundo_dentro_e_sem_mundo_atual() {
        let t = Pasta::nova("prefixo");
        t.arquivo(
            "b.zip",
            &zip_com(
                &[
                    ("world/", b""),
                    ("world/level.dat", b"novo"),
                    ("world/region/r.0.0.mca", b"r"),
                ],
                CompressionMethod::Stored,
            ),
        );
        let r = restaurar(&t.0, "world", &t.0.join("b.zip"), agora(), |_| {}).unwrap();
        assert_eq!(r.mundo_anterior, None);
        assert_eq!(t.ler("world/level.dat"), "novo");
        assert_eq!(t.ler("world/region/r.0.0.mca"), "r");
    }

    #[test]
    fn falha_no_meio_volta_ao_mundo_anterior() {
        let t = Pasta::nova("falha");
        t.arquivo("world/level.dat", b"antigo");
        // Zip guardado sem compressão e com um byte trocado no segundo arquivo: o CRC não bate
        // no meio da extração.
        let mut bytes = zip_com(
            &[
                ("level.dat", b"novo"),
                ("region/r.0.0.mca", b"conteudo-original-do-arquivo"),
            ],
            CompressionMethod::Stored,
        );
        let posicao = bytes.windows(8).position(|w| w == b"conteudo").unwrap();
        bytes[posicao] = b'X';
        t.arquivo("b.zip", &bytes);
        let erro = restaurar(&t.0, "world", &t.0.join("b.zip"), agora(), |_| {}).unwrap_err();
        assert!(erro.contains("corrompido"), "{erro}");
        assert_eq!(t.ler("world/level.dat"), "antigo");
        let nomes: Vec<String> = fs::read_dir(&t.0)
            .unwrap()
            .flatten()
            .map(|e| e.file_name().to_string_lossy().into_owned())
            .collect();
        assert!(
            nomes
                .iter()
                .all(|n| !n.contains("restaurando") && !n.contains("antes_restaurar")),
            "{nomes:?}"
        );
    }

    #[test]
    fn sem_level_dat_e_recusado() {
        let t = Pasta::nova("sem-level");
        t.arquivo("world/level.dat", b"antigo");
        t.arquivo(
            "b.zip",
            &zip_com(&[("config/x.toml", b"a")], CompressionMethod::Stored),
        );
        assert!(
            restaurar(&t.0, "world", &t.0.join("b.zip"), agora(), |_| {})
                .unwrap_err()
                .contains("level.dat")
        );
        t.arquivo(
            "c.zip",
            &zip_com(
                &[("world/level.dat", b"a"), ("outra/x", b"b")],
                CompressionMethod::Stored,
            ),
        );
        assert!(restaurar(&t.0, "world", &t.0.join("c.zip"), agora(), |_| {}).is_err());
        t.arquivo("d.txt", b"nao sou zip");
        assert!(
            restaurar(&t.0, "world", &t.0.join("d.txt"), agora(), |_| {})
                .unwrap_err()
                .contains("zip")
        );
        assert_eq!(t.ler("world/level.dat"), "antigo");
    }

    fn plano_de(bytes: Vec<u8>) -> Result<Plano, String> {
        planejar(
            &mut ZipArchive::new(Cursor::new(bytes)).map_err(|e| e.to_string())?,
            Limites::PADRAO,
        )
    }

    /// Zip com nomes crus (o `ZipWriter` recusaria alguns), montado à mão no formato Stored.
    fn zip_cru(entradas: &[(&str, &[u8])]) -> Vec<u8> {
        let mut saida = Vec::new();
        let mut central = Vec::new();
        for (nome, conteudo) in entradas {
            let deslocamento = saida.len() as u32;
            let crc = crc32(conteudo);
            let cab = |assinatura: u32| assinatura.to_le_bytes().to_vec();
            let mut local = cab(0x0403_4b50);
            local.extend_from_slice(&[20, 0, 0, 0, 0, 0, 0, 0, 0, 0]);
            local.extend_from_slice(&crc.to_le_bytes());
            local.extend_from_slice(&(conteudo.len() as u32).to_le_bytes());
            local.extend_from_slice(&(conteudo.len() as u32).to_le_bytes());
            local.extend_from_slice(&(nome.len() as u16).to_le_bytes());
            local.extend_from_slice(&0u16.to_le_bytes());
            local.extend_from_slice(nome.as_bytes());
            local.extend_from_slice(conteudo);
            saida.extend_from_slice(&local);
            let mut c = cab(0x0201_4b50);
            c.extend_from_slice(&[20, 0, 20, 0, 0, 0, 0, 0, 0, 0, 0, 0]);
            c.extend_from_slice(&crc.to_le_bytes());
            c.extend_from_slice(&(conteudo.len() as u32).to_le_bytes());
            c.extend_from_slice(&(conteudo.len() as u32).to_le_bytes());
            c.extend_from_slice(&(nome.len() as u16).to_le_bytes());
            c.extend_from_slice(&[0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0]);
            c.extend_from_slice(&deslocamento.to_le_bytes());
            c.extend_from_slice(nome.as_bytes());
            central.extend_from_slice(&c);
        }
        let inicio = saida.len() as u32;
        saida.extend_from_slice(&central);
        saida.extend_from_slice(&0x0605_4b50u32.to_le_bytes());
        saida.extend_from_slice(&[0, 0, 0, 0]);
        saida.extend_from_slice(&(entradas.len() as u16).to_le_bytes());
        saida.extend_from_slice(&(entradas.len() as u16).to_le_bytes());
        saida.extend_from_slice(&(central.len() as u32).to_le_bytes());
        saida.extend_from_slice(&inicio.to_le_bytes());
        saida.extend_from_slice(&0u16.to_le_bytes());
        saida
    }

    fn crc32(dados: &[u8]) -> u32 {
        let mut crc = !0u32;
        for &b in dados {
            crc ^= u32::from(b);
            for _ in 0..8 {
                crc = if crc & 1 != 0 {
                    (crc >> 1) ^ 0xEDB8_8320
                } else {
                    crc >> 1
                };
            }
        }
        !crc
    }

    #[test]
    fn seguranca_zip_slip() {
        for nome in [
            "../fora.txt",
            "../../etc/passwd",
            "/etc/passwd",
            "C:/Windows/win.ini",
            "C:\\Windows\\win.ini",
            "..\\fora.txt",
            "world/../../fora.txt",
        ] {
            let bytes = zip_cru(&[("level.dat", b"a"), (nome, b"mal")]);
            assert!(plano_de(bytes).is_err(), "{nome}");
        }
        assert!(plano_de(zip_cru(&[("level.dat", b"a"), ("region/r.mca", b"b")])).is_ok());
    }

    #[test]
    fn seguranca_zip_slip_nao_escreve_fora() {
        let t = Pasta::nova("slip");
        t.arquivo("world/level.dat", b"antigo");
        t.arquivo(
            "b.zip",
            &zip_cru(&[
                ("level.dat", b"a"),
                ("../server.properties", b"motd=hackeado"),
            ]),
        );
        t.arquivo("server.properties", b"motd=ok");
        assert!(restaurar(&t.0, "world", &t.0.join("b.zip"), agora(), |_| {}).is_err());
        assert_eq!(t.ler("server.properties"), "motd=ok");
        assert_eq!(t.ler("world/level.dat"), "antigo");
    }

    #[test]
    fn seguranca_links_recusados() {
        let mut escritor = ZipWriter::new(Cursor::new(Vec::new()));
        let opcoes = SimpleFileOptions::default();
        escritor.start_file("level.dat", opcoes).unwrap();
        escritor.write_all(b"a").unwrap();
        escritor.add_symlink("region", "/etc", opcoes).unwrap();
        let bytes = escritor.finish().unwrap().into_inner();
        assert!(plano_de(bytes).unwrap_err().contains("links"));
    }

    #[test]
    fn seguranca_zip_bomb() {
        // 8 MiB de zeros viram poucos KB: taxa muito acima de 1000.
        let zeros = vec![0u8; 8 * 1024 * 1024];
        let bomba = zip_com(
            &[("level.dat", b"a"), ("region/r.mca", &zeros)],
            CompressionMethod::Deflated,
        );
        assert!(plano_de(bomba).unwrap_err().contains("bomba"));
        // Arquivo pequeno muito compressível não é bomba.
        let pequeno = vec![0u8; 512 * 1024];
        assert!(
            plano_de(zip_com(
                &[("level.dat", b"a"), ("x", &pequeno)],
                CompressionMethod::Deflated
            ))
            .is_ok()
        );
    }

    #[test]
    fn seguranca_limites_de_tamanho_e_quantidade() {
        let plano = plano_de(mundo_de_teste()).unwrap();
        assert_eq!(plano.arquivos, 4);
        assert_eq!(plano.total_bytes, 5011);
        let abrir = || ZipArchive::new(Cursor::new(mundo_de_teste())).unwrap();
        let poucos = Limites {
            arquivos: 3,
            total_bytes: LIMITE_TOTAL_BYTES,
        };
        assert!(
            planejar(&mut abrir(), poucos)
                .unwrap_err()
                .contains("arquivos demais")
        );
        let pequeno = Limites {
            arquivos: LIMITE_ARQUIVOS,
            total_bytes: 5010,
        };
        assert!(
            planejar(&mut abrir(), pequeno)
                .unwrap_err()
                .contains("grande demais")
        );
        let justo = Limites {
            arquivos: 4,
            total_bytes: 5011,
        };
        assert!(planejar(&mut abrir(), justo).is_ok());
        assert_eq!(Limites::PADRAO.arquivos, 200_000);
    }

    #[test]
    fn seguranca_nome_do_mundo_validado() {
        let t = Pasta::nova("mundo");
        t.arquivo("b.zip", &mundo_de_teste());
        for mundo in ["", "../fora", "a/b", "C:\\x", "..", "CON"] {
            assert!(
                restaurar(&t.0, mundo, &t.0.join("b.zip"), agora(), |_| {}).is_err(),
                "{mundo}"
            );
        }
    }
}
