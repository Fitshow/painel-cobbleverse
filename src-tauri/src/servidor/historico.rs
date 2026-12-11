//! Histórico de ações do painel (RG-05, RG-17): um arquivo de linhas JSON na pasta de dados
//! do app, com quando, ação, nível, resultado e detalhe. Acima de 5 MB o arquivo é rodado.
//!
//! O detalhe passa por [`mascarar`] antes de gravar: senhas, tokens e URLs de webhook nunca
//! chegam ao disco.

use std::fs::{self, OpenOptions};
use std::io::Write;
use std::path::{Path, PathBuf};
use std::sync::{Mutex, OnceLock};
use std::time::{SystemTime, UNIX_EPOCH};

use serde::{Deserialize, Serialize};

use crate::seguranca::nivel::Nivel;
use crate::servidor::copia::data_civil;

/// Nome do arquivo na pasta de dados do app e da cópia rodada.
pub const ARQUIVO: &str = "historico.jsonl";
pub const ARQUIVO_ANTIGO: &str = "historico.1.jsonl";
/// Tamanho a partir do qual o arquivo é rodado.
pub const TAMANHO_MAXIMO: u64 = 5 * 1024 * 1024;
/// Limite de linhas que `listar` devolve de uma vez.
pub const LIMITE_MAXIMO: usize = 1000;
/// Tamanho máximo do detalhe gravado.
pub const DETALHE_MAXIMO: usize = 500;

/// Uma linha do histórico (`Acao` no front).
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct Registro {
    pub quando: String,
    pub acao: String,
    pub nivel: Nivel,
    pub resultado: Resultado,
    pub detalhe: Option<String>,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "lowercase")]
pub enum Resultado {
    Sucesso,
    Erro,
}

/// Grava e lê o histórico numa pasta.
pub struct Historico {
    pasta: PathBuf,
}

impl Historico {
    pub fn novo(pasta: PathBuf) -> Self {
        Self { pasta }
    }

    fn atual(&self) -> PathBuf {
        self.pasta.join(ARQUIVO)
    }

    /// Acrescenta uma linha (com o detalhe mascarado), rodando o arquivo se passar de 5 MB.
    pub fn registrar(
        &self,
        agora: SystemTime,
        acao: &str,
        nivel: Nivel,
        resultado: Resultado,
        detalhe: &str,
    ) -> Result<(), String> {
        let erro = || String::from("Não foi possível gravar o histórico de ações.");
        let registro = Registro {
            quando: iso8601(agora),
            acao: acao.chars().take(64).collect(),
            nivel,
            resultado,
            detalhe: Some(
                mascarar(detalhe)
                    .chars()
                    .take(DETALHE_MAXIMO)
                    .collect::<String>(),
            )
            .filter(|d| !d.is_empty()),
        };
        let mut linha = serde_json::to_string(&registro).map_err(|_| erro())?;
        linha.push('\n');
        fs::create_dir_all(&self.pasta).map_err(|_| erro())?;
        let atual = self.atual();
        let tamanho = fs::metadata(&atual).map(|m| m.len()).unwrap_or(0);
        if tamanho > 0 && tamanho + linha.len() as u64 > TAMANHO_MAXIMO {
            fs::rename(&atual, self.pasta.join(ARQUIVO_ANTIGO)).map_err(|_| erro())?;
        }
        OpenOptions::new()
            .create(true)
            .append(true)
            .open(&atual)
            .and_then(|mut arquivo| arquivo.write_all(linha.as_bytes()))
            .map_err(|_| erro())
    }

    /// As `limite` linhas mais recentes, da mais nova para a mais antiga (1 a 1000).
    /// Linhas estragadas são puladas.
    pub fn listar(&self, limite: usize) -> Vec<Registro> {
        let limite = limite.clamp(1, LIMITE_MAXIMO);
        let mut registros = Vec::new();
        for arquivo in [self.atual(), self.pasta.join(ARQUIVO_ANTIGO)] {
            let Ok(texto) = fs::read_to_string(&arquivo) else {
                continue;
            };
            for linha in texto.lines().rev() {
                if let Ok(registro) = serde_json::from_str::<Registro>(linha) {
                    registros.push(registro);
                    if registros.len() == limite {
                        return registros;
                    }
                }
            }
        }
        registros
    }
}

