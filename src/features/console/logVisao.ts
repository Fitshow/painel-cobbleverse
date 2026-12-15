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

/** Linhas a mais desenhadas antes e depois do que aparece. */
const FOLGA_LINHAS = 10

/**
 * Altura provável de uma linha ainda não desenhada, pelo número de letras que cabem na largura.
 * É só para a barra de rolagem; a altura de verdade é medida quando a linha aparece.
 */
export function estimarAltura(
  texto: string,
  letrasPorLinha: number,
  alturaTexto: number,
  alturaLinha: number,
): number {
  if (letrasPorLinha < 1) return alturaLinha
  const quebras = Math.max(1, Math.ceil(texto.length / letrasPorLinha)) - 1
  return alturaLinha + quebras * alturaTexto
}

/** Onde cada linha começa; a última posição é a altura total. */
export function posicoesDasLinhas(alturas: readonly number[]): number[] {
  const posicoes = [0]
  for (const altura of alturas) posicoes.push(posicoes[posicoes.length - 1] + altura)
  return posicoes
}

/** Última linha que começa em `y` ou antes. */
function linhaEm(posicoes: readonly number[], y: number): number {
  let baixo = 0
  let alto = Math.max(0, posicoes.length - 2)
  while (baixo < alto) {
    const meio = Math.ceil((baixo + alto) / 2)
    if (posicoes[meio] <= y) baixo = meio
    else alto = meio - 1
  }
  return baixo
}

/** Linhas a desenhar, quando cada uma pode ter uma altura. */
export function faixaPorPosicao(
  posicoes: readonly number[],
  rolagem: number,
  alturaVisivel: number,
): { inicio: number; fim: number } {
  const total = posicoes.length - 1
  return {
    inicio: Math.max(0, linhaEm(posicoes, rolagem) - FOLGA_LINHAS),
    fim: Math.min(total, linhaEm(posicoes, rolagem + alturaVisivel) + 1 + FOLGA_LINHAS),
  }
}

/** Folga, em pixels, para considerar que a rolagem está no fim. */
export const FOLGA_FIM = 24

/** A rolagem está no fim (ou perto)? Se estiver, novas linhas fazem a lista seguir. */
export function estaNoFim(rolagem: number, alturaTotal: number, alturaVisivel: number): boolean {
  return alturaTotal - (rolagem + alturaVisivel) <= FOLGA_FIM
}
