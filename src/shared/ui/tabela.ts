export type Direcao = 'asc' | 'desc'

/** Compara textos e números como uma pessoa espera ("Item 2" antes de "Item 10"). */
export function comparar(a: string | number, b: string | number): number {
  if (typeof a === 'number' && typeof b === 'number') return a - b
  return String(a).localeCompare(String(b), 'pt-BR', { numeric: true, sensitivity: 'base' })
}

export function ordenar<T>(
  linhas: readonly T[],
  valor: (linha: T) => string | number,
  direcao: Direcao,
): T[] {
  const sinal = direcao === 'asc' ? 1 : -1
  return [...linhas].sort((x, y) => sinal * comparar(valor(x), valor(y)))
}

/** Acima disso a tabela só desenha as linhas visíveis. */
export const LIMITE_VIRTUALIZAR = 200
export const FOLGA_LINHAS = 10

/** Faixa de linhas a desenhar para a posição da rolagem. */
export function faixaVisivel(
  total: number,
  rolagem: number,
  alturaVisivel: number,
  alturaLinha: number,
): { inicio: number; fim: number } {
  const inicio = Math.max(0, Math.floor(rolagem / alturaLinha) - FOLGA_LINHAS)
  const fim = Math.min(total, Math.ceil((rolagem + alturaVisivel) / alturaLinha) + FOLGA_LINHAS)
  return { inicio, fim }
}

/**
 * Páginas a mostrar na navegação (a partir de 0): todas até 7; acima disso a primeira, a última e
 * as vizinhas da atual, com `null` no lugar das puladas.
 */
export function paginasVisiveis(total: number, atual: number): (number | null)[] {
  if (total <= 7) return Array.from({ length: total }, (_, i) => i)
  const meio = Math.min(Math.max(atual, 2), total - 3)
  const lista: (number | null)[] = [0]
  if (meio - 1 > 1) lista.push(null)
  for (let p = Math.max(1, meio - 1); p <= Math.min(total - 2, meio + 1); p++) lista.push(p)
  if (meio + 1 < total - 2) lista.push(null)
  lista.push(total - 1)
  return lista
}

/** Quantas páginas cabem `total` itens, no mínimo 1. */
export function contarPaginas(total: number, porPagina: number): number {
  return Math.max(1, Math.ceil(total / porPagina))
}