/// Histórico do app, criado no `setup` com a pasta de dados.
static GLOBAL: OnceLock<Mutex<Historico>> = OnceLock::new();

/// Liga o histórico do app (chamado uma vez no `setup`).
pub fn iniciar(pasta: &Path) {
    let _ = GLOBAL.set(Mutex::new(Historico::novo(pasta.to_path_buf())));
}

/// Registra no histórico do app, se ele estiver ligado. Falha ao gravar não derruba a ação.
pub fn registrar(acao: &str, nivel: Nivel, resultado: Resultado, detalhe: &str) {
    if let Some(historico) = GLOBAL.get() {
        let historico = historico.lock().unwrap_or_else(|e| e.into_inner());
        let _ = historico.registrar(SystemTime::now(), acao, nivel, resultado, detalhe);
    }
}

/// Lê o histórico do app; vazio se ele não estiver ligado.
pub fn listar(limite: usize) -> Vec<Registro> {
    GLOBAL
        .get()
        .map(|h| h.lock().unwrap_or_else(|e| e.into_inner()).listar(limite))
        .unwrap_or_default()
}

/// Palavras que indicam segredo numa chave (`chave=valor` ou `chave: valor`).
const CHAVES_SECRETAS: &[&str] = &[
    "password",
    "senha",
    "token",
    "secret",
    "segredo",
    "apikey",
    "api_key",
    "api-key",
    "chave",
    "authorization",
];

/// Esconde senhas, tokens e URLs de webhook de um texto antes de gravar.
pub fn mascarar(texto: &str) -> String {
    let mut saida = Vec::new();
    let mut esconder_proxima = false;
    for palavra in texto.split_whitespace() {
        let minuscula = palavra.to_lowercase();
        if esconder_proxima {
            // `Authorization: Bearer <token>`: o esquema fica, o valor some.
            if minuscula == "bearer" || minuscula == "basic" {
                saida.push(palavra.to_string());
            } else {
                saida.push("***".to_string());
                esconder_proxima = false;
            }
            continue;
        }
        if minuscula == "bearer" || minuscula == "basic" {
            esconder_proxima = true;
            saida.push(palavra.to_string());
            continue;
        }
        if minuscula.contains("://") && minuscula.contains("webhook") {
            saida.push("[webhook oculto]".to_string());
            continue;
        }
        if let Some(posicao) = palavra.find(['=', ':']) {
            let chave = &minuscula[..posicao];
            if CHAVES_SECRETAS.iter().any(|s| chave.contains(s)) {
                if palavra[posicao + 1..].is_empty() {
                    // `senha: valor`: o valor é a próxima palavra.
                    saida.push(palavra.to_string());
                    esconder_proxima = true;
                } else {
                    saida.push(format!("{}***", &palavra[..=posicao]));
                }
                continue;
            }
        }
        if parece_token(palavra) {
            saida.push("***".to_string());
            continue;
        }
        saida.push(palavra.to_string());
    }
    saida.join(" ")
}

/// Texto longo só de letras, números e `-_.` com letras e números misturados: provável token.
fn parece_token(palavra: &str) -> bool {
    palavra.len() >= 32
        && palavra
            .chars()
            .all(|c| c.is_ascii_alphanumeric() || "-_.".contains(c))
        && palavra.chars().any(|c| c.is_ascii_digit())
        && palavra.chars().any(|c| c.is_ascii_alphabetic())
}

