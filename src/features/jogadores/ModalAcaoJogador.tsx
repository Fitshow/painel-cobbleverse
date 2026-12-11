import { Modal } from '@/shared/ui'

import { tituloDaAcao } from './titulos'
import type { AcaoNaLinha } from './tipos'

export interface ModalAcaoJogadorProps {
  /** Ação aberta e jogador, ou `null` com o modal fechado. */
  aberto: { acao: AcaoNaLinha; jogador: string } | null
  aoFechar: () => void
}

/**
 * Abre o modal da ação escolhida na linha. O conteúdo de cada modal chega na #44 (Teleportar e
 * Dar item) e na #45 (Kick e Ban); até lá o modal só diz que a ação ainda não está pronta.
 */
export function ModalAcaoJogador({ aberto, aoFechar }: ModalAcaoJogadorProps) {
  return (
    <Modal
      aberto={aberto !== null}
      titulo={aberto ? tituloDaAcao(aberto.acao, aberto.jogador) : ''}
      aoFechar={aoFechar}
    >
      <p className="muted" data-acao={aberto?.acao}>
        Esta ação ainda está em construção.
      </p>
    </Modal>
  )
}
