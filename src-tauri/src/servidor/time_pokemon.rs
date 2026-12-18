//! Time Pokémon do jogador pelo arquivo do Cobblemon
//! (`<mundo>/pokemon/playerpartystore/<2 primeiros do UUID>/<UUID>.dat`, NBT em gzip). O
//! Cobblemon só grava o arquivo quando o jogador sai e no salvamento automático, então o time é
//! o do último salvamento.
//!
//! Só lê dentro da pasta do mundo, com o UUID validado, e com limites: 256 KB no disco, 1 MB
//! descompactado e 32 níveis de NBT. Um arquivo fora disso é recusado, nunca lido pela metade.

use std::collections::BTreeMap;
use std::fs;
use std::io::Read;
use std::path::{Path, PathBuf};

use flate2::read::GzDecoder;

use crate::servidor::jogadores_online::{TimePokemon, uuid_valido};
use crate::servidor::validacao::NomeJogador;

const MAXIMO_ARQUIVO: u64 = 256 * 1024;
const MAXIMO_DESCOMPACTADO: usize = 1024 * 1024;
const PROFUNDIDADE_MAXIMA: usize = 32;
const VAGAS_DO_TIME: usize = 6;
const MAXIMO_USERCACHE: u64 = 1024 * 1024;

/// Valor NBT. Só o que o time usa guarda o conteúdo; o resto é pulado.
#[derive(Debug, Clone, PartialEq)]
pub enum Tag {
    Inteiro(i64),
    Texto(String),
    Lista(Vec<Tag>),
    Composto(BTreeMap<String, Tag>),
    Outro,
}

struct Leitor<'a> {
    dados: &'a [u8],
    pos: usize,
}

fn erro() -> String {
    String::from("O arquivo do time está estragado.")
}

impl Leitor<'_> {
    fn bytes(&mut self, n: usize) -> Result<&[u8], String> {
        let fim = self.pos.checked_add(n).ok_or_else(erro)?;
        let parte = self.dados.get(self.pos..fim).ok_or_else(erro)?;
        self.pos = fim;
        Ok(parte)
    }

    fn u8(&mut self) -> Result<u8, String> {
        Ok(self.bytes(1)?[0])
    }

    fn i16(&mut self) -> Result<i16, String> {
        let b = self.bytes(2)?;
        Ok(i16::from_be_bytes([b[0], b[1]]))
    }

    fn i32(&mut self) -> Result<i32, String> {
        let b = self.bytes(4)?;
        Ok(i32::from_be_bytes([b[0], b[1], b[2], b[3]]))
    }

    fn i64(&mut self) -> Result<i64, String> {
        let b = self.bytes(8)?;
        let mut v = [0; 8];
        v.copy_from_slice(b);
        Ok(i64::from_be_bytes(v))
    }

    fn texto(&mut self) -> Result<String, String> {
        let n = usize::from(u16::from_be_bytes([self.u8()?, self.u8()?]));
        Ok(String::from_utf8_lossy(self.bytes(n)?).into_owned())
    }

    /// Tamanho de lista ou array: nunca negativo nem maior que o que sobra do arquivo.
    fn tamanho(&mut self, por_item: usize) -> Result<usize, String> {
        let n = usize::try_from(self.i32()?).map_err(|_| erro())?;
        let sobra = self.dados.len() - self.pos;
        if n.checked_mul(por_item.max(1)).is_none_or(|t| t > sobra) {
            return Err(erro());
        }
        Ok(n)
    }

    fn valor(&mut self, tipo: u8, profundidade: usize) -> Result<Tag, String> {
        if profundidade > PROFUNDIDADE_MAXIMA {
            return Err(erro());
        }
        Ok(match tipo {
            1 => Tag::Inteiro(i64::from(self.u8()? as i8)),
            2 => Tag::Inteiro(i64::from(self.i16()?)),
            3 => Tag::Inteiro(i64::from(self.i32()?)),
            4 => Tag::Inteiro(self.i64()?),
            5 => {
                self.bytes(4)?;
                Tag::Outro
            }
            6 => {
                self.bytes(8)?;
                Tag::Outro
            }
            7 | 11 | 12 => {
                let tamanho = match tipo {
                    7 => 1,
                    11 => 4,
                    _ => 8,
                };
                let n = self.tamanho(tamanho)?;
                self.bytes(n * tamanho)?;
                Tag::Outro
            }
            8 => Tag::Texto(self.texto()?),
            9 => {
                let tipo_item = self.u8()?;
                let n = self.tamanho(1)?;
                if tipo_item == 0 && n > 0 {
                    return Err(erro());
                }
                let itens = (0..n)
                    .map(|_| self.valor(tipo_item, profundidade + 1))
                    .collect::<Result<_, _>>()?;
                Tag::Lista(itens)
            }
            10 => {
                let mut campos = BTreeMap::new();
                loop {
                    let tipo_campo = self.u8()?;
                    if tipo_campo == 0 {
                        break;
                    }
                    let nome = self.texto()?;
                    campos.insert(nome, self.valor(tipo_campo, profundidade + 1)?);
                }
                Tag::Composto(campos)
            }
            _ => return Err(erro()),
        })
    }
}

