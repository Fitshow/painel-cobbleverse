//! Mudanças em `banned-players.json`, `ops.json` e `whitelist.json` direto nos arquivos, para
//! quando o servidor está desligado (ligado, tudo vai por comando, para ele não sobrescrever).
//!
//! As regras são as mesmas da tela: banido perde o operador e sai da whitelist; perdoado volta
//! para a whitelist. Cada arquivo alterado ganha cópia de segurança antes de ser gravado.

use std::fs;
use std::path::Path;
use std::sync::Mutex;
use std::time::{Duration, SystemTime};

use serde_json::{Map, Value, json};

use crate::seguranca::caminho::resolver_dentro;
use crate::servidor::copia::gravar_com_copia;
use crate::servidor::listas::TAMANHO_MAXIMO;
use crate::servidor::propriedades;
use crate::servidor::validacao::{NomeJogador, TextoLivre};

const BANIDOS: &str = "banned-players.json";
const OPS: &str = "ops.json";
const WHITELIST: &str = "whitelist.json";
const CACHE: &str = "usercache.json";
/// Motivo que o Minecraft grava quando o ban vem sem motivo.
const MOTIVO_PADRAO: &str = "Banned by an operator.";
/// Tempo limite da consulta à Mojang.
const TEMPO_MOJANG: Duration = Duration::from_secs(8);
/// Maior resposta aceita da Mojang.
const RESPOSTA_MAXIMA: u64 = 4096;

/// Duas gravações ao mesmo tempo poderiam perder uma mudança.
static GRAVANDO: Mutex<()> = Mutex::new(());

/// O que muda nas listas.
#[derive(Debug, Clone, PartialEq, Eq)]
pub enum Mudanca {
    Banir(Option<TextoLivre>),
    Perdoar,
    DarOp,
    TirarOp,
    AdicionarWhitelist,
    RemoverWhitelist,
}

/// Quem é o jogador para o Minecraft: UUID com hífens e o nome como a conta escreve.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct Perfil {
    pub uuid: String,
    pub nome: String,
}

/// De onde vem o UUID de quem nunca entrou no servidor. O de verdade pergunta à Mojang; os
/// testes usam um falso.
pub trait BuscaPerfil: Send + Sync {
    /// `Ok(None)`: não existe conta com esse nome.
    fn buscar(&self, nome: &NomeJogador) -> Result<Option<Perfil>, String>;
}

/// GET na API pública da Mojang, só HTTPS, sem redirecionamento e com tempo limite.
pub struct Mojang;

impl BuscaPerfil for Mojang {
    fn buscar(&self, nome: &NomeJogador) -> Result<Option<Perfil>, String> {
        let erro = || String::from("Não foi possível consultar a Mojang. Confira a internet.");
        let agente = crate::servidor::https::agente(TEMPO_MOJANG);
        // O nome já passou por `NomeJogador`: só letras ASCII, números e _.
        let url = format!("https://api.mojang.com/users/profiles/minecraft/{nome}");
        let mut resposta = agente.get(&url).call().map_err(|_| erro())?;
        match resposta.status().as_u16() {
            200 => {
                let texto = resposta
                    .body_mut()
                    .with_config()
                    .limit(RESPOSTA_MAXIMA)
                    .read_to_string()
                    .map_err(|_| erro())?;
                perfil_da_mojang(&texto).map(Some)
            }
            204 | 404 => Ok(None),
            _ => Err(erro()),
        }
    }
}

/// Lê `{"id":"<32 hex>","name":"..."}`.
fn perfil_da_mojang(texto: &str) -> Result<Perfil, String> {
    let erro = || String::from("A Mojang respondeu algo inesperado.");
    let valor: Value = serde_json::from_str(texto).map_err(|_| erro())?;
    let id = valor.get("id").and_then(Value::as_str).ok_or_else(erro)?;
    let nome = valor.get("name").and_then(Value::as_str).ok_or_else(erro)?;
    let nome = NomeJogador::novo(nome).map_err(|_| erro())?;
    if id.len() != 32 || !id.chars().all(|c| c.is_ascii_hexdigit()) {
        return Err(erro());
    }
    let id = id.to_ascii_lowercase();
    Ok(Perfil {
        uuid: format!(
            "{}-{}-{}-{}-{}",
            &id[..8],
            &id[8..12],
            &id[12..16],
            &id[16..20],
            &id[20..]
        ),
        nome: nome.as_str().to_string(),
    })
}

