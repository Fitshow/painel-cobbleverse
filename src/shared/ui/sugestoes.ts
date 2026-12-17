export interface Sugestao {
  id: string
  /** Onde começa o trecho que casou (para sublinhar). */
  inicio: number
  tamanho: number
}

/**
 * Sugestões no estilo do chat do Minecraft. Casa, nesta ordem de regra (a ordem da lista é mantida):
 * no início do id (`minecraft:vil…`), no início do nome sem namespace (`vil…`) ou logo depois de `_` (`…_plains`).
 * Ignora maiúsculas. Texto vazio devolve tudo, sem trecho marcado.
 */
export function sugerir(lista: readonly string[], texto: string): Sugestao[] {
  const q = texto.trim().toLowerCase()
  const saida: Sugestao[] = []
  for (const id of lista) {
    if (!q) {
      saida.push({ id, inicio: id.length, tamanho: 0 })
      continue
    }
    const baixo = id.toLowerCase()
    if (baixo.startsWith(q)) {
      saida.push({ id, inicio: 0, tamanho: q.length })
      continue
    }
    const doisPontos = baixo.indexOf(':')
    if (doisPontos >= 0 && baixo.startsWith(q, doisPontos + 1)) {
      saida.push({ id, inicio: doisPontos + 1, tamanho: q.length })
      continue
    }
    const sublinhado = baixo.indexOf(`_${q}`)
    if (sublinhado >= 0) saida.push({ id, inicio: sublinhado + 1, tamanho: q.length })
  }
  return saida
}

/** Quantas trocas, inclusões ou exclusões de letra levam `a` a `b`. */
function distancia(a: string, b: string): number {
  let anterior = Array.from({ length: b.length + 1 }, (_, j) => j)
  for (let i = 1; i <= a.length; i++) {
    const linha = [i]
    for (let j = 1; j <= b.length; j++) {
      const troca = anterior[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1)
      linha.push(Math.min(troca, anterior[j] + 1, linha[j - 1] + 1))
    }
    anterior = linha
  }
  return anterior[b.length]
}

const nomeSemNamespace = (id: string) => id.slice(id.indexOf(':') + 1)

/**
 * Para quando `sugerir` não acha nada: ids com o nome parecido com o digitado (até uma letra
 * errada a cada 4, ex.: `sheers` → `shears`), do mais parecido ao menos, sem trecho marcado.
 */
export function parecidos(lista: readonly string[], texto: string, maximo = 5): Sugestao[] {
  const q = nomeSemNamespace(texto.trim().toLowerCase())
  if (q.length < 3) return []
  const limite = Math.max(1, Math.floor(q.length / 4))
  return lista
    .map((id) => ({ id, d: distancia(q, nomeSemNamespace(id.toLowerCase())) }))
    .filter((p) => p.d <= limite)
    .sort((a, b) => a.d - b.d)
    .slice(0, maximo)
    .map(({ id }) => ({ id, inicio: id.length, tamanho: 0 }))
}

/** Resto do id que falta digitar, mostrado em cinza dentro do campo. */
export function restoDoNome(id: string, texto: string): string {
  const q = texto.toLowerCase()
  if (!q || !id) return ''
  const baixo = id.toLowerCase()
  if (baixo.startsWith(q)) return id.slice(q.length)
  const nome = baixo.slice(baixo.indexOf(':') + 1)
  return nome.startsWith(q) ? id.slice(id.length - nome.length + q.length) : ''
}

export const JANELA_SUGESTOES = 8

/** Primeiro índice visível para manter a sugestão atual na janela (com 3 acima dela, como no chat). */
export function inicioDaJanela(
  selecionada: number,
  total: number,
  janela = JANELA_SUGESTOES,
): number {
  return Math.max(0, Math.min(selecionada - 3, total - janela))
}