/// Lê o NBT já descompactado: um composto na raiz.
pub fn ler_nbt(dados: &[u8]) -> Result<BTreeMap<String, Tag>, String> {
    let mut leitor = Leitor { dados, pos: 0 };
    if leitor.u8()? != 10 {
        return Err(erro());
    }
    leitor.texto()?;
    match leitor.valor(10, 0)? {
        Tag::Composto(campos) => Ok(campos),
        _ => Err(erro()),
    }
}

/// `cobblemon:mr_mime` vira `Mr Mime`.
fn nome_da_especie(especie: &str) -> String {
    let nome = especie.rsplit(':').next().unwrap_or(especie);
    nome.split(['_', '-'])
        .filter(|p| !p.is_empty())
        .map(|p| {
            let mut letras = p.chars();
            letras.next().map_or_else(String::new, |c| {
                c.to_uppercase().chain(letras).collect::<String>()
            })
        })
        .collect::<Vec<_>>()
        .join(" ")
}

/// Quantos Pokémon há nas vagas `Slot0` a `Slot5` e o de maior nível.
pub fn time_do_nbt(raiz: &BTreeMap<String, Tag>) -> TimePokemon {
    let mut quantidade = 0;
    let mut melhor: Option<(i64, String)> = None;
    for vaga in 0..VAGAS_DO_TIME {
        let Some(Tag::Composto(pokemon)) = raiz.get(&format!("Slot{vaga}")) else {
            continue;
        };
        quantidade += 1;
        let Some(Tag::Texto(especie)) = pokemon.get("Species") else {
            continue;
        };
        let nivel = match pokemon.get("Level") {
            Some(Tag::Inteiro(n)) => *n,
            _ => 0,
        };
        let nome = nome_da_especie(especie);
        if !nome.is_empty() && melhor.as_ref().is_none_or(|(n, _)| nivel > *n) {
            melhor = Some((nivel, nome));
        }
    }
    TimePokemon {
        quantidade,
        destaque: melhor.map(|(nivel, nome)| {
            if nivel > 0 {
                format!("{nome} nv. {nivel}")
            } else {
                nome
            }
        }),
    }
}

/// Caminho do arquivo do time. Só com UUID válido, então não sai da pasta do mundo.
pub fn caminho_do_time(mundo: &Path, uuid: &str) -> Option<PathBuf> {
    uuid_valido(uuid).then(|| {
        mundo
            .join("pokemon")
            .join("playerpartystore")
            .join(&uuid[..2])
            .join(format!("{uuid}.dat"))
    })
}

/// Time do jogador pelo arquivo do último salvamento. `Ok(None)`: o jogador ainda não tem
/// arquivo (nunca salvou).
pub fn ler_time(mundo: &Path, uuid: &str) -> Result<Option<TimePokemon>, String> {
    let caminho = caminho_do_time(mundo, uuid).ok_or_else(|| String::from("UUID inválido."))?;
    let Ok(info) = fs::symlink_metadata(&caminho) else {
        return Ok(None);
    };
    if !info.is_file() || info.len() > MAXIMO_ARQUIVO {
        return Err("O arquivo do time não é um arquivo comum ou é grande demais.".into());
    }
    // Uma pasta do caminho trocada por um atalho não leva a leitura para fora do mundo.
    let real = fs::canonicalize(&caminho).map_err(|_| erro())?;
    let raiz = fs::canonicalize(mundo).map_err(|_| erro())?;
    if !real.starts_with(&raiz) {
        return Err("O arquivo do time está fora da pasta do mundo.".into());
    }
    let compactado = fs::read(&real).map_err(|_| erro())?;
    let mut dados = Vec::new();
    GzDecoder::new(compactado.as_slice())
        .take(MAXIMO_DESCOMPACTADO as u64 + 1)
        .read_to_end(&mut dados)
        .map_err(|_| erro())?;
    if dados.len() > MAXIMO_DESCOMPACTADO {
        return Err("O arquivo do time é grande demais.".into());
    }
    Ok(Some(time_do_nbt(&ler_nbt(&dados)?)))
}