fn uuid_valido(uuid: &str) -> bool {
    uuid.len() == 36
        && uuid.char_indices().all(|(i, c)| {
            if matches!(i, 8 | 13 | 18 | 23) {
                c == '-'
            } else {
                c.is_ascii_hexdigit()
            }
        })
}

/// Lê um arquivo de lista como está, para gravar de volta sem perder campos.
fn ler(base: &Path, arquivo: &str) -> Result<Vec<Value>, String> {
    let caminho = resolver_dentro(base, arquivo)?;
    let Ok(meta) = caminho.symlink_metadata() else {
        return Ok(Vec::new());
    };
    if !meta.is_file() || meta.len() > TAMANHO_MAXIMO {
        return Err(format!(
            "O {arquivo} está grande demais ou não é um arquivo."
        ));
    }
    let texto =
        fs::read_to_string(&caminho).map_err(|_| format!("Não foi possível ler o {arquivo}."))?;
    if texto.trim().is_empty() {
        return Ok(Vec::new());
    }
    serde_json::from_str(&texto).map_err(|_| format!("O {arquivo} está corrompido."))
}

fn mesmo_jogador(entrada: &Value, nome: &str) -> bool {
    entrada
        .get("name")
        .and_then(Value::as_str)
        .is_some_and(|n| n.eq_ignore_ascii_case(nome))
}

fn perfil_da_entrada(entrada: &Value) -> Option<Perfil> {
    let uuid = entrada.get("uuid").and_then(Value::as_str)?;
    let nome = NomeJogador::novo(entrada.get("name").and_then(Value::as_str)?).ok()?;
    uuid_valido(uuid).then(|| Perfil {
        uuid: uuid.to_ascii_lowercase(),
        nome: nome.as_str().to_string(),
    })
}

/// As listas como foram lidas e se cada uma mudou.
struct Arquivos {
    banidos: Vec<Value>,
    ops: Vec<Value>,
    whitelist: Vec<Value>,
    mudou: [bool; 3],
}

impl Arquivos {
    fn ler(base: &Path) -> Result<Self, String> {
        Ok(Self {
            banidos: ler(base, BANIDOS)?,
            ops: ler(base, OPS)?,
            whitelist: ler(base, WHITELIST)?,
            mudou: [false; 3],
        })
    }

    /// Perfil já conhecido pelo servidor: listas e `usercache.json`.
    fn perfil_local(&self, base: &Path, nome: &str) -> Result<Option<Perfil>, String> {
        let cache = ler(base, CACHE).unwrap_or_default();
        Ok(self
            .banidos
            .iter()
            .chain(&self.ops)
            .chain(&self.whitelist)
            .chain(&cache)
            .filter(|e| mesmo_jogador(e, nome))
            .find_map(perfil_da_entrada))
    }

    fn tirar(&mut self, indice: usize, nome: &str) -> bool {
        let lista = self.lista(indice);
        let antes = lista.len();
        lista.retain(|e| !mesmo_jogador(e, nome));
        let tirou = lista.len() != antes;
        self.mudou[indice] |= tirou;
        tirou
    }

    fn por(&mut self, indice: usize, nome: &str, entrada: Value) -> bool {
        let lista = self.lista(indice);
        if lista.iter().any(|e| mesmo_jogador(e, nome)) {
            return false;
        }
        lista.push(entrada);
        self.mudou[indice] = true;
        true
    }

    fn lista(&mut self, indice: usize) -> &mut Vec<Value> {
        match indice {
            0 => &mut self.banidos,
            1 => &mut self.ops,
            _ => &mut self.whitelist,
        }
    }

