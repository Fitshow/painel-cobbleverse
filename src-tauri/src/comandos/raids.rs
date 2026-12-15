//! Comandos da chance de captura das raids: ler (V) e salvar (A).

use std::path::Path;
use std::time::SystemTime;

use tauri::AppHandle;

use crate::comandos::backups::base;
use crate::comandos::historico::registrar;
use crate::seguranca::nivel;
use crate::servidor::raids::{self, ChanceRaid};

/// Aviso devolvido ao salvar: o mod lê os arquivos ao iniciar.
pub const AVISO_PROXIMO_INICIO: &str = "Salvo. Vale no próximo início do servidor.";

/// Grava as chances e descreve o que mudou, para o histórico.
pub fn salvar_em(base: &Path, chances: &[ChanceRaid]) -> Result<String, String> {
    let mudou = raids::salvar(base, chances, SystemTime::now())?;
    Ok(if mudou.is_empty() {
        "nada mudou".into()
    } else {
        mudou
            .iter()
            .map(|e| format!("{e}★"))
            .collect::<Vec<_>>()
            .join(", ")
    })
}

/// Chance de captura de cada estrela, em porcentagem.
#[tauri::command]
pub fn obter_raids(app: AppHandle) -> Result<Vec<ChanceRaid>, String> {
    nivel::exigir("obter_raids")?;
    raids::ler(&base(&app)?)
}

/// Grava a chance de captura das estrelas enviadas (nível A).
#[tauri::command]
pub fn salvar_raids(app: AppHandle, chances: Vec<ChanceRaid>) -> Result<String, String> {
    nivel::exigir("salvar_raids")?;
    let resultado = base(&app).and_then(|b| salvar_em(&b, &chances));
    let detalhe = resultado.clone().unwrap_or_default();
    registrar("salvar_raids", &resultado, &detalhe);
    resultado.map(|_| AVISO_PROXIMO_INICIO.into())
}

#[cfg(test)]
mod testes {
    use super::*;
    use std::fs;

    #[test]
    fn descreve_as_estrelas_alteradas() {
        let base = std::env::temp_dir().join(format!("painel-cmd-raids-{}", std::process::id()));
        let _ = fs::remove_dir_all(&base);
        fs::create_dir_all(base.join(raids::PASTA)).unwrap();
        for arquivo in raids::ARQUIVOS {
            fs::write(
                base.join(raids::PASTA).join(arquivo),
                "{\n\t\"catch_rate\": 0.5\n}",
            )
            .unwrap();
        }
        let chance = |estrelas, porcentagem| ChanceRaid {
            estrelas,
            porcentagem,
        };
        assert_eq!(salvar_em(&base, &[chance(1, 50)]).unwrap(), "nada mudou");
        assert_eq!(
            salvar_em(&base, &[chance(2, 40), chance(5, 60)]).unwrap(),
            "2★, 5★"
        );
        assert!(salvar_em(&base, &[chance(3, 200)]).is_err());
        fs::remove_dir_all(base).unwrap();
    }
}
