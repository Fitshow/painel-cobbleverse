# Instruções para agentes

- Front em `src/` (React + TypeScript + Vite); backend em `src-tauri/` (Rust + Tauri 2).
- Siga [docs/arquitetura.md](docs/arquitetura.md): pastas, padrão de comandos Tauri, padrão de testes e regras de segurança.
- Uma feature não importa outra feature nem `app/`; `shared/` não importa `features/` nem `app/` (regra `arquitetura/fronteiras` do ESLint).
- Regras de negócio do servidor ficam em `src-tauri/src/servidor/` sem depender do Tauri, com testes unitários.
- Commits seguem Conventional Commits (`tipo(escopo): descrição`), validados pelo commitlint.
- Não registre nem exponha tokens, senhas, IPs pessoais ou dados de jogadores. Não coloque segredos em código, testes, logs ou arquivos versionados.
- Todo `#[tauri::command]` novo valida a entrada no Rust e ganha teste.
- Não amplie `src-tauri/capabilities/` nem a CSP sem justificar.
- Evite `any`, `dangerouslySetInnerHTML` e dependências novas sem necessidade.
- Cobertura mínima de 80% no front (`npm run test:coverage`).
- Toda entrega traz testes unitários e testes de segurança (entradas maliciosas, texto do servidor nunca como HTML, ações destrutivas só com confirmação). Use as listas de `seguranca/entradas-maliciosas.json` e siga os riscos de [docs/seguranca.md](docs/seguranca.md).

## Validação

```bash
npm run format:check && npm run lint && npm run test:coverage && npm run build
npm run rust:check
```

Se uma verificação não puder ser executada, diga qual e por quê, sem afirmar que passou.