    fn gravar(&self, base: &Path, agora: SystemTime) -> Result<(), String> {
        let listas = [
            (BANIDOS, &self.banidos),
            (OPS, &self.ops),
            (WHITELIST, &self.whitelist),
        ];
        for ((arquivo, lista), mudou) in listas.into_iter().zip(self.mudou) {
            if mudou {
                let texto = serde_json::to_string_pretty(lista)
                    .map_err(|_| format!("Não foi possível gravar o {arquivo}."))?;
                gravar_com_copia(base, arquivo, texto.as_bytes(), agora)?;
            }
        }
        Ok(())
    }
}

const I_BANIDOS: usize = 0;
const I_OPS: usize = 1;
const I_WHITELIST: usize = 2;

fn entrada_simples(perfil: &Perfil) -> Value {
    json!({ "uuid": perfil.uuid, "name": perfil.nome })
}

fn nivel_op(base: &Path) -> u8 {
    propriedades::ler_da_pasta(base)
        .ok()
        .and_then(|p| p.get("op-permission-level").and_then(|n| n.parse().ok()))
        .filter(|n| (1..=4).contains(n))
        .unwrap_or(4)
}

/// Aplica a mudança nos arquivos e devolve o texto para a tela. `criado` é a data do ban no
/// formato do Minecraft (`2026-12-17 10:00:00 -0300`).
pub fn aplicar(
    base: &Path,
    mudanca: &Mudanca,
    jogador: &NomeJogador,
    busca: &dyn BuscaPerfil,
    criado: &str,
    agora: SystemTime,
) -> Result<String, String> {
    let _vez = GRAVANDO.lock().unwrap_or_else(|e| e.into_inner());
    let mut arquivos = Arquivos::ler(base)?;
    let nome = jogador.as_str();
    let perfil = |arquivos: &Arquivos| -> Result<Perfil, String> {
        if let Some(p) = arquivos.perfil_local(base, nome)? {
            return Ok(p);
        }
        busca
            .buscar(jogador)?
            .ok_or_else(|| format!("Não existe conta do Minecraft chamada {nome}."))
    };
    let texto = match mudanca {
        Mudanca::Banir(motivo) => {
            if arquivos.banidos.iter().any(|e| mesmo_jogador(e, nome)) {
                return Ok(format!("{nome} já estava banido."));
            }
            let p = perfil(&arquivos)?;
            let mut entrada = Map::new();
            entrada.insert("uuid".into(), p.uuid.clone().into());
            entrada.insert("name".into(), p.nome.clone().into());
            entrada.insert("created".into(), criado.into());
            entrada.insert("source".into(), "Server".into());
            entrada.insert("expires".into(), "forever".into());
            let motivo = motivo.as_ref().map_or(MOTIVO_PADRAO, TextoLivre::as_str);
            entrada.insert("reason".into(), motivo.into());
            arquivos.por(I_BANIDOS, nome, Value::Object(entrada));
            arquivos.tirar(I_OPS, nome);
            arquivos.tirar(I_WHITELIST, nome);
            format!("{} banido.", p.nome)
        }
        Mudanca::Perdoar => {
            let p = arquivos
                .banidos
                .iter()
                .filter(|e| mesmo_jogador(e, nome))
                .find_map(perfil_da_entrada);
            if !arquivos.tirar(I_BANIDOS, nome) {
                return Ok(format!("{nome} não estava banido."));
            }
            let p = match p {
                Some(p) => p,
                None => perfil(&arquivos)?,
            };
            arquivos.por(I_WHITELIST, nome, entrada_simples(&p));
            format!("{} perdoado e de volta à whitelist.", p.nome)
        }
        Mudanca::DarOp => {
            let p = perfil(&arquivos)?;
            let entrada = json!({
                "uuid": p.uuid,
                "name": p.nome,
                "level": nivel_op(base),
                "bypassesPlayerLimit": false,
            });
            if !arquivos.por(I_OPS, nome, entrada) {
                return Ok(format!("{nome} já era operador."));
            }
            format!("{} agora é operador.", p.nome)
        }
        Mudanca::TirarOp => {
            if !arquivos.tirar(I_OPS, nome) {
                return Ok(format!("{nome} não era operador."));
            }
            format!("{nome} não é mais operador.")
        }
        Mudanca::AdicionarWhitelist => {
            let p = perfil(&arquivos)?;
            if !arquivos.por(I_WHITELIST, nome, entrada_simples(&p)) {
                return Ok(format!("{nome} já estava na whitelist."));
            }
            format!("{} entrou na whitelist.", p.nome)
        }
        Mudanca::RemoverWhitelist => {
            if !arquivos.tirar(I_WHITELIST, nome) {
                return Ok(format!("{nome} não estava na whitelist."));
            }
            format!("{nome} saiu da whitelist.")
        }
    };
    arquivos.gravar(base, agora)?;
    Ok(format!("{texto} Vale quando o servidor ligar."))
}

