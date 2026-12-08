## O que muda

<!-- Uma ou duas frases. Referencie a issue: Closes #123 -->

## Como testar

- [ ] `npm run lint`, `npm run test` e `npm run build`
- [ ] `npm run rust:check` (se mexeu em `src-tauri/`)
- [ ] Testei no app (`npm run tauri dev`)

## Checklist de segurança

- [ ] Nenhum segredo, token, senha ou IP pessoal no código, nos testes ou nos logs
- [ ] Novos comandos Tauri validam a entrada no Rust (não confiam no frontend)
- [ ] Não adicionei permissões em `src-tauri/capabilities/` sem necessidade