/// Data-hora em UTC no formato ISO 8601 (`2026-12-10T01:23:45.678Z`).
pub fn iso8601(instante: SystemTime) -> String {
    let duracao = instante.duration_since(UNIX_EPOCH).unwrap_or_default();
    let segundos = duracao.as_secs();
    let (ano, mes, dia) = data_civil(segundos / 86_400);
    let resto = segundos % 86_400;
    format!(
        "{ano:04}-{mes:02}-{dia:02}T{:02}:{:02}:{:02}.{:03}Z",
        resto / 3600,
        resto / 60 % 60,
        resto % 60,
        duracao.subsec_millis()
    )
}

#[cfg(test)]
mod testes {
    use super::*;
    use std::time::Duration;

    struct Temp(PathBuf);

    impl Temp {
        fn nova(nome: &str) -> Self {
            let pasta = std::env::temp_dir()
                .join(format!("painel-historico-{nome}-{}", std::process::id()));
            let _ = fs::remove_dir_all(&pasta);
            Temp(pasta)
        }
    }

    impl Drop for Temp {
        fn drop(&mut self) {
            let _ = fs::remove_dir_all(&self.0);
        }
    }

    fn instante() -> SystemTime {
        UNIX_EPOCH + Duration::from_millis(1_796_865_825_678)
    }

    #[test]
    fn data_hora_em_iso() {
        assert_eq!(iso8601(instante()), "2026-12-10T01:23:45.678Z");
        assert_eq!(iso8601(UNIX_EPOCH), "1970-01-01T00:00:00.000Z");
    }

    #[test]
    fn grava_e_le_com_limite_do_mais_novo_para_o_mais_antigo() {
        let t = Temp::nova("gravar");
        let h = Historico::novo(t.0.clone());
        assert!(h.listar(10).is_empty());
        for i in 0..5 {
            h.registrar(
                instante(),
                &format!("acao_{i}"),
                Nivel::O,
                Resultado::Sucesso,
                "x",
            )
            .unwrap();
        }
        h.registrar(
            instante(),
            "salvar_config",
            Nivel::A,
            Resultado::Erro,
            "pasta inválida",
        )
        .unwrap();
        let tudo = h.listar(100);
        assert_eq!(tudo.len(), 6);
        assert_eq!(
            tudo[0],
            Registro {
                quando: "2026-12-10T01:23:45.678Z".into(),
                acao: "salvar_config".into(),
                nivel: Nivel::A,
                resultado: Resultado::Erro,
                detalhe: Some("pasta inválida".into()),
            }
        );
        let dois: Vec<_> = h.listar(2).into_iter().map(|r| r.acao).collect();
        assert_eq!(dois, ["salvar_config", "acao_4"]);
        assert_eq!(h.listar(0).len(), 1, "limite mínimo é 1");
    }

    #[test]
    fn linha_estragada_e_pulada() {
        let t = Temp::nova("estragada");
        let h = Historico::novo(t.0.clone());
        h.registrar(
            instante(),
            "iniciar_servidor",
            Nivel::O,
            Resultado::Sucesso,
            "",
        )
        .unwrap();
        let mut arquivo = OpenOptions::new()
            .append(true)
            .open(t.0.join(ARQUIVO))
            .unwrap();
        arquivo.write_all(b"{ isso nao e json\n\n").unwrap();
        assert_eq!(h.listar(10).len(), 1);
    }

    #[test]
    fn roda_o_arquivo_acima_de_5_mb() {
        let t = Temp::nova("rodar");
        let h = Historico::novo(t.0.clone());
        h.registrar(instante(), "antiga", Nivel::O, Resultado::Sucesso, "")
            .unwrap();
        let mut arquivo = OpenOptions::new()
            .append(true)
            .open(t.0.join(ARQUIVO))
            .unwrap();
        arquivo
            .write_all(&vec![b'\n'; TAMANHO_MAXIMO as usize])
            .unwrap();
        drop(arquivo);
        h.registrar(instante(), "nova", Nivel::A, Resultado::Sucesso, "")
            .unwrap();
        assert!(fs::metadata(t.0.join(ARQUIVO)).unwrap().len() < 1024);
        assert!(t.0.join(ARQUIVO_ANTIGO).exists());
        let acoes: Vec<_> = h.listar(10).into_iter().map(|r| r.acao).collect();
        assert_eq!(acoes, ["nova", "antiga"], "lê também o arquivo rodado");
    }

