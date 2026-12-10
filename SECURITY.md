# Segurança

## Como reportar

Não abra issue pública para vulnerabilidades. Use **Security → Report a vulnerability**
(Private vulnerability reporting) neste repositório.

## Modelo de ameaças

Ativos, entradas, atacantes, riscos e mitigações estão em [docs/seguranca.md](docs/seguranca.md). As entradas maliciosas usadas nos testes ficam em [seguranca/entradas-maliciosas.json](seguranca/entradas-maliciosas.json).

## Regras do projeto

- Segredos ficam fora do Git: só `.env.example` é versionado, com valores de exemplo.
- Todo comando Tauri (`#[tauri::command]`) valida a entrada no Rust. O frontend não é confiável.
- Leitura de arquivos usa nomes fixos dentro da pasta do servidor; nada de caminho arbitrário vindo da tela.
- Comandos de console são normalizados (`servidor::comando::normalizar`): sem quebra de linha, sem caracteres de controle, até 256 caracteres.
- Permissões do Tauri (`src-tauri/capabilities/`) são mínimas; cada nova permissão precisa de justificativa no PR.
- A CSP em `src-tauri/tauri.conf.json` só libera o próprio app e `mc-heads.net` (skins).
- Dependências são auditadas no CI (`npm audit` e `cargo audit`) e atualizadas pelo Dependabot.
