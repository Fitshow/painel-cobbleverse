// @vitest-environment node
// Issue #74: testes de mutação do front com o Stryker, num workflow só manual.
import { readdirSync, readFileSync, statSync } from 'node:fs'
import { join, matchesGlob } from 'node:path'

import stryker, { AREAS, MUTAR, arquivosDaArea } from '../stryker.config.mjs'
import viteConfig from '../vite.config'

const workflow = readFileSync('.github/workflows/mutacao.yml', 'utf8')
const gitignore = readFileSync('.gitignore', 'utf8').split(/\r?\n/)

function arquivos(dir: string): string[] {
  return readdirSync(dir).flatMap((nome) => {
    const caminho = join(dir, nome).replaceAll('\\', '/')
    return statSync(caminho).isDirectory() ? arquivos(caminho) : [caminho]
  })
}

/** O que um `mutate` do Stryker pega: algum padrão positivo e nenhum `!`. */
function selecionados(padroes: readonly string[], lista: readonly string[]) {
  const sim = padroes.filter((p) => !p.startsWith('!'))
  const nao = padroes.filter((p) => p.startsWith('!')).map((p) => p.slice(1))
  return lista.filter(
    (f) => sim.some((p) => matchesGlob(f, p)) && !nao.some((p) => matchesGlob(f, p)),
  )
}

const fonte = arquivos('src')

describe('configuração do Stryker', () => {
  it('muta os mesmos arquivos que a cobertura mede, nunca os testes', () => {
    const cobertura = viteConfig.test?.coverage
    if (!cobertura || !('include' in cobertura)) throw new Error('cobertura sem include')
    expect(MUTAR[0]).toBe(cobertura.include?.[0])
    for (const fora of cobertura.exclude ?? []) expect(MUTAR).toContain(`!${fora}`)
    expect(MUTAR).toContain('!src/test/**')
    // O backend simulado não vai para o build de produção: fica fora da nota.
    expect(MUTAR).toContain('!src/shared/api/simulado/**')
    expect(selecionados(MUTAR, fonte).filter((f) => f.includes('/simulado/'))).toEqual([])
    const mutados = selecionados(MUTAR, fonte)
    expect(mutados.length).toBeGreaterThan(100)
    expect(mutados.filter((f) => /\.test\.tsx?$|\/index\.ts$|^src\/test\//.test(f))).toEqual([])
  })

  it('as áreas juntas cobrem cada arquivo mutado uma vez só', () => {
    const tudo = selecionados(MUTAR, fonte)
    const vezes = new Map(tudo.map((f) => [f, 0]))
    for (const area of Object.keys(AREAS)) {
      for (const f of selecionados(arquivosDaArea(area), fonte)) {
        expect(vezes.has(f), `${f} está na área ${area} mas fora do MUTAR`).toBe(true)
        vezes.set(f, (vezes.get(f) ?? 0) + 1)
      }
    }
    expect([...vezes].filter(([, n]) => n !== 1)).toEqual([])
  })

  it('cada área mantém as exclusões; sem área, o front inteiro; área estranha é recusada', () => {
    for (const area of Object.keys(AREAS)) {
      expect(arquivosDaArea(area)).toEqual(
        expect.arrayContaining(MUTAR.filter((p) => p.startsWith('!'))),
      )
    }
    expect(arquivosDaArea(undefined)).toBe(MUTAR)
    expect(arquivosDaArea('')).toBe(MUTAR)
    for (const estranha of ['outra', '__proto__', 'toString', 'jogadores;rm -rf /', '../src']) {
      expect(() => arquivosDaArea(estranha)).toThrow('desconhecida')
    }
    expect(stryker.mutate).toBe(MUTAR)
  })

  it('usa o Vitest do projeto, mede por teste e deixa os estáticos de fora', () => {
    expect(stryker.testRunner).toBe('vitest')
    expect(stryker.vitest).toEqual({ configFile: 'vite.config.ts' })
    expect(stryker.coverageAnalysis).toBe('perTest')
    expect(stryker.ignoreStatic).toBe(true)
  })

  it('a meta é 70% e a nota baixa não derruba a execução', () => {
    expect(stryker.thresholds).toEqual({ high: 80, low: 70, break: null })
  })

  it('não copia o target do Rust nem o .env.local para a pasta temporária', () => {
    expect(stryker.ignorePatterns).toEqual(
      expect.arrayContaining(['/src-tauri/target', '/src-tauri/gen', '/.env.local', '/reports']),
    )
    // Os testes leem tauri.conf.json e as permissões: o resto de src-tauri precisa ir junto.
    expect(stryker.ignorePatterns).not.toContain('/src-tauri')
  })

  it('o relatório e a pasta temporária ficam fora do git', () => {
    expect(stryker.htmlReporter?.fileName).toBe('reports/mutation/index.html')
    expect(stryker.jsonReporter?.fileName).toBe('reports/mutation/mutation.json')
    expect(gitignore).toEqual(expect.arrayContaining(['reports', '.stryker-tmp']))
    expect(stryker.tempDirName).toBe('.stryker-tmp')
  })
})

describe('workflow de mutação', () => {
  it('só roda manualmente', () => {
    const gatilhos = workflow.match(/^on:\n((?: {2}.*\n)+)/m)?.[1] ?? ''
    expect(gatilhos.trim()).toBe('workflow_dispatch:')
  })

  it('só lê o repositório e não guarda a credencial do checkout', () => {
    expect(workflow).toMatch(/^permissions:\n {2}contents: read\n/m)
    expect(workflow).not.toMatch(/: write/)
    const checkouts = workflow.match(/uses: actions\/checkout@/g) ?? []
    const semCredencial = workflow.match(/persist-credentials: false/g) ?? []
    expect(semCredencial.length).toBe(checkouts.length)
  })

  it('a matriz tem exatamente as áreas da configuração', () => {
    const bloco = workflow.match(/^ {8}area:\n((?: {10}- .*\n)+)/m)?.[1] ?? ''
    const areas = bloco
      .split('\n')
      .map((l) => l.trim().replace(/^- /, ''))
      .filter(Boolean)
    expect(areas).toEqual(Object.keys(AREAS))
    expect(workflow).toContain('MUTACAO_AREA: ${{ matrix.area }}')
  })

  it('roda o script do projeto, publica cada relatório e junta o resumo', () => {
    expect(workflow).toContain('run: npm ci')
    expect(workflow).toContain('run: npm run test:mutacao')
    expect(workflow).toContain('path: reports/mutation/')
    expect(workflow).toContain('name: mutacao-${{ matrix.area }}')
    expect(workflow).toContain('pattern: mutacao-*')
    expect(workflow).toContain('node scripts/resumo-mutacao.mjs relatorios')
    expect(workflow).toContain('$GITHUB_STEP_SUMMARY')
    expect(workflow).toMatch(/Summarize\n {8}shell: bash\n/)
  })

  it('só usa valores da matriz fixa: nenhuma entrada de quem dispara nem segredos', () => {
    const expressoes = workflow.match(/\$\{\{[^}]*\}\}/g) ?? []
    expect(expressoes.length).toBeGreaterThan(0)
    for (const e of expressoes) expect(e).toBe('${{ matrix.area }}')
    expect(workflow).not.toMatch(/secrets\.|github\.event|inputs\./)
  })
})
