// @vitest-environment node
// Issue #75: testes de mutação do Rust com o cargo-mutants, num workflow só manual.
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

import { GRUPOS, grupoDe, lerResultados, markdown, resumir } from './resumo-mutacao-rust.mjs'

const workflow = readFileSync('.github/workflows/mutacao-rust.yml', 'utf8')
const config = readFileSync('src-tauri/.cargo/mutants.toml', 'utf8')
const cargo = readFileSync('src-tauri/Cargo.toml', 'utf8')
const gitignore = readFileSync('src-tauri/.gitignore', 'utf8').split(/\r?\n/)

function mutante(summary: string, arquivo: string, linha = 1, funcao = 'f', troca = '>=') {
  return {
    scenario: {
      Mutant: {
        name: `${arquivo}:${linha}:5: replace > with ${troca} in ${funcao}`,
        file: arquivo,
        function: { function_name: funcao },
        span: { start: { line: linha, column: 5 } },
        replacement: troca,
        genre: 'BinaryOperator',
      },
    },
    summary,
  }
}

const base = { scenario: 'Baseline', summary: 'Success' }

const parte0 = {
  outcomes: [
    base,
    mutante('CaughtMutant', 'src/servidor/rcon.rs'),
    mutante('MissedMutant', 'src/servidor/rcon.rs', 40, 'ler_pacote'),
    mutante('Timeout', 'src/seguranca/caminho.rs'),
    mutante('Unviable', 'src/seguranca/caminho.rs'),
  ],
}
const parte1 = {
  outcomes: [
    base,
    mutante('CaughtMutant', 'src/comandos/jogadores.rs'),
    mutante('CaughtMutant', 'src/comandos/jogadores.rs'),
    mutante('MissedMutant', 'src\\lib.rs', 9, 'run'),
    mutante('CaughtMutant', 'src/servidor/rcon.rs'),
    mutante('CaughtMutant', 'src/servidor/rcon.rs'),
    mutante('CaughtMutant', 'src/servidor/rcon.rs'),
  ],
}

describe('configuração do cargo-mutants', () => {
  it('deixa só o main.rs de fora e usa o perfil sem depuração', () => {
    expect(config).toMatch(/^exclude_globs = \["src\/main\.rs"\]$/m)
    expect(config).toMatch(/^profile = "mutants"$/m)
    const perfil = cargo.match(/^\[profile\.mutants\]\n((?:.+\n)+)/m)?.[1] ?? ''
    expect(perfil).toContain('inherits = "test"')
    expect(perfil).toContain('debug = "none"')
  })

  it('o relatório fica fora do git', () => {
    expect(gitignore).toContain('/mutants.out*/')
  })
})

