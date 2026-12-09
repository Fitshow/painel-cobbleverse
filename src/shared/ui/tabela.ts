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
