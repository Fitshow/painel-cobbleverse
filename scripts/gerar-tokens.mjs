// Gera src/shared/styles/tokens.css a partir do tokens.json do design system.
// Uso:  node scripts/gerar-tokens.mjs              (grava o CSS)
//       node scripts/gerar-tokens.mjs --verificar  (falha se o CSS estiver desatualizado; usado no CI)
import { readFileSync, writeFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'

const ORIGEM = fileURLToPath(new URL('../src/shared/styles/tokens.json', import.meta.url))
const DESTINO = fileURLToPath(new URL('../src/shared/styles/tokens.css', import.meta.url))
const NOME_VALIDO = /^[a-z][a-z0-9-]*$/
const VALOR_VALIDO = /^[#a-zA-Z0-9 .,()%"'{}-]+$/

function variavel(nome, valor) {
  if (!NOME_VALIDO.test(nome)) throw new Error(`Nome de token inválido: ${nome}`)
  const texto = String(valor)
  if (!VALOR_VALIDO.test(texto) || /[;{}]/.test(texto.replace(/^\{[a-z0-9-]+\}$/, ''))) {
    throw new Error(`Valor inválido no token ${nome}: ${texto}`)
  }
  const referencia = /^\{([a-z0-9-]+)\}$/.exec(texto)
  return `  --${nome}: ${referencia ? `var(--${referencia[1]})` : texto};`
}

export function gerarCss(tokens) {
  const temas = tokens.color.themes.map((t) => t.id)
  const porTema = (lista) => (tema) => lista.map((t) => variavel(t.name, t.value[tema]))
  const cores = porTema(tokens.color.tokens)
  const sombras = porTema(tokens.shadow.tokens)

  const blocos = temas.map((tema, i) => {
    const seletor = i === 0 ? `:root,\n[data-theme='${tema}']` : `[data-theme='${tema}']`
    return `${seletor} {\n  color-scheme: ${tema};\n${[...cores(tema), ...sombras(tema)].join('\n')}\n}`
  })

  const fixos = [
    ...tokens.spacing.tokens.map((t) => variavel(t.name, t.value)),
    ...tokens.radius.tokens.map((t) => variavel(t.name, t.value)),
    ...tokens.layout.tokens.map((t) => variavel(t.name, t.value)),
    ...Object.entries(tokens.type.families).map(([nome, valor]) =>
      variavel(`font-${nome}`, valor.replaceAll('"', "'")),
    ),
    ...tokens.type.groups.flatMap((g) =>
      g.styles.flatMap((s) => [
        variavel(`${s.name}-size`, s.fontSize),
        variavel(`${s.name}-line`, s.lineHeight),
      ]),
    ),
  ]

  const estilos = tokens.type.groups.flatMap((g) =>
    g.styles.map((s) => {
      if (!NOME_VALIDO.test(s.name)) throw new Error(`Estilo inválido: ${s.name}`)
      const regras = [
        `font-family: var(--font-${g.family});`,
        `font-size: var(--${s.name}-size);`,
        `line-height: var(--${s.name}-line);`,
        `font-weight: ${s.fontWeight};`,
        s.letterSpacing && `letter-spacing: ${s.letterSpacing};`,
        s.textTransform && `text-transform: ${s.textTransform};`,
        g.name === 'Números' && 'font-variant-numeric: tabular-nums;',
      ].filter(Boolean)
      return `.${s.name} {\n${regras.map((r) => `  ${r}`).join('\n')}\n}`
    }),
  )

  return (
    [
      `/* Gerado por scripts/gerar-tokens.mjs a partir de tokens.json (${tokens.name} v${tokens.version}). Não edite à mão. */`,
      ...blocos,
      `:root {\n${fixos.join('\n')}\n}`,
      ...estilos,
    ].join('\n\n') + '\n'
  )
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const css = gerarCss(JSON.parse(readFileSync(ORIGEM, 'utf8')))
  if (process.argv.includes('--verificar')) {
    const atual = readFileSync(DESTINO, 'utf8').replace(/\r\n/g, '\n')
    if (atual !== css) {
      console.error('tokens.css está desatualizado. Rode: npm run tokens')
      process.exit(1)
    }
    console.log('✔ tokens.css em dia com o tokens.json')
  } else {
    writeFileSync(DESTINO, css)
    console.log('✔ tokens.css gerado')
  }
}
