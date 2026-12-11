import type { AcaoNaLinha } from './tipos'

/** Título do modal de cada ação, como no artboard. */
export function tituloDaAcao(acao: AcaoNaLinha, jogador: string): string {
  switch (acao) {
    case 'teleportar':
      return `Teleportar ${jogador}`
    case 'dar_item':
      return `Dar item a ${jogador}`
    case 'kick':
      return `Expulsar ${jogador}?`
    case 'ban':
      return `Banir ${jogador}?`
  }
}