/// UUID do jogador no `usercache.json` do servidor (quem já entrou alguma vez).
pub fn uuid_no_usercache(servidor: &Path, nome: &NomeJogador) -> Option<String> {
    let caminho = servidor.join("usercache.json");
    let info = fs::symlink_metadata(&caminho).ok()?;
    if !info.is_file() || info.len() > MAXIMO_USERCACHE {
        return None;
    }
    let lista: Vec<serde_json::Value> =
        serde_json::from_str(&fs::read_to_string(caminho).ok()?).ok()?;
    lista.iter().find_map(|e| {
        let mesmo = e["name"]
            .as_str()
            .is_some_and(|n| n.eq_ignore_ascii_case(nome.as_str()));
        let uuid = e["uuid"].as_str()?.to_ascii_lowercase();
        (mesmo && uuid_valido(&uuid)).then_some(uuid)
    })
}

#[cfg(test)]
pub mod testes {
    use super::*;
    use flate2::Compression;
    use flate2::write::GzEncoder;
    use std::io::Write;

    pub const UUID: &str = "0123abcd-0000-4000-8000-00000000abcd";

    fn texto(saida: &mut Vec<u8>, s: &str) {
        saida.extend((s.len() as u16).to_be_bytes());
        saida.extend(s.as_bytes());
    }

    fn campo(saida: &mut Vec<u8>, tipo: u8, nome: &str) {
        saida.push(tipo);
        texto(saida, nome);
    }

    /// NBT de um time com (espécie, nível) em cada vaga, mais campos que o leitor pula.
    pub fn nbt_do_time(pokemon: &[(&str, i32)]) -> Vec<u8> {
        let mut s = Vec::new();
        campo(&mut s, 10, "");
        campo(&mut s, 3, "SlotCount");
        s.extend(6i32.to_be_bytes());
        for (i, (especie, nivel)) in pokemon.iter().enumerate() {
            campo(&mut s, 10, &format!("Slot{i}"));
            campo(&mut s, 8, "Species");
            texto(&mut s, especie);
            campo(&mut s, 3, "Level");
            s.extend(nivel.to_be_bytes());
            campo(&mut s, 1, "Shiny");
            s.push(0);
            campo(&mut s, 5, "ScaleModifier");
            s.extend(1f32.to_be_bytes());
            campo(&mut s, 11, "UUID");
            s.extend(4i32.to_be_bytes());
            s.extend([0u8; 16]);
            campo(&mut s, 9, "MoveSet");
            s.push(10);
            s.extend(1i32.to_be_bytes());
            campo(&mut s, 8, "MoveName");
            texto(&mut s, "tackle");
            s.push(0);
            campo(&mut s, 10, "IVs");
            campo(&mut s, 2, "hp");
            s.extend(31i16.to_be_bytes());
            s.push(0);
            s.push(0);
        }
        s.push(0);
        s
    }

    pub fn gzip(dados: &[u8]) -> Vec<u8> {
        let mut e = GzEncoder::new(Vec::new(), Compression::default());
        e.write_all(dados).unwrap();
        e.finish().unwrap()
    }

    pub fn gravar_time(mundo: &Path, uuid: &str, conteudo: &[u8]) {
        let caminho = caminho_do_time(mundo, uuid).unwrap();
        fs::create_dir_all(caminho.parent().unwrap()).unwrap();
        fs::write(caminho, conteudo).unwrap();
    }

    fn mundo(nome: &str) -> PathBuf {
        let p = std::env::temp_dir().join(format!("painel-time-{nome}-{}", std::process::id()));
        let _ = fs::remove_dir_all(&p);
        fs::create_dir_all(&p).unwrap();
        p
    }

    #[test]
    fn le_o_time_e_o_destaque() {
        let raiz = ler_nbt(&nbt_do_time(&[
            ("cobblemon:dreepy", 30),
            ("cobblemon:corviknight", 42),
            ("cobblemon:mr_mime", 12),
        ]))
        .unwrap();
        assert_eq!(
            time_do_nbt(&raiz),
            TimePokemon {
                quantidade: 3,
                destaque: Some("Corviknight nv. 42".into()),
            }
        );
        assert_eq!(nome_da_especie("cobblemon:mr_mime"), "Mr Mime");
        assert_eq!(nome_da_especie("ho-oh"), "Ho Oh");
        let vazio = ler_nbt(&nbt_do_time(&[])).unwrap();
        assert_eq!(
            time_do_nbt(&vazio),
            TimePokemon {
                quantidade: 0,
                destaque: None
            }
        );
    }

    #[test]
    fn le_do_arquivo_do_mundo() {
        let m = mundo("arquivo");
        assert_eq!(ler_time(&m, UUID), Ok(None), "sem arquivo ainda");
        gravar_time(&m, UUID, &gzip(&nbt_do_time(&[("cobblemon:eevee", 5)])));
        let time = ler_time(&m, UUID).unwrap().unwrap();
        assert_eq!(time.quantidade, 1);
        assert_eq!(time.destaque.as_deref(), Some("Eevee nv. 5"));
        assert!(
            caminho_do_time(&m, UUID)
                .unwrap()
                .ends_with("pokemon/playerpartystore/01/0123abcd-0000-4000-8000-00000000abcd.dat")
        );
        fs::remove_dir_all(m).unwrap();
    }

