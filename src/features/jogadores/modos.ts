import type { ModoJogo } from '@/shared/api'

/** Botões de modo de jogo da lista online, na ordem da tela: letra, nome e cor de cada um. */
export const MODOS_JOGO: readonly { modo: ModoJogo; letra: string; nome: string }[] = [
  { modo: 'aventura', letra: 'A', nome: 'Aventura' },
  { modo: 'criativo', letra: 'C', nome: 'Criativo' },
  { modo: 'sobrevivencia', letra: 'S', nome: 'Sobrevivência' },
  { modo: 'espectador', letra: 'E', nome: 'Espectador' },
]

export function nomeDoModo(modo: ModoJogo): string {
  return MODOS_JOGO.find((m) => m.modo === modo)?.nome ?? modo
}

export function textoModoMudou(jogador: string, modo: ModoJogo): string {
  return `${jogador} agora está no modo ${nomeDoModo(modo)}.`
}
