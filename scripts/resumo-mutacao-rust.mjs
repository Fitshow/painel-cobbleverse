// Junta os outcomes.json do cargo-mutants de cada parte (#75): nota por grupo contra a meta da issue,
// nota por arquivo e a lista dos mutantes sobreviventes, em Markdown para o resumo do workflow.
// Uso: node scripts/resumo-mutacao-rust.mjs <pasta com os outcomes.json>
import { readdirSync, readFileSync, statSync } from 'node:fs'
import { join, relative, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'

import { nota, trecho } from './resumo-mutacao.mjs'

/** Metas da #75: o que toca o servidor e a segurança precisa de testes mais fortes. */
export const GRUPOS = [
  { nome: 'servidor', prefixo: 'src/servidor/', meta: 80 },
  { nome: 'seguranca', prefixo: 'src/seguranca/', meta: 80 },
  { nome: 'resto', prefixo: '', meta: 70 },
]

export function grupoDe(arquivo) {
  return GRUPOS.find((g) => arquivo.startsWith(g.prefixo)) ?? GRUPOS[GRUPOS.length - 1]
}

/** Estourar o tempo conta como detectado (o mutante travou um teste), como no Stryker. */
const DETECTADOS = new Set(['CaughtMutant', 'Timeout'])

/** Tira o "arquivo:linha:coluna: " do começo do nome: sobra a mudança, como "replace > with >= in f". */
function mudanca(nome, arquivo) {
  const texto = String(nome ?? '')
  return texto.replaceAll('\\', '/').startsWith(arquivo) ? texto.replace(/^[^ ]*: /, '') : texto
}

export function resumir(resultados) {
  const arquivos = new Map()
  const sobreviventes = []
  let basesQuebradas = 0
  let inviaveis = 0
  for (const resultado of resultados) {
    for (const o of resultado.outcomes ?? []) {
      if (o.scenario === 'Baseline') {
        if (o.summary !== 'Success') basesQuebradas++
        continue
      }
      const m = o.scenario?.Mutant
      if (!m) continue
      if (o.summary === 'Unviable') {
        inviaveis++
        continue
      }
      const arquivo = String(m.file ?? '').replaceAll('\\', '/')
      const conta = arquivos.get(arquivo) ?? { d: 0, n: 0 }
      if (DETECTADOS.has(o.summary)) conta.d++
      else if (o.summary === 'MissedMutant') {
        conta.n++
        sobreviventes.push({
          arquivo,
          linha: m.span?.start?.line ?? 0,
          funcao: String(m.function?.function_name ?? ''),
          mudanca: mudanca(m.name, arquivo),
        })
      } else continue
      arquivos.set(arquivo, conta)
    }
  }
  const porArquivo = [...arquivos]
    .sort(([a], [b]) => a.localeCompare(b))
    .map(([arquivo, { d, n }]) => ({
      arquivo,
      nota: nota(d, n),
      detectados: d,
      naoDetectados: n,
    }))
  const porGrupo = GRUPOS.map((g) => {
    const deles = porArquivo.filter((a) => grupoDe(a.arquivo) === g)
    const d = deles.reduce((s, a) => s + a.detectados, 0)
    const n = deles.reduce((s, a) => s + a.naoDetectados, 0)
    const notaGrupo = nota(d, n)
    return {
      grupo: g.nome,
      meta: g.meta,
      nota: notaGrupo,
      detectados: d,
      naoDetectados: n,
      atingiu: notaGrupo === null || notaGrupo >= g.meta,
    }
  })
  const detectados = porArquivo.reduce((s, a) => s + a.detectados, 0)
  const naoDetectados = porArquivo.reduce((s, a) => s + a.naoDetectados, 0)
  sobreviventes.sort((a, b) => a.arquivo.localeCompare(b.arquivo) || a.linha - b.linha)
  return {
    nota: nota(detectados, naoDetectados),
    detectados,
    naoDetectados,
    inviaveis,
    basesQuebradas,
    porGrupo,
    porArquivo,
    sobreviventes,
  }
}

export function markdown(resumo) {
  const linhas = ['# Testes de mutação do Rust', '']
  if (resumo.basesQuebradas > 0) {
    linhas.push(
      `**Atenção:** a base sem mutação não passou em ${resumo.basesQuebradas} parte(s); os mutantes delas não foram testados.`,
      '',
    )
  }
  linhas.push(
    resumo.nota === null
      ? 'Nenhum mutante contou para a nota.'
      : `**Nota: ${resumo.nota}%** · ${resumo.detectados} detectados · ${resumo.naoDetectados} não detectados · ${resumo.inviaveis} não compilaram (fora da nota)`,
    '',
    '## Metas',
    '',
    '| Grupo | Nota | Meta | Situação |',
    '| --- | ---: | ---: | --- |',
    ...resumo.porGrupo.map(
      (g) =>
        `| ${g.grupo} | ${g.nota === null ? '—' : `${g.nota}%`} | ${g.meta}% | ${g.nota === null ? 'sem mutantes' : g.atingiu ? 'atingida' : 'abaixo'} |`,
    ),
    '',
    '## Nota por arquivo',
    '',
    '| Arquivo | Nota | Não detectados |',
    '| --- | ---: | ---: |',
    ...[...resumo.porArquivo]
      .sort((a, b) => (a.nota ?? 101) - (b.nota ?? 101) || a.arquivo.localeCompare(b.arquivo))
      .map(
        (a) =>
          `| ${trecho(a.arquivo)} | ${a.nota === null ? '—' : `${a.nota}%`} | ${a.naoDetectados} |`,
      ),
    '',
    `## Mutantes sobreviventes (${resumo.sobreviventes.length})`,
    '',
  )
  if (resumo.sobreviventes.length === 0) linhas.push('Nenhum.')
  else {
    linhas.push('| Arquivo | Linha | Função | Mudança |', '| --- | ---: | --- | --- |')
    for (const s of resumo.sobreviventes) {
      linhas.push(
        `| ${trecho(s.arquivo)} | ${s.linha} | ${trecho(s.funcao)} | \`${trecho(s.mudanca)}\` |`,
      )
    }
  }
  return `${linhas.join('\n')}\n`
}

/** Todos os outcomes.json dentro da pasta (um por parte, cada um na sua subpasta). */
export function lerResultados(pasta) {
  const achados = []
  const visitar = (dir) => {
    for (const nome of readdirSync(dir)) {
      const caminho = join(dir, nome)
      if (statSync(caminho).isDirectory()) visitar(caminho)
      else if (nome === 'outcomes.json') achados.push(caminho)
    }
  }
  visitar(pasta)
  return achados
    .sort()
    .map((c) => ({ caminho: relative(pasta, c), dados: JSON.parse(readFileSync(c, 'utf8')) }))
}

if (process.argv[1] && fileURLToPath(import.meta.url) === resolve(process.argv[1])) {
  const pasta = process.argv[2]
  if (!pasta) {
    console.error('Uso: node scripts/resumo-mutacao-rust.mjs <pasta com os outcomes.json>')
    process.exit(2)
  }
  const resultados = lerResultados(pasta)
  if (resultados.length === 0) {
    console.error(`Nenhum outcomes.json em ${pasta}.`)
    process.exit(1)
  }
  process.stdout.write(markdown(resumir(resultados.map((r) => r.dados))))
}