    #[test]
    fn uuid_pelo_usercache() {
        let s = mundo("usercache");
        let nome = NomeJogador::novo("Fulano1").unwrap();
        assert_eq!(uuid_no_usercache(&s, &nome), None);
        fs::write(
            s.join("usercache.json"),
            format!(
                r#"[{{"name":"Visitante","uuid":"../../x"}},{{"name":"fulano1","uuid":"{}","expiresOn":"x"}}]"#,
                UUID.to_uppercase()
            ),
        )
        .unwrap();
        assert_eq!(uuid_no_usercache(&s, &nome).as_deref(), Some(UUID));
        let visitante = NomeJogador::novo("Visitante").unwrap();
        assert_eq!(
            uuid_no_usercache(&s, &visitante),
            None,
            "UUID inválido é ignorado"
        );
        fs::write(s.join("usercache.json"), "{").unwrap();
        assert_eq!(uuid_no_usercache(&s, &nome), None);
        fs::remove_dir_all(s).unwrap();
    }

    #[test]
    fn seguranca_uuid_que_sai_da_pasta_e_recusado() {
        let m = mundo("uuid");
        for ruim in [
            "../../../etc/passwd",
            "..",
            "0123abcd-0000-4000-8000-00000000abc/",
            "0123ABCD-0000-4000-8000-00000000ABCD",
            "",
        ] {
            assert!(caminho_do_time(&m, ruim).is_none(), "{ruim}");
            assert!(ler_time(&m, ruim).is_err(), "{ruim}");
        }
        for caminho in crate::servidor::maliciosas::maliciosas("caminhos") {
            assert!(ler_time(&m, &caminho).is_err(), "{caminho}");
        }
        fs::remove_dir_all(m).unwrap();
    }

    #[test]
    fn seguranca_arquivo_grande_ou_estragado_e_recusado() {
        let m = mundo("limites");
        // Grande demais no disco.
        gravar_time(&m, UUID, &vec![0u8; MAXIMO_ARQUIVO as usize + 1]);
        assert!(ler_time(&m, UUID).is_err());
        // Pequeno no disco, enorme descompactado (bomba de gzip).
        gravar_time(&m, UUID, &gzip(&vec![0u8; MAXIMO_DESCOMPACTADO + 10]));
        assert!(ler_time(&m, UUID).unwrap_err().contains("grande demais"));
        // Não é gzip.
        gravar_time(&m, UUID, b"nada a ver");
        assert!(ler_time(&m, UUID).is_err());
        // Pasta no lugar do arquivo.
        let caminho = caminho_do_time(&m, UUID).unwrap();
        fs::remove_file(&caminho).unwrap();
        fs::create_dir_all(&caminho).unwrap();
        assert!(ler_time(&m, UUID).is_err());
        fs::remove_dir_all(m).unwrap();
    }

    #[test]
    fn seguranca_nbt_estragado_nao_trava_nem_estoura() {
        let bom = nbt_do_time(&[("cobblemon:eevee", 5)]);
        // Cortado em qualquer ponto: erro, nunca pânico.
        for fim in 0..bom.len() {
            assert!(ler_nbt(&bom[..fim]).is_err(), "cortado em {fim}");
        }
        // Lista dizendo ter 2 bilhões de itens.
        let mut lista = Vec::new();
        campo(&mut lista, 10, "");
        campo(&mut lista, 9, "x");
        lista.push(1);
        lista.extend(i32::MAX.to_be_bytes());
        assert!(ler_nbt(&lista).is_err());
        // Tamanho negativo.
        let mut negativo = Vec::new();
        campo(&mut negativo, 10, "");
        campo(&mut negativo, 7, "x");
        negativo.extend((-1i32).to_be_bytes());
        assert!(ler_nbt(&negativo).is_err());
        // Compostos aninhados além do limite.
        let mut fundo = Vec::new();
        campo(&mut fundo, 10, "");
        for _ in 0..PROFUNDIDADE_MAXIMA + 2 {
            campo(&mut fundo, 10, "a");
        }
        fundo.extend(vec![0u8; PROFUNDIDADE_MAXIMA + 3]);
        assert!(ler_nbt(&fundo).is_err());
        // Tipo desconhecido e raiz que não é composto.
        assert!(ler_nbt(&[10, 0, 0, 99, 0, 1, b'x']).is_err());
        assert!(ler_nbt(&[8, 0, 0, 0, 0]).is_err());
    }
}
