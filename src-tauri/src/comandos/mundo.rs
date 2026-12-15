//! Comandos do mundo: resetar (o mundo antigo fica guardado com outro nome).

use std::path::Path;
use std::sync::Arc;
use std::time::SystemTime;

use tauri::{AppHandle, State};

use crate::comandos::backups::base;
use crate::comandos::historico::registrar;
use crate::comandos::servidor::mundo_e_porta;
use crate::seguranca::nivel;
use crate::servidor::processo::{Gerenciador, ja_rodando};
use crate::servidor::resetar::{self, NovaSeed, Resetado};

/// Reseta o mundo se `confirmacao` for exatamente o nome do mundo e o servidor estiver desligado.
pub fn resetar_mundo_em(
    base: &Path,
    gerenciador: &Gerenciador,
    confirmacao: &str,
    seed: &NovaSeed,
) -> Result<Resetado, String> {
    let (mundo, porta) = mundo_e_porta(base);
    if confirmacao != mundo {
        return Err("O nome digitado não é o nome do mundo. Nada foi alterado.".into());
    }
    if gerenciador.tem_processo() || ja_rodando(base, &mundo, porta) {
        return Err("Desligue o servidor antes de resetar o mundo.".into());
    }
    resetar::resetar(base, &mundo, seed, SystemTime::now())
}

/// Reseta o mundo (nível A). `confirmacao` é o nome do mundo digitado pela pessoa.
#[tauri::command]
pub async fn resetar_mundo(
    app: AppHandle,
    gerenciador: State<'_, Arc<Gerenciador>>,
    confirmacao: String,
    seed: NovaSeed,
) -> Result<Resetado, String> {
    nivel::exigir("resetar_mundo")?;
    let gerenciador = Arc::clone(&gerenciador);
    let detalhe = resetar::descrever(&seed);
    let resultado = tauri::async_runtime::spawn_blocking(move || {
        let base = base(&app)?;
        resetar_mundo_em(&base, &gerenciador, &confirmacao, &seed)
    })
    .await
    .unwrap_or_else(|_| Err("Não foi possível resetar o mundo.".into()));
    let detalhe = match &resultado {
        Ok(r) => format!("{detalhe}; mundo antigo em {}", r.mundo_antigo),
        Err(_) => detalhe.to_string(),
    };
    registrar("resetar_mundo", &resultado, &detalhe);
    resultado
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::servidor::processo::{Estado, Ouvinte};
    use std::fs;
    use std::path::PathBuf;

    struct Mudo;
    impl Ouvinte for Mudo {
        fn estado(&self, _: Estado) {}
    }

    fn servidor(nome: &str, porta: u16) -> PathBuf {
        let p =
            std::env::temp_dir().join(format!("painel-cmd-mundo-{nome}-{}", std::process::id()));
        let _ = fs::remove_dir_all(&p);
        fs::create_dir_all(p.join("Mundo1")).unwrap();
        fs::write(p.join("Mundo1/level.dat"), "antigo").unwrap();
        fs::write(
            p.join("server.properties"),
            format!("server-port={porta}\nlevel-name=Mundo1\nlevel-seed=1\n"),
        )
        .unwrap();
        p
    }

    #[test]
    fn reseta_com_nome_certo_e_servidor_desligado() {
        let base = servidor("certo", 0);
        let g = Gerenciador::novo(Box::new(Mudo));
        let r = resetar_mundo_em(&base, &g, "Mundo1", &NovaSeed::Aleatoria).unwrap();
        assert!(
            r.mundo_antigo
                .starts_with("backups/mundos-antigos/resetados/Mundo1_antigo_")
        );
        assert!(!base.join("Mundo1").exists());
        assert!(base.join(&r.mundo_antigo).join("level.dat").is_file());
        fs::remove_dir_all(base).unwrap();
    }

    #[test]
    fn seguranca_confirmacao_errada_nao_mexe_em_nada() {
        let base = servidor("confirmacao", 0);
        let g = Gerenciador::novo(Box::new(Mudo));
        for errada in ["", "mundo1", "Mundo1 ", "world", "../Mundo1"] {
            let erro = resetar_mundo_em(&base, &g, errada, &NovaSeed::Manter).unwrap_err();
            assert!(erro.contains("não é o nome do mundo"), "{errada:?}: {erro}");
        }
        assert!(base.join("Mundo1/level.dat").is_file());
        fs::remove_dir_all(base).unwrap();
    }

    #[test]
    fn seguranca_recusa_com_servidor_ligado_fora_do_painel() {
        let ouvindo = std::net::TcpListener::bind("127.0.0.1:0").unwrap();
        let porta = ouvindo.local_addr().unwrap().port();
        let base = servidor("ligado", porta);
        let g = Gerenciador::novo(Box::new(Mudo));
        let erro = resetar_mundo_em(&base, &g, "Mundo1", &NovaSeed::Manter).unwrap_err();
        assert!(erro.contains("Desligue o servidor"), "{erro}");
        assert!(base.join("Mundo1/level.dat").is_file());
        drop(ouvindo);
        fs::remove_dir_all(base).unwrap();
    }

    #[test]
    fn seguranca_level_name_malicioso_e_recusado() {
        let base = servidor("level-name", 0);
        fs::write(
            base.join("server.properties"),
            "server-port=0\nlevel-name=../fora\n",
        )
        .unwrap();
        let g = Gerenciador::novo(Box::new(Mudo));
        assert!(resetar_mundo_em(&base, &g, "../fora", &NovaSeed::Manter).is_err());
        fs::remove_dir_all(base).unwrap();
    }
}