describe('workflow de mutação do Rust', () => {
  it('só roda manualmente', () => {
    const gatilhos = workflow.match(/^on:\n((?: {2}.*\n)+)/m)?.[1] ?? ''
    expect(gatilhos.trim()).toBe('workflow_dispatch:')
  })

  it('só lê o repositório e não guarda a credencial do checkout', () => {
    expect(workflow).toMatch(/^permissions:\n {2}contents: read\n/m)
    expect(workflow).not.toMatch(/: write/)
    const checkouts = workflow.match(/uses: actions\/checkout@/g) ?? []
    const semCredencial = workflow.match(/persist-credentials: false/g) ?? []
    expect(checkouts.length).toBe(2)
    expect(semCredencial.length).toBe(checkouts.length)
  })

  it('cada parte da matriz roda exatamente uma fatia, e todas as fatias rodam', () => {
    const partes = JSON.parse(workflow.match(/^ {8}parte: (\[.*\])$/m)?.[1] ?? '[]') as number[]
    const total = Number(workflow.match(/--shard \$\{\{ matrix\.parte \}\}\/(\d+)/)?.[1])
    expect(total).toBeGreaterThan(1)
    expect(partes).toEqual(Array.from({ length: total }, (_, i) => i))
    expect(workflow).toContain('--sharding round-robin')
  })

  it('muta o checkout descartável e só aceita como resultado mutante perdido ou lento', () => {
    expect(workflow).toContain('cargo mutants --in-place')
    expect(workflow).toContain(
      'if [ "$status" -ne 0 ] && [ "$status" -ne 2 ] && [ "$status" -ne 3 ]; then exit "$status"; fi',
    )
  })

  it('publica cada relatório e junta o resumo', () => {
    expect(workflow).toContain('path: src-tauri/mutants.out/')
    expect(workflow).toContain('name: mutacao-rust-${{ matrix.parte }}')
    expect(workflow).toContain('pattern: mutacao-rust-*')
    expect(workflow).toContain('node scripts/resumo-mutacao-rust.mjs relatorios')
    expect(workflow).toContain('$GITHUB_STEP_SUMMARY')
    expect(workflow).toMatch(/Summarize\n {8}shell: bash\n/)
  })

  it('só usa valores da matriz fixa: nenhuma entrada de quem dispara nem segredos', () => {
    const expressoes = workflow.match(/\$\{\{[^}]*\}\}/g) ?? []
    expect(expressoes.length).toBeGreaterThan(0)
    for (const e of expressoes) expect(e).toBe('${{ matrix.parte }}')
    expect(workflow).not.toMatch(/secrets\.|github\.event|inputs\./)
  })
})

describe('grupoDe', () => {
  it('servidor e segurança têm meta de 80%; o resto, 70%', () => {
    expect(grupoDe('src/servidor/rcon.rs')).toMatchObject({ nome: 'servidor', meta: 80 })
    expect(grupoDe('src/seguranca/nivel.rs')).toMatchObject({ nome: 'seguranca', meta: 80 })
    expect(grupoDe('src/comandos/jogadores.rs')).toMatchObject({ nome: 'resto', meta: 70 })
    expect(grupoDe('src/lib.rs')).toMatchObject({ nome: 'resto', meta: 70 })
    // Nome parecido não engana o prefixo.
    expect(grupoDe('src/servidor_falso.rs').nome).toBe('resto')
    expect(GRUPOS.map((g) => g.nome)).toEqual(['servidor', 'seguranca', 'resto'])
  })
})

describe('resumir', () => {
  const resumo = resumir([parte0, parte1])

  it('conta pego e estourado como detectados; inviável fica fora da nota', () => {
    expect(resumo).toMatchObject({
      detectados: 7,
      naoDetectados: 2,
      inviaveis: 1,
      basesQuebradas: 0,
      nota: 77.8,
    })
  })

  it('soma as partes por arquivo e normaliza a barra do Windows', () => {
    expect(resumo.porArquivo).toEqual([
      { arquivo: 'src/comandos/jogadores.rs', nota: 100, detectados: 2, naoDetectados: 0 },
      { arquivo: 'src/lib.rs', nota: 0, detectados: 0, naoDetectados: 1 },
      { arquivo: 'src/seguranca/caminho.rs', nota: 100, detectados: 1, naoDetectados: 0 },
      { arquivo: 'src/servidor/rcon.rs', nota: 80, detectados: 4, naoDetectados: 1 },
    ])
  })

  it('compara cada grupo com a sua meta', () => {
    expect(resumo.porGrupo).toEqual([
      { grupo: 'servidor', meta: 80, nota: 80, detectados: 4, naoDetectados: 1, atingiu: true },
      { grupo: 'seguranca', meta: 80, nota: 100, detectados: 1, naoDetectados: 0, atingiu: true },
      { grupo: 'resto', meta: 70, nota: 66.7, detectados: 2, naoDetectados: 1, atingiu: false },
    ])
  })

  it('lista os sobreviventes com a função e a mudança, sem o prefixo do arquivo', () => {
    expect(resumo.sobreviventes).toEqual([
      { arquivo: 'src/lib.rs', linha: 9, funcao: 'run', mudanca: 'replace > with >= in run' },
      {
        arquivo: 'src/servidor/rcon.rs',
        linha: 40,
        funcao: 'ler_pacote',
        mudanca: 'replace > with >= in ler_pacote',
      },
    ])
  })

  it('avisa a base quebrada e aguenta resultado vazio ou estranho', () => {
    const quebrado = resumir([
      { outcomes: [{ scenario: 'Baseline', summary: 'Failure' }] },
      {},
      { outcomes: [{ scenario: { Outro: {} }, summary: 'CaughtMutant' }] },
    ])
    expect(quebrado).toMatchObject({ basesQuebradas: 1, nota: null, porArquivo: [] })
    expect(quebrado.porGrupo.every((g) => g.atingiu && g.nota === null)).toBe(true)
    expect(markdown(quebrado)).toContain('não passou em 1 parte(s)')
    expect(markdown(quebrado)).toContain('Nenhum mutante contou para a nota.')
    expect(markdown(quebrado)).toContain('| servidor | — | 80% | sem mutantes |')
  })
})

