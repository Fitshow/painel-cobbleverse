// @vitest-environment node
// Issue #74: o resumo junta os relatórios das áreas e lista os mutantes sobreviventes.
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

import { lerRelatorios, markdown, nota, resumir } from './resumo-mutacao.mjs'

function mutante(status: string, linha = 1, extra: Record<string, unknown> = {}) {
  return {
    status,
    mutatorName: 'ConditionalExpression',
    replacement: 'true',
    location: { start: { line: linha, column: 1 } },
    ...extra,
  }
}

const areaA = {
  files: {
    'src/a.ts': { mutants: [mutante('Killed'), mutante('Survived', 7), mutante('Timeout')] },
  },
}
const areaB = {
  files: {
    'src\\b.tsx': {
      mutants: [
        mutante('NoCoverage', 3),
        mutante('Ignored'),
        mutante('CompileError'),
        mutante('Killed'),
      ],
    },
  },
}

describe('nota', () => {
  it('é a conta do Stryker, com uma casa', () => {
    expect(nota(2, 1)).toBe(66.7)
    expect(nota(7, 3)).toBe(70)
    expect(nota(0, 0)).toBeNull()
  })
})

describe('resumir', () => {
  it('junta as áreas e conta só mortos, estourados, sobreviventes e sem cobertura', () => {
    const r = resumir([areaA, areaB])
    expect(r).toMatchObject({ detectados: 3, naoDetectados: 2, nota: 60 })
    expect(r.porArquivo).toEqual([
      { arquivo: 'src/a.ts', nota: 66.7, detectados: 2, naoDetectados: 1 },
      { arquivo: 'src/b.tsx', nota: 50, detectados: 1, naoDetectados: 1 },
    ])
    expect(r.sobreviventes.map((s) => [s.arquivo, s.linha, s.status])).toEqual([
      ['src/a.ts', 7, 'Survived'],
      ['src/b.tsx', 3, 'NoCoverage'],
    ])
  })

  it('aguenta relatório sem arquivos e mutante sem posição', () => {
    const r = resumir([{}, { files: { 'src/c.ts': { mutants: [{ status: 'Survived' }] } } }])
    expect(r.sobreviventes).toEqual([
      { arquivo: 'src/c.ts', linha: 0, mutador: '', status: 'Survived', troca: '' },
    ])
    expect(resumir([]).nota).toBeNull()
  })
})

describe('markdown', () => {
  it('mostra a nota, a meta, o pior arquivo primeiro e cada sobrevivente', () => {
    const texto = markdown(resumir([areaA, areaB]))
    expect(texto).toContain('**Nota: 60%** (meta: 70%) · 3 detectados · 2 não detectados')
    expect(texto.indexOf('| src/b.tsx | 50% | 1 |')).toBeLessThan(
      texto.indexOf('| src/a.ts | 66.7% | 1 |'),
    )
    expect(texto).toContain('## Mutantes sobreviventes (2)')
    expect(texto).toContain('| src/a.ts | 7 | ConditionalExpression | sobreviveu | `true` |')
    expect(texto).toContain('| src/b.tsx | 3 | ConditionalExpression | sem teste | `true` |')
  })

  it('sem sobreviventes diz "Nenhum."; sem mutantes, que nada contou', () => {
    expect(
      markdown(resumir([{ files: { 'src/a.ts': { mutants: [mutante('Killed')] } } }])),
    ).toContain('Nenhum.')
    expect(markdown(resumir([]))).toContain('Nenhum mutante contou para a nota.')
  })

  it('segurança: código do mutante não quebra a tabela nem fecha o bloco de código', () => {
    const malicioso = 'a`b|c\n## Título falso\n<img src=x onerror=alert(1)>'
    const texto = markdown(
      resumir([
        {
          files: { 'src/a.ts': { mutants: [mutante('Survived', 1, { replacement: malicioso })] } },
        },
      ]),
    )
    const linha = texto.split('\n').find((l) => l.startsWith('| src/a.ts | 1 |')) ?? ''
    expect(linha).not.toContain('`b')
    expect(linha).toContain('\\|')
    expect(texto).not.toMatch(/^## Título falso/m)
    // Cada sobrevivente fica numa linha só da tabela.
    expect(texto.split('\n').filter((l) => l.startsWith('| src/a.ts | 1 |'))).toHaveLength(1)
  })

  it('troca longa é cortada com reticências', () => {
    const longa = 'x'.repeat(200)
    const texto = markdown(
      resumir([
        { files: { 'src/a.ts': { mutants: [mutante('Survived', 1, { replacement: longa })] } } },
      ]),
    )
    expect(texto).toContain(`\`${'x'.repeat(79)}…\``)
  })
})

describe('lerRelatorios', () => {
  it('acha um mutation.json por subpasta, em ordem', () => {
    const pasta = mkdtempSync(join(tmpdir(), 'mutacao-'))
    try {
      for (const [area, dados] of [
        ['mutacao-b', areaB],
        ['mutacao-a', areaA],
      ] as const) {
        mkdirSync(join(pasta, area))
        writeFileSync(join(pasta, area, 'mutation.json'), JSON.stringify(dados))
        writeFileSync(join(pasta, area, 'index.html'), '<html></html>')
      }
      const lidos = lerRelatorios(pasta)
      expect(lidos.map((r) => r.caminho.replaceAll('\\', '/'))).toEqual([
        'mutacao-a/mutation.json',
        'mutacao-b/mutation.json',
      ])
      expect(resumir(lidos.map((r) => r.dados)).nota).toBe(60)
    } finally {
      rmSync(pasta, { recursive: true, force: true })
    }
  })
})