#[cfg(test)]
mod testes {
    use super::*;
    use std::path::PathBuf;
    use std::sync::atomic::{AtomicUsize, Ordering};

    const UUID_A: &str = "069a79f4-44e9-4726-a5be-fca90e38aaf5";
    const UUID_B: &str = "853c80ef-3c37-49fd-aa49-938b674adae6";
    const CRIADO: &str = "2026-12-17 10:00:00 -0300";

    /// Busca falsa: conhece só "Fulano1" e conta as consultas.
    #[derive(Default)]
    struct Falsa {
        consultas: AtomicUsize,
        falhar: bool,
    }

    impl BuscaPerfil for Falsa {
        fn buscar(&self, nome: &NomeJogador) -> Result<Option<Perfil>, String> {
            self.consultas.fetch_add(1, Ordering::SeqCst);
            if self.falhar {
                return Err("sem internet".into());
            }
            Ok(nome
                .as_str()
                .eq_ignore_ascii_case("fulano1")
                .then(|| Perfil {
                    uuid: UUID_A.into(),
                    nome: "Fulano1".into(),
                }))
        }
    }

    fn pasta(nome: &str) -> PathBuf {
        let p = std::env::temp_dir().join(format!(
            "painel-listas-arquivo-{nome}-{}",
            std::process::id()
        ));
        let _ = fs::remove_dir_all(&p);
        fs::create_dir_all(&p).unwrap();
        p
    }

    fn json_de(p: &Path, arquivo: &str) -> Vec<Value> {
        serde_json::from_str(&fs::read_to_string(p.join(arquivo)).unwrap()).unwrap()
    }

    fn nomes(p: &Path, arquivo: &str) -> Vec<String> {
        json_de(p, arquivo)
            .iter()
            .map(|e| e["name"].as_str().unwrap().to_string())
            .collect()
    }

    fn nome(n: &str) -> NomeJogador {
        NomeJogador::novo(n).unwrap()
    }

    fn rodar(p: &Path, mudanca: Mudanca, jogador: &str, busca: &Falsa) -> Result<String, String> {
        aplicar(
            p,
            &mudanca,
            &nome(jogador),
            busca,
            CRIADO,
            SystemTime::now(),
        )
    }

