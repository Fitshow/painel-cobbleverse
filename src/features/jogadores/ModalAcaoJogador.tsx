import { Modal } from '@/shared/ui'

import type { AcoesJogador } from './acoes'
import { ModalDarItem } from './ModalDarItem'
import { ModalTeleportar } from './ModalTeleportar'
import { tituloDaAcao } from './titulos'
import type { AcaoNaLinha } from './tipos'

export interface ModalAcaoJogadorProps {
  /** Ação aberta e jogador, ou `null` com o modal fechado. */
  aberto: { acao: AcaoNaLinha; jogador: string } | null
  /** Jogadores online (destinos do Teleportar). */
  online: readonly string[]
  acoes: AcoesJogador
  aoFechar: () => void
}

/**
 * Abre o modal da ação escolhida na linha. Cada abertura monta o modal do zero, sem guardar o que
 * foi digitado da outra vez. Kick e Ban chegam na #45; até lá o modal diz que a ação não está pronta.
 */
export function ModalAcaoJogador({ aberto, online, acoes, aoFechar }: ModalAcaoJogadorProps) {
  if (!aberto) return null
  const { acao, jogador } = aberto
  if (acao === 'teleportar') {
    return (
      <ModalTeleportar
        jogador={jogador}
        outros={online.filter((nome) => nome !== jogador)}
        acoes={acoes}
        aoFechar={aoFechar}
      />
    )
  }
  if (acao === 'dar_item')
    return <ModalDarItem jogador={jogador} acoes={acoes} aoFechar={aoFechar} />
  return (
    <Modal aberto titulo={tituloDaAcao(acao, jogador)} aoFechar={aoFechar}>
      <p className="muted" data-acao={acao}>
        Esta ação ainda está em construção.
      </p>
    </Modal>
  )
}
