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