describe('markdown', () => {
  it('mostra a nota, as metas, o pior arquivo primeiro e os sobreviventes', () => {
    const texto = markdown(resumir([parte0, parte1]))
    expect(texto).toContain('**Nota: 77.8%** · 7 detectados · 2 não detectados · 1 não compilaram')
    expect(texto).toContain('| servidor | 80% | 80% | atingida |')
    expect(texto).toContain('| resto | 66.7% | 70% | abaixo |')
    expect(texto.indexOf('| src/lib.rs | 0% |')).toBeLessThan(
      texto.indexOf('| src/servidor/rcon.rs | 80% |'),
    )
    expect(texto).toContain('## Mutantes sobreviventes (2)')
    expect(texto).toContain(
      '| src/servidor/rcon.rs | 40 | ler_pacote | `replace > with >= in ler_pacote` |',
    )
    expect(texto).not.toContain('Atenção')
  })

  it('código com crase, barra vertical ou quebra de linha não quebra a tabela', () => {
    const malicioso = mutante('MissedMutant', 'src/servidor/x.rs', 3, 'f|g', '`a`\n| b')
    const texto = markdown(resumir([{ outcomes: [malicioso] }]))
    const linha = texto.split('\n').find((l) => l.startsWith('| src/servidor/x.rs | 3 |')) ?? ''
    expect(linha).toContain('f\\|g')
    expect(linha).toContain('ˋaˋ \\| b')
    expect(linha.match(/`/g)?.length).toBe(2)
  })

  it('sem sobreviventes diz "Nenhum."', () => {
    expect(markdown(resumir([{ outcomes: [mutante('CaughtMutant', 'src/a.rs')] }]))).toContain(
      '## Mutantes sobreviventes (0)\n\nNenhum.',
    )
  })
})

describe('lerResultados', () => {
  it('acha um outcomes.json por subpasta, em ordem, e ignora o resto', () => {
    const pasta = mkdtempSync(join(tmpdir(), 'mutacao-rust-'))
    try {
      for (const [parte, dados] of [
        ['mutacao-rust-1', parte1],
        ['mutacao-rust-0', parte0],
      ] as const) {
        mkdirSync(join(pasta, parte, 'log'), { recursive: true })
        writeFileSync(join(pasta, parte, 'outcomes.json'), JSON.stringify(dados))
        writeFileSync(join(pasta, parte, 'log', 'baseline.log'), 'ok')
        writeFileSync(join(pasta, parte, 'missed.txt'), '')
      }
      const lidos = lerResultados(pasta)
      expect(lidos.map((r) => r.caminho.replaceAll('\\', '/'))).toEqual([
        'mutacao-rust-0/outcomes.json',
        'mutacao-rust-1/outcomes.json',
      ])
      expect(lidos[0]?.dados).toEqual(parte0)
    } finally {
      rmSync(pasta, { recursive: true, force: true })
    }
  })
})
