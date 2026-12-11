import type { ReactNode } from 'react'

import { PlayerAvatar } from '@/shared/ui'

/** Título dos modais de ação: avatar do jogador (decorativo) e o texto. */
export function TituloModal({ jogador, children }: { jogador: string; children: ReactNode }) {
  return (
    <span className="jogadores-modal-titulo">
      <PlayerAvatar nome={jogador} tamanho={36} />
      <span>{children}</span>
    </span>
  )
}
