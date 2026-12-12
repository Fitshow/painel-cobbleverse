# Painel COBBLEVERSE

App para Windows que controla o servidor de Minecraft do modpack COBBLEVERSE (Cobblemon):
console, jogadores, backups, mapa, mods e configurações, sem editar arquivos à mão.

Feito com **Tauri 2** (backend em Rust) e **React + TypeScript + Vite** (interface).

## Pré-requisitos (Windows)

- [Node.js 24](https://nodejs.org/)
- [Rust](https://rustup.rs/) (toolchain `stable`, MSVC)
- Microsoft C++ Build Tools ("Desenvolvimento para desktop com C++")
- WebView2 (já vem no Windows 10/11)

## Como rodar

```bash
npm install          # instala dependências e ativa os hooks do Husky
cp .env.example .env.local
npm run tauri dev    # abre o app em modo desenvolvimento
```

⚠️ No `.env.local`, aponte `PAINEL_PASTA_BASE` para uma **cópia** do servidor, nunca para a pasta
de verdade: o painel liga o servidor, restaura backups e altera mods e configurações.

Para gerar a pasta portátil: `npm run tauri build` e depois `npm run portatil` (sai em `dist-portatil/`).

## Pasta do app

O app não é instalado. Tudo fica numa pasta, que pode ser arrastada para outro lugar do PC com o
servidor parado e o painel fechado:

```
Server Cobbleverse/
  Painel COBBLEVERSE.exe   abre o app
  servidor/                server.jar, mods, config, world, backup...
  painel/                  config.json e histórico, criados pelo app
```

Use uma pasta em que você possa gravar (não `Arquivos de Programas`) e que não seja sincronizada
pelo OneDrive. O Java 21 vem do app do Modrinth, então em outro PC ele precisa estar instalado.

## Scripts

| Script                                | O que faz                                                              |
| ------------------------------------- | ---------------------------------------------------------------------- |
| `npm run dev`                         | Só a interface no navegador, com dados simulados                       |
| `npm run tauri dev`                   | App completo                                                           |
| `npm run lint` / `lint:fix`           | ESLint                                                                 |
| `npm run format` / `format:check`     | Prettier                                                               |
| `npm run test` / `test:watch`         | Vitest com cobertura (mínimo 80%)                                      |
| `npm run audit`                       | `npm audit` das dependências de produção                               |
| `npm run verificar:build`             | Confere que o modo simulado não entrou no build de produção            |
| `npm run portatil`                    | Monta a pasta portátil depois do `npm run tauri build`                 |
| `npm run tokens` / `tokens:verificar` | Gera o `tokens.css` a partir do design system / confere se está em dia |
| `npm run rust:check`                  | `cargo fmt --check`, `clippy -D warnings` e `cargo test`               |
| `npm run rust:cobertura`              | Cobertura do Rust com `cargo-llvm-cov` (mínimo 80% das linhas)         |

## Estrutura

```
src/
  app/                 shell do app: rotas, layout, provedores
  features/<tela>/     uma pasta por tela; não importa outra feature
  shared/              ui, api e estilos comuns
  test/                utilitários e dados falsos dos testes
src-tauri/
  src/lib.rs           registro dos comandos Tauri
  src/comandos/        comandos por tela (validam e chamam as regras)
  src/servidor/        regras do servidor (sem Tauri, com testes)
  src/seguranca/       guarda de caminhos, validações, níveis de ação
  capabilities/        permissões da janela (mínimas)
  tauri.conf.json      janela e CSP
```

Detalhes, padrão de comandos, padrão de testes e regras de segurança: [docs/arquitetura.md](docs/arquitetura.md).

## Padrão de commits e PRs

- **Conventional Commits**, validado pelo commitlint no hook `commit-msg`:
  `feat`, `fix`, `docs`, `style`, `refactor`, `perf`, `test`, `build`, `ci`, `chore`, `revert`.
  Exemplo: `feat(console): envia comandos pelo painel`.
- **Hooks (Husky):** `pre-commit` roda lint-staged (ESLint, Prettier, rustfmt);
  `pre-push` roda os testes.
- **Branches:** `feat/<issue>-descricao`, `fix/...`, `refactor/...`, `chore/...`.
- Tudo entra na `main` por **pull request**, com o CI verde.

## CI/CD

- `pr-to-trunk.yml` e `push-on-trunk.yml` chamam `ci.yml`: audit, formatação, lint,
  testes com cobertura, build do front e `verificar:build`; `cargo fmt`, `clippy`, `cargo test` com cobertura (`cargo-llvm-cov`, mínimo 80% das linhas,
  relatório HTML salvo como artefato `cobertura-rust`) e `cargo audit` no Rust.
- `release.yml`: ao criar uma tag `v*` cujo commit esteja na `main`, gera a pasta
  portátil (`Server-Cobbleverse.zip`) num rascunho de release.
- Dependabot atualiza Actions, npm e Cargo toda semana.

## Configurar no GitHub (uma vez)

Essas proteções ficam nas configurações do repositório, não no código:

1. **Settings → Rules → Rulesets → New branch ruleset** para `main`:
   exigir pull request (1 aprovação se houver mais gente), exigir os checks
   `Continuous Integration / Frontend` e `Continuous Integration / Backend (Rust)`,
   bloquear force push e exclusão.
2. **Settings → Advanced Security:** ativar _Dependabot alerts_, _Secret scanning_,
   _Push protection_ e _Private vulnerability reporting_.
3. **Settings → Actions → General:** _Workflow permissions_ = _Read repository contents_.

Veja também [SECURITY.md](SECURITY.md).
