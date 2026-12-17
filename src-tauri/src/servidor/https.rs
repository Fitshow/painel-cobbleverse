//! Agente HTTPS único do painel: só HTTPS, sem redirecionamento e com tempo limite. Usa o TLS do
//! Windows (`native-tls`), o único ativado no `Cargo.toml`; sem dizer isso, o ureq procura o
//! rustls e entra em pânico na primeira conexão. As raízes também são as do Windows: o padrão do
//! ureq é a lista da Mozilla (`webpki-roots`), que não está no build, e aí nenhum certificado vale.

use std::time::Duration;

use ureq::tls::{RootCerts, TlsConfig, TlsProvider};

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
                .root_certs(RootCerts::PlatformVerifier)
                .build(),
        )
        .build()
        .into()
}

#[cfg(test)]
mod testes {
    use super::*;

    /// Usa a rede: `cargo test -- --ignored`. Um webhook falso tem de voltar com status HTTP
    /// (404), e não com erro de certificado antes de chegar ao Discord.
    #[test]
    #[ignore]
    fn certificado_do_discord_vale() {
        let resposta = agente(Duration::from_secs(10))
            .post("https://discord.com/api/webhooks/123456789012345678/TokenFalso_de-Teste")
            .content_type("application/json")
            .send(b"{}".as_slice())
            .expect("a conexão TLS tem de funcionar");
        assert!(resposta.status().is_client_error());
    }
}
