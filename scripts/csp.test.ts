// @vitest-environment node
// Issue #15 (RNF-13): a única origem externa permitida é o mc-heads.net, e só para imagens.
import { readFileSync } from 'node:fs'

import viteConfig from '../vite.config'

const config = JSON.parse(readFileSync('src-tauri/tauri.conf.json', 'utf8'))
const csp: string = config.app.security.csp
const diretivas = Object.fromEntries(
  csp
    .split(';')
    .map((d) => d.trim().split(/\s+/))
    .filter((partes) => partes[0])
    .map(([nome, ...valores]) => [nome, valores]),
)

describe('CSP do Tauri', () => {
  it('img-src libera só o app, data: e https://mc-heads.net', () => {
    expect(diretivas['img-src']).toEqual(["'self'", 'data:', 'https://mc-heads.net'])
  })

  it('nenhuma outra diretiva libera site externo', () => {
    const externos = Object.entries(diretivas)
      .filter(([nome]) => nome !== 'img-src')
      .flatMap(([, valores]) =>
        (valores as string[]).filter((v) => /^https?:\/\//.test(v) && v !== 'http://ipc.localhost'),
      )
    expect(externos).toEqual([])
  })

  it('o build não embute fontes em data:, que a CSP bloquearia', () => {
    const limite = viteConfig.build?.assetsInlineLimit
    if (typeof limite !== 'function') throw new Error('assetsInlineLimit precisa ser uma função')
    expect(diretivas['font-src'] ?? diretivas['default-src']).not.toContain('data:')
    expect(limite('inter-greek-400.woff2', Buffer.alloc(0))).toBe(false)
    expect(limite('inter-greek-400.woff', Buffer.alloc(0))).toBe(false)
    expect(limite('icone.png', Buffer.alloc(0))).toBeUndefined()
  })

  it('não usa curingas nem libera scripts inline', () => {
    expect(csp).not.toMatch(/\*|'unsafe-eval'/)
    expect(diretivas['script-src'] ?? diretivas['default-src']).not.toContain("'unsafe-inline'")
    expect(diretivas['default-src']).toEqual(["'self'"])
  })
})

describe('proteção contra poluição de protótipo', () => {
  it('o app congela depois dos imports e antes de montar, no lugar do Tauri', () => {
    const main = readFileSync('src/main.tsx', 'utf8')
    const chamada = main.indexOf('\ncongelarPrototipos()')
    expect(chamada).toBeGreaterThan(main.lastIndexOf('\nimport '))
    expect(chamada).toBeLessThan(main.indexOf('createRoot(document'))
    // Com `true`, o recharts quebra ao carregar e a janela abre em branco.
    expect(config.app.security.freezePrototype).toBe(false)
  })
})
