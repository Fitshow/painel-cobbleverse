// @vitest-environment node
import { spawnSync } from 'node:child_process'
import { readFileSync } from 'node:fs'

import { gerarCss } from './gerar-tokens.mjs'

const tokens = JSON.parse(readFileSync('src/shared/styles/tokens.json', 'utf8'))

function copia() {
  return structuredClone(tokens)
}

describe('gerar-tokens', () => {
  it('o tokens.css versionado está em dia com o tokens.json', () => {
    const atual = readFileSync('src/shared/styles/tokens.css', 'utf8').replace(/\r\n/g, '\n')
    expect(atual).toBe(gerarCss(tokens))
    expect(spawnSync(process.execPath, ['scripts/gerar-tokens.mjs', '--verificar']).status).toBe(0)
  })

  it('gera os dois temas, com o escuro como padrão', () => {
    const css = gerarCss(tokens)
    expect(css).toMatch(/:root,\n\[data-theme='dark'\] \{\n {2}color-scheme: dark;/)
    expect(css).toContain("[data-theme='light'] {")
    expect(css).toContain('--brand: #f6c90e;')
    expect(css).toContain('--brand: #f2c200;')
  })

  it('transforma referências em var()', () => {
    const css = gerarCss(tokens)
    expect(css).toContain('--focus: var(--brand);')
    expect(css).toContain('--focus: var(--brand-text);')
  })

  it('inclui espaçamento, raios, layout, fontes e estilos de texto', () => {
    const css = gerarCss(tokens)
    for (const token of [
      '--space-4: 16px;',
      '--radius-lg: 12px;',
      '--sidebar-width: 232px;',
      '--control-height: 36px;',
      '--font-mono:',
      '--body-size: 14px;',
    ]) {
      expect(css).toContain(token)
    }
    expect(css).toMatch(/\.metric \{[^}]*font-variant-numeric: tabular-nums;/)
    expect(css).toMatch(/\.overline \{[^}]*text-transform: uppercase;/)
  })

  it.each([
    ['nome com espaço', (t: typeof tokens) => (t.color.tokens[0].name = 'bg fundo')],
    [
      'nome que injeta regra',
      (t: typeof tokens) => (t.spacing.tokens[0].name = 'x;}body{display:none'),
    ],
    [
      'valor que fecha a regra',
      (t: typeof tokens) => (t.color.tokens[0].value.dark = 'red; } body { display: none'),
    ],
    [
      'valor com url()',
      (t: typeof tokens) => (t.radius.tokens[0].value = 'url(javascript:alert(1))'),
    ],
    [
      'estilo de texto com nome inválido',
      (t: typeof tokens) => (t.type.groups[0].styles[0].name = 'a b'),
    ],
  ])('recusa %s', (_caso, estragar) => {
    const t = copia()
    estragar(t)
    expect(() => gerarCss(t)).toThrow()
  })
})
