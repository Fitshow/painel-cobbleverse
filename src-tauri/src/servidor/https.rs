//! Agente HTTPS único do painel: só HTTPS, sem redirecionamento e com tempo limite. Usa o TLS do
//! Windows (`native-tls`), o único ativado no `Cargo.toml`; sem dizer isso, o ureq procura o
//! rustls e entra em pânico na primeira conexão.

use std::time::Duration;

use ureq::tls::{TlsConfig, TlsProvider};

/// Agente para uma chamada: os erros HTTP voltam como status, para quem chama decidir.
pub fn agente(tempo_limite: Duration) -> ureq::Agent {
    ureq::Agent::config_builder()
        .timeout_global(Some(tempo_limite))
        .max_redirects(0)
        .http_status_as_error(false)
        .https_only(true)
        .tls_config(
            TlsConfig::builder()
                .provider(TlsProvider::NativeTls)
                .build(),
        )
        .build()
        .into()
}
