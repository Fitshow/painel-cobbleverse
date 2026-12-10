// @vitest-environment node
// Issue #18: o modelo de ameaças cobre os requisitos, cada risco aponta uma issue, e a lista de entradas bate com o documento.
import { readFileSync } from 'node:fs'

const doc = readFileSync('docs/seguranca.md', 'utf8')
const lista = JSON.parse(readFileSync('seguranca/entradas-maliciosas.json', 'utf8'))
const linhasDeRisco = doc.split('\n').filter((l) => /^\|\s*R\d+\s*\|/.test(l))

describe('docs/seguranca.md', () => {
  it.each(['RNF-09', 'RNF-10', 'RNF-11', 'RNF-12', 'RNF-13', 'RNF-14', 'RNF-15', 'RNF-04'])(
    'cita o %s',
    (rnf) => {
      expect(doc).toContain(rnf)
    },
  )

  it.each([
    'Injeção de comando',
    'Execução por shell',
    'Path traversal',
    'Zip slip',
    'Zip bomb',
    'XSS',
    'RCON exposto',
    'webhook',
  ])('trata o risco "%s"', (risco) => {
    expect(linhasDeRisco.some((l) => l.toLowerCase().includes(risco.toLowerCase()))).toBe(true)
  })

  it('cada risco tem requisito, issue e teste previsto', () => {
    expect(linhasDeRisco.length).toBeGreaterThanOrEqual(10)
    for (const linha of linhasDeRisco) {
      const colunas = linha.split('|').map((c) => c.trim())
      const [, id, , , requisito, issues, testes] = colunas
      expect(requisito, id).toMatch(/RNF-\d+/)
      expect(issues, id).toMatch(/#\d+/)
      expect(testes.length, id).toBeGreaterThan(5)
    }
  })

  it('IDs dos riscos são sequenciais', () => {
    const ids = linhasDeRisco.map((l) => Number(l.match(/R(\d+)/)?.[1]))
    expect(ids).toEqual(ids.map((_, i) => i + 1))
  })

  it('toda lista do JSON aparece no documento e tem o que esperar', () => {
    for (const [nome, valor] of Object.entries(lista)) {
      if (nome === '_sobre') continue
      expect(doc, nome).toContain(`\`${nome}\``)
      expect((valor as { esperado: string }).esperado.length).toBeGreaterThan(10)
    }
  })
})