    #[test]
    fn banir_tira_operador_e_whitelist_e_guarda_os_outros_campos() {
        let p = pasta("banir");
        fs::write(
            p.join(OPS),
            format!(
                r#"[{{"uuid":"{UUID_A}","name":"Fulano1","level":4,"bypassesPlayerLimit":true}},{{"uuid":"{UUID_B}","name":"Beltrano","level":3,"bypassesPlayerLimit":false}}]"#
            ),
        )
        .unwrap();
        fs::write(
            p.join(WHITELIST),
            format!(r#"[{{"uuid":"{UUID_A}","name":"Fulano1"}}]"#),
        )
        .unwrap();
        let busca = Falsa::default();
        let motivo = TextoLivre::novo("grief na vila", 100).unwrap();
        let texto = rodar(&p, Mudanca::Banir(Some(motivo)), "fulano1", &busca).unwrap();
        assert_eq!(texto, "Fulano1 banido. Vale quando o servidor ligar.");
        assert_eq!(
            busca.consultas.load(Ordering::SeqCst),
            0,
            "achou nas listas"
        );
        let ban = &json_de(&p, BANIDOS)[0];
        assert_eq!(ban["uuid"], UUID_A);
        assert_eq!(ban["name"], "Fulano1");
        assert_eq!(ban["created"], CRIADO);
        assert_eq!(ban["expires"], "forever");
        assert_eq!(ban["reason"], "grief na vila");
        assert_eq!(nomes(&p, OPS), ["Beltrano"]);
        assert_eq!(json_de(&p, OPS)[0]["level"], 3, "o resto fica como estava");
        assert!(nomes(&p, WHITELIST).is_empty());
        // Cópia de segurança antes de gravar os arquivos que já existiam.
        assert!(p.join("backups").exists());
        // Banir de novo não duplica.
        let texto = rodar(&p, Mudanca::Banir(None), "Fulano1", &busca).unwrap();
        assert_eq!(texto, "Fulano1 já estava banido.");
        assert_eq!(json_de(&p, BANIDOS).len(), 1);
        fs::remove_dir_all(p).unwrap();
    }

    #[test]
    fn quem_nunca_entrou_vem_da_busca_e_sem_conta_da_erro() {
        let p = pasta("busca");
        let busca = Falsa::default();
        rodar(&p, Mudanca::Banir(None), "Fulano1", &busca).unwrap();
        assert_eq!(busca.consultas.load(Ordering::SeqCst), 1);
        assert_eq!(json_de(&p, BANIDOS)[0]["reason"], MOTIVO_PADRAO);
        let erro = rodar(&p, Mudanca::DarOp, "Ninguem_X", &busca).unwrap_err();
        assert_eq!(erro, "Não existe conta do Minecraft chamada Ninguem_X.");
        let falha = Falsa {
            falhar: true,
            ..Falsa::default()
        };
        assert!(rodar(&p, Mudanca::AdicionarWhitelist, "Outro_1", &falha).is_err());
        assert!(!p.join(OPS).exists() && !p.join(WHITELIST).exists());
        fs::remove_dir_all(p).unwrap();
    }

    #[test]
    fn usercache_evita_a_busca() {
        let p = pasta("cache");
        fs::write(
            p.join(CACHE),
            format!(r#"[{{"name":"Beltrano","uuid":"{UUID_B}","expiresOn":"x"}}]"#),
        )
        .unwrap();
        let busca = Falsa::default();
        rodar(&p, Mudanca::AdicionarWhitelist, "beltrano", &busca).unwrap();
        assert_eq!(busca.consultas.load(Ordering::SeqCst), 0);
        assert_eq!(
            json_de(&p, WHITELIST),
            [json!({"uuid": UUID_B, "name": "Beltrano"})]
        );
        fs::remove_dir_all(p).unwrap();
    }

    #[test]
    fn perdoar_volta_para_a_whitelist() {
        let p = pasta("perdoar");
        fs::write(
            p.join(BANIDOS),
            format!(
                r#"[{{"uuid":"{UUID_B}","name":"Beltrano","created":"x","source":"Server","expires":"forever","reason":"r"}}]"#
            ),
        )
        .unwrap();
        let busca = Falsa::default();
        let texto = rodar(&p, Mudanca::Perdoar, "Beltrano", &busca).unwrap();
        assert!(texto.starts_with("Beltrano perdoado"));
        assert!(json_de(&p, BANIDOS).is_empty());
        assert_eq!(nomes(&p, WHITELIST), ["Beltrano"]);
        assert_eq!(busca.consultas.load(Ordering::SeqCst), 0);
        assert_eq!(
            rodar(&p, Mudanca::Perdoar, "Beltrano", &busca).unwrap(),
            "Beltrano não estava banido."
        );
        fs::remove_dir_all(p).unwrap();
    }

    #[test]
    fn op_usa_o_nivel_do_server_properties_e_tira_op() {
        let p = pasta("op");
        fs::write(p.join("server.properties"), "op-permission-level=2\n").unwrap();
        let busca = Falsa::default();
        rodar(&p, Mudanca::DarOp, "Fulano1", &busca).unwrap();
        let op = &json_de(&p, OPS)[0];
        assert_eq!(op["level"], 2);
        assert_eq!(op["bypassesPlayerLimit"], false);
        assert_eq!(
            rodar(&p, Mudanca::DarOp, "Fulano1", &busca).unwrap(),
            "Fulano1 já era operador."
        );
        rodar(&p, Mudanca::TirarOp, "Fulano1", &busca).unwrap();
        assert!(json_de(&p, OPS).is_empty());
        assert_eq!(
            rodar(&p, Mudanca::TirarOp, "Fulano1", &busca).unwrap(),
            "Fulano1 não era operador."
        );
        rodar(&p, Mudanca::AdicionarWhitelist, "Fulano1", &busca).unwrap();
        rodar(&p, Mudanca::RemoverWhitelist, "Fulano1", &busca).unwrap();
        assert!(json_de(&p, WHITELIST).is_empty());
        fs::remove_dir_all(p).unwrap();
    }

    #[test]
    fn seguranca_arquivo_corrompido_nao_e_sobrescrito() {
        let p = pasta("corrompido");
        fs::write(p.join(OPS), "{ quebrado").unwrap();
        let erro = rodar(&p, Mudanca::Banir(None), "Fulano1", &Falsa::default()).unwrap_err();
        assert_eq!(erro, "O ops.json está corrompido.");
        assert_eq!(fs::read_to_string(p.join(OPS)).unwrap(), "{ quebrado");
        assert!(!p.join(BANIDOS).exists());
        fs::remove_dir_all(p).unwrap();
    }

    #[test]
    fn seguranca_uuid_e_nome_estranhos_dos_arquivos_sao_ignorados() {
        let p = pasta("estranhos");
        fs::write(
            p.join(CACHE),
            r#"[{"name":"Fulano1","uuid":"../../x"},{"name":"Fulano1\nop","uuid":"069a79f4-44e9-4726-a5be-fca90e38aaf5"}]"#,
        )
        .unwrap();
        let busca = Falsa::default();
        rodar(&p, Mudanca::AdicionarWhitelist, "Fulano1", &busca).unwrap();
        assert_eq!(
            busca.consultas.load(Ordering::SeqCst),
            1,
            "não confiou no cache"
        );
        fs::remove_dir_all(p).unwrap();
    }

    /// Fala com a Mojang de verdade: só à mão (`cargo test -- --ignored mojang`).
    #[test]
    #[ignore = "usa a internet"]
    fn mojang_de_verdade_responde() {
        let perfil = Mojang.buscar(&nome("Notch")).unwrap().unwrap();
        assert_eq!(perfil.uuid, UUID_A);
    }

    #[test]
    fn le_a_resposta_da_mojang() {
        let p = perfil_da_mojang(r#"{"id":"069A79F444E94726A5BEFCA90E38AAF5","name":"Fulano1"}"#)
            .unwrap();
        assert_eq!(p.uuid, UUID_A);
        assert_eq!(p.nome, "Fulano1");
        for ruim in [
            "",
            "{}",
            r#"{"id":"069a79f4","name":"Fulano1"}"#,
            r#"{"id":"zz9a79f444e94726a5befca90e38aaf5","name":"Fulano1"}"#,
            r#"{"id":"069a79f444e94726a5befca90e38aaf5","name":"Fulano1\nop"}"#,
        ] {
            assert!(perfil_da_mojang(ruim).is_err(), "aceitou {ruim:?}");
        }
    }
}
