# Painel COBBLEVERSE

App para Windows que controla um servidor de Minecraft do modpack COBBLEVERSE (Cobblemon) sem
editar arquivos à mão e sem deixar uma janela de console aberta.

**[⬇ Baixar a versão mais recente](https://github.com/Fitshow/painel-cobbleverse/releases/latest)**
(`Server-Cobbleverse.zip`, Windows 10/11)

## O que ele faz

- **Início:** estado do servidor, jogadores online, memória, disco e último backup.
- **Console:** log ao vivo com filtros, comandos com autocompletar e uma tabela de comandos úteis,
  com mensagens coloridas.
- **Jogadores:** whitelist, OPs, banidos, teleporte, itens, modo de jogo, kick e ban, e histórico
  de sessões.
- **Desempenho:** gráficos de TPS, MSPT, memória e CPU, e relatório do Spark.
- **Backups:** cria, apaga e restaura backups do Textile Backup.
- **Mundo:** pré-geração com o Chunky, BlueMap, localizar biomas e estruturas, busca no Ledger e
  reset do mundo.
- **Mods e Datapacks:** liga e desliga, e adiciona mods arrastando o `.jar`.
- **Agendamentos:** reinícios, backups e comandos programados. O servidor também reinicia sozinho
  depois de travar.
- **Rede e Acesso:** endereços, teste de portas, mensagem para os amigos e aviso no Discord.
- **Configurações:** `server.properties`, game rules, memória, raids e avisos de spawn.

O painel fica na bandeja do Windows ao fechar a janela. As ações que apagam ou substituem algo
pedem confirmação, e tudo o que o painel faz fica no histórico. As novidades de cada versão estão
em [Releases](https://github.com/Fitshow/painel-cobbleverse/releases).

## Instalar

O app não tem instalador e não precisa de administrador: ele é uma pasta.

```
Server Cobbleverse/
  Painel COBBLEVERSE.exe   abre o app
  servidor/                server.jar, mods, config, world, backups...
  painel/                  config.json e histórico, criados pelo app
```

1. Baixe o `Server-Cobbleverse.zip` e extraia numa pasta em que você possa gravar (não
   `Arquivos de Programas`) e que não seja sincronizada pelo OneDrive.
2. Com o servidor parado, mova os arquivos do servidor (a pasta que tem o `server.jar`) para
   dentro de `servidor/`. O `iniciar-servidor.bat` pode ficar lá como reserva, mas o painel não
   precisa dele.
3. Abra o `Painel COBBLEVERSE.exe` e confira, em Configurações, o Java e a memória (os mesmos
   `-Xms`/`-Xmx` do `.bat`). O painel usa o Java 21 que vem com o app do Modrinth.

A pasta inteira pode mudar de lugar, desde que o servidor esteja parado e o painel fechado.

**Atualizar:** feche o painel e extraia o zip novo por cima. O zip só traz o `.exe` e a pasta
`servidor` vazia, então não apaga nada.

### "O Windows protegeu o computador"

O `.exe` não tem assinatura de código. Na primeira abertura, o SmartScreen mostra esse aviso:
clique em **Mais informações → Executar assim mesmo**. Se o Controle Inteligente de Aplicativos
(Smart App Control) estiver ligado, o Windows bloqueia o app sem dar a opção de abrir mesmo assim.
Para ver se ele está ligado: Segurança do Windows → Controle de aplicativos e do navegador →
Controle Inteligente de Aplicativos.

Opções avaliadas para assinar o app numa versão futura:

| Opção                                       | Custo             | Observação                                                      |
| ------------------------------------------- | ----------------- | --------------------------------------------------------------- |
| Sem assinatura (v1.0)                       | nenhum            | Serve onde o Smart App Control está desligado                   |
| Azure Artifact Signing (ex-Trusted Signing) | assinatura mensal | Valida a identidade; conferir se aceita pessoa física no Brasil |
| Certificado OV de uma autoridade            | anual             | Exige token físico; a reputação no SmartScreen vem com o tempo  |
| Certificado autoassinado                    | nenhum            | Não adianta: o Windows não confia nele                          |

## Desenvolvimento

Feito com **Tauri 2** (backend em Rust) e **React + TypeScript + Vite** (interface).

### Pré-requisitos (Windows)

- [Node.js 24](https://nodejs.org/)
- [Rust](https://rustup.rs/) (toolchain `stable`, MSVC)
- Microsoft C++ Build Tools ("Desenvolvimento para desktop com C++")
- WebView2 (já vem no Windows 10/11)

### Como rodar

```bash
npm install          # instala dependências e ativa os hooks do Husky
cp .env.example .env.local
npm run tauri dev    # abre o app em modo desenvolvimento
```

⚠️ No `.env.local`, aponte `PAINEL_PASTA_BASE` para uma **cópia** do servidor, nunca para a pasta
de verdade: o painel liga o servidor, restaura backups e altera mods e configurações. O build de
produção ignora essa variável e usa a pasta do `.exe`.

Para gerar a pasta portátil: `npm run tauri build` e depois `npm run portatil` (sai em `dist-portatil/`).

### Scripts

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

### Estrutura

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

### Padrão de commits e PRs

- **Conventional Commits**, validado pelo commitlint no hook `commit-msg`:
  `feat`, `fix`, `docs`, `style`, `refactor`, `perf`, `test`, `build`, `ci`, `chore`, `revert`.
  Exemplo: `feat(console): envia comandos pelo painel`.
- **Hooks (Husky):** `pre-commit` roda lint-staged (ESLint, Prettier, rustfmt);
  `pre-push` roda os testes.
- **Branches:** `feat/<issue>-descricao`, `fix/...`, `refactor/...`, `chore/...`.
- Tudo entra na `main` por **pull request**, com o CI verde.

### CI/CD

- `pr-to-trunk.yml` e `push-on-trunk.yml` chamam `ci.yml`: audit, formatação, lint,
  testes com cobertura, build do front e `verificar:build`; `cargo fmt`, `clippy`, `cargo test` com cobertura (`cargo-llvm-cov`, mínimo 80% das linhas,
  relatório HTML salvo como artefato `cobertura-rust`) e `cargo audit` no Rust.
- `release.yml`: ao criar uma tag `v*` cujo commit esteja na `main`, gera a pasta
  portátil (`Server-Cobbleverse.zip`) num rascunho de release. As notas ficam em
  `docs/release/v<versão>.md` e são coladas no rascunho antes de publicar.
- Dependabot atualiza Actions, npm e Cargo toda semana.

### Configurar no GitHub (uma vez)

Essas proteções ficam nas configurações do repositório, não no código:

1. **Settings → Rules → Rulesets → New branch ruleset** para `main`:
   exigir pull request (1 aprovação se houver mais gente), exigir os checks
   `Continuous Integration / Frontend` e `Continuous Integration / Backend (Rust)`,
   bloquear force push e exclusão.
2. **Settings → Advanced Security:** ativar _Dependabot alerts_, _Secret scanning_,
   _Push protection_ e _Private vulnerability reporting_.
3. **Settings → Actions → General:** _Workflow permissions_ = _Read repository contents_.

Veja também [SECURITY.md](SECURITY.md).
