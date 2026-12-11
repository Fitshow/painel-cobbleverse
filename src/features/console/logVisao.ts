import type { LinhaLog, TipoLinha } from '@/shared/api'

export type FiltroLog = 'tudo' | 'erros' | 'chat' | 'jogadores' | 'spawns'

export const FILTROS: readonly { valor: FiltroLog; rotulo: string }[] = [
  { valor: 'tudo', rotulo: 'Tudo' },
  { valor: 'erros', rotulo: 'Erros' },
  { valor: 'chat', rotulo: 'Chat' },
  { valor: 'jogadores', rotulo: 'Jogadores' },
  { valor: 'spawns', rotulo: 'Spawns' },
]

const TIPOS_DO_FILTRO: Record<FiltroLog, readonly TipoLinha[] | null> = {
  tudo: null,
  erros: ['error', 'warn'],
  chat: ['chat'],
  jogadores: ['entrada', 'saida'],
  spawns: ['spawn'],
}

export const ROTULO_TIPO: Record<TipoLinha, string> = {
  info: 'INFO',
  warn: 'WARN',
  error: 'ERROR',
  chat: 'CHAT',
  entrada: 'JOIN',
  saida: 'LEAVE',
  spawn: 'SPAWN',
}

/** Quantas linhas acima do erro entram no trecho copiado. */
export const LINHAS_ANTES_DO_ERRO = 20

/** Linha com a posição dela na lista completa (para o trecho do erro). */
export interface LinhaNaVisao {
  indice: number
  linha: LinhaLog
}

/** Aplica o filtro de tipo e a busca (sem diferenciar maiúsculas). */
export function filtrarLinhas(
  linhas: readonly LinhaLog[],
  filtro: FiltroLog,
  busca: string,
): LinhaNaVisao[] {
  const tipos = TIPOS_DO_FILTRO[filtro]
  const termo = busca.trim().toLowerCase()
  const saida: LinhaNaVisao[] = []
  linhas.forEach((linha, indice) => {
    if (tipos && !tipos.includes(linha.tipo)) return
    if (termo && !linha.texto.toLowerCase().includes(termo)) return
    saida.push({ indice, linha })
  })
  return saida
}

/**
 * Separa o texto nos pedaços que batem com a busca, para destacar com `<mark>`.
 * Só devolve pedaços de texto: quem desenha monta elementos, nunca HTML.
 */
export function partesDestaque(
  texto: string,
  busca: string,
): { texto: string; destaque: boolean }[] {
  const termo = busca.trim().toLowerCase()
  if (!termo) return [{ texto, destaque: false }]
  const minusculo = texto.toLowerCase()
  const partes: { texto: string; destaque: boolean }[] = []
  let inicio = 0
  for (;;) {
    const achou = minusculo.indexOf(termo, inicio)
    if (achou === -1) break
    if (achou > inicio) partes.push({ texto: texto.slice(inicio, achou), destaque: false })
    partes.push({ texto: texto.slice(achou, achou + termo.length), destaque: true })
    inicio = achou + termo.length
  }
  if (inicio < texto.length) partes.push({ texto: texto.slice(inicio), destaque: false })
  return partes
}

export function linhaComoTexto(linha: LinhaLog): string {
  return `[${linha.hora}] ${ROTULO_TIPO[linha.tipo] ?? 'INFO'} ${linha.texto}`
}

/** O erro e as 20 linhas de antes, em texto, para colar numa conversa ou issue. */
export function trechoDoErro(linhas: readonly LinhaLog[], indice: number): string {
  const inicio = Math.max(0, indice - LINHAS_ANTES_DO_ERRO)
  return linhas
    .slice(inicio, indice + 1)
    .map(linhaComoTexto)
    .join('\n')
}

/** Folga, em pixels, para considerar que a rolagem está no fim. */
export const FOLGA_FIM = 24

/** A rolagem está no fim (ou perto)? Se estiver, novas linhas fazem a lista seguir. */
export function estaNoFim(rolagem: number, alturaTotal: number, alturaVisivel: number): boolean {
  return alturaTotal - (rolagem + alturaVisivel) <= FOLGA_FIM
}