    #[test]
    fn limita_acao_e_detalhe() {
        let t = Temp::nova("limites");
        let h = Historico::novo(t.0.clone());
        h.registrar(
            instante(),
            &"a".repeat(100),
            Nivel::V,
            Resultado::Sucesso,
            &"b ".repeat(1000),
        )
        .unwrap();
        let r = &h.listar(1)[0];
        assert_eq!(r.acao.len(), 64);
        assert_eq!(r.detalhe.as_ref().unwrap().chars().count(), DETALHE_MAXIMO);
    }

    #[test]
    fn detalhe_com_quebra_de_linha_nao_quebra_o_arquivo() {
        let t = Temp::nova("quebra");
        let h = Historico::novo(t.0.clone());
        h.registrar(
            instante(),
            "x",
            Nivel::O,
            Resultado::Sucesso,
            "linha 1\n{\"acao\":\"falsa\"}",
        )
        .unwrap();
        let texto = fs::read_to_string(t.0.join(ARQUIVO)).unwrap();
        assert_eq!(texto.lines().count(), 1);
        assert_eq!(h.listar(10).len(), 1);
    }

    #[test]
    fn mascara_senhas_tokens_e_webhooks() {
        let casos = [
            ("rcon.password=hunter2", "rcon.password=***"),
            ("senha: segredo123", "senha: ***"),
            ("Senha=abc depois", "Senha=*** depois"),
            ("token=abc.def", "token=***"),
            ("api_key=xyz", "api_key=***"),
            (
                "Authorization: Bearer abc.def.ghi",
                "Authorization: Bearer ***",
            ),
            ("Bearer abc.def.ghi", "Bearer ***"),
            (
                "aviso https://discord.com/api/webhooks/123/abcDEF enviado",
                "aviso [webhook oculto] enviado",
            ),
            (
                "chave ghp_1234567890abcdefghijklmnopqrstuvwxyz",
                "chave ***",
            ),
            ("motd=Bem-vindo ao servidor", "motd=Bem-vindo ao servidor"),
            ("difficulty=hard pvp=true", "difficulty=hard pvp=true"),
        ];
        for (entrada, esperado) in casos {
            assert_eq!(mascarar(entrada), esperado, "entrada {entrada:?}");
        }
    }

    #[test]
    fn segredo_nunca_chega_ao_arquivo() {
        let t = Temp::nova("segredo");
        let h = Historico::novo(t.0.clone());
        h.registrar(
            instante(),
            "salvar_config",
            Nivel::A,
            Resultado::Sucesso,
            "rcon.password=hunter2 webhook https://discord.com/api/webhooks/1/tok token: abc123",
        )
        .unwrap();
        let texto = fs::read_to_string(t.0.join(ARQUIVO)).unwrap();
        for segredo in ["hunter2", "discord.com", "abc123"] {
            assert!(!texto.contains(segredo), "gravou {segredo}");
        }
    }

    #[test]
    fn detalhe_vazio_vira_null_e_serializa_para_o_front() {
        let t = Temp::nova("json");
        let h = Historico::novo(t.0.clone());
        h.registrar(
            instante(),
            "iniciar_servidor",
            Nivel::O,
            Resultado::Sucesso,
            "  ",
        )
        .unwrap();
        let json = serde_json::to_value(&h.listar(1)[0]).unwrap();
        assert_eq!(json["resultado"], "sucesso");
        assert_eq!(json["nivel"], "O");
        assert!(json["detalhe"].is_null());
    }

    #[test]
    fn global_sem_iniciar_nao_quebra() {
        // Nos testes o histórico global não é ligado: registrar não faz nada e listar é vazio.
        registrar("x", Nivel::V, Resultado::Sucesso, "");
        assert!(listar(10).is_empty());
    }
}
