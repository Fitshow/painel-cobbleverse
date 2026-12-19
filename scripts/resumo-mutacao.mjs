// Junta os relatórios JSON do Stryker de cada área (#74): nota geral, nota por arquivo e a lista dos
// mutantes sobreviventes, em Markdown para o resumo do workflow.
// Uso: node scripts/resumo-mutacao.mjs <pasta com os mutation.json>
import { readdirSync, readFileSync, statSync } from 'node:fs'
import { join, relative, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'

/** Contam na nota (mesma conta do Stryker): mortos e estourados contra sobreviventes e sem cobertura. */
const DETECTADOS = new Set(['Killed', 'Timeout'])
const NAO_DETECTADOS = new Set(['Survived', 'NoCoverage'])

/** Nota em %, com uma casa; `null` sem mutante que conte. */
export function nota(detectados, naoDetectados) {
  const total = detectados + naoDetectados
  return total === 0 ? null : Math.round((detectados / total) * 1000) / 10
}

/**
 * Soma os relatórios. Um arquivo que aparece em dois relatórios fica com o último (não deveria
 * acontecer: as áreas não se sobrepõem).
 */
export function resumir(relatorios) {
  const arquivos = new Map()
  for (const relatorio of relatorios) {
    for (const [caminho, arquivo] of Object.entries(relatorio.files ?? {})) {
      arquivos.set(caminho.replaceAll('\\', '/'), arquivo.mutants ?? [])
    }
  }
  const porArquivo = []
  const sobreviventes = []
  let detectados = 0
  let naoDetectados = 0
  for (const [caminho, mutantes] of [...arquivos].sort(([a], [b]) => a.localeCompare(b))) {
    let d = 0
    let n = 0
    for (const m of mutantes) {
      if (DETECTADOS.has(m.status)) d++
      else if (NAO_DETECTADOS.has(m.status)) {
        n++
        sobreviventes.push({
          arquivo: caminho,
          linha: m.location?.start?.line ?? 0,
          mutador: String(m.mutatorName ?? ''),
          status: m.status,
          troca: String(m.replacement ?? ''),
        })
      }
    }
    detectados += d
    naoDetectados += n
    porArquivo.push({ arquivo: caminho, nota: nota(d, n), detectados: d, naoDetectados: n })
  }
  return {
    nota: nota(detectados, naoDetectados),
    detectados,
    naoDetectados,
    porArquivo,
    sobreviventes,
  }
}

/** Texto do código num bloco de Markdown: sem quebra de linha e sem crase que feche o bloco. */
export function trecho(texto) {
  const uma = texto.replace(/\s+/g, ' ').trim()
  const curta = uma.length > 80 ? `${uma.slice(0, 79)}…` : uma
  return curta.replaceAll('`', 'ˋ').replaceAll('|', '\\|')
}

export function markdown(resumo, meta = 70) {
  const linhas = [
    '# Testes de mutação do front',
    '',
    resumo.nota === null
      ? 'Nenhum mutante contou para a nota.'
      : `**Nota: ${resumo.nota}%** (meta: ${meta}%) · ${resumo.detectados} detectados · ${resumo.naoDetectados} não detectados`,
    '',
    '## Nota por arquivo',
    '',
    '| Arquivo | Nota | Não detectados |',
    '| --- | ---: | ---: |',
    ...[...resumo.porArquivo]
      .sort((a, b) => (a.nota ?? 101) - (b.nota ?? 101) || a.arquivo.localeCompare(b.arquivo))
      .map(
        (a) => `| ${a.arquivo} | ${a.nota === null ? '—' : `${a.nota}%`} | ${a.naoDetectados} |`,
      ),
    '',
    `## Mutantes sobreviventes (${resumo.sobreviventes.length})`,
    '',
  ]
  if (resumo.sobreviventes.length === 0) linhas.push('Nenhum.')
  else {
    linhas.push(
      '| Arquivo | Linha | Mutação | Situação | Troca |',
      '| --- | ---: | --- | --- | --- |',
    )
    for (const s of resumo.sobreviventes) {
      const situacao = s.status === 'NoCoverage' ? 'sem teste' : 'sobreviveu'
      linhas.push(
        `| ${s.arquivo} | ${s.linha} | ${trecho(s.mutador)} | ${situacao} | \`${trecho(s.troca)}\` |`,
      )
    }
  }
  return `${linhas.join('\n')}\n`
}

/** Todos os mutation.json dentro da pasta (um por área, cada um na sua subpasta). */
export function lerRelatorios(pasta) {
  const achados = []
  const visitar = (dir) => {
    for (const nome of readdirSync(dir)) {
      const caminho = join(dir, nome)
      if (statSync(caminho).isDirectory()) visitar(caminho)
      else if (nome === 'mutation.json') achados.push(caminho)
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
    console.error('Uso: node scripts/resumo-mutacao.mjs <pasta com os mutation.json>')
    process.exit(2)
  }
  const relatorios = lerRelatorios(pasta)
  if (relatorios.length === 0) {
    console.error(`Nenhum mutation.json em ${pasta}.`)
    process.exit(1)
  }
  process.stdout.write(markdown(resumir(relatorios.map((r) => r.dados))))
}
