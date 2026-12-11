import type { AcoesJogador } from './acoes'
import { ModalBan, ModalKick } from './ModaisKickBan'
import { ModalDarItem } from './ModalDarItem'
import { ModalTeleportar } from './ModalTeleportar'
import type { AcaoNaLinha } from './tipos'

export interface ModalAcaoJogadorProps {
  /** Ação aberta e jogador, ou `null` com o modal fechado. */
  aberto: { acao: AcaoNaLinha; jogador: string } | null
  /** Jogadores online (destinos do Teleportar). */
  online: readonly string[]
  acoes: AcoesJogador
  aoFechar: () => void
  /** Kick ou Ban deu certo (a página atualiza as listas). */
  aoConcluir?: (acao: 'kick' | 'ban', jogador: string, motivo: string | null) => void
}

/**
 * Abre o modal da ação escolhida na linha. Cada abertura monta o modal do zero, sem guardar o que
 * foi digitado da outra vez.
 */
export function ModalAcaoJogador({
  aberto,
  online,
  acoes,
  aoFechar,
  aoConcluir,
}: ModalAcaoJogadorProps) {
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
  const Componente = acao === 'kick' ? ModalKick : ModalBan
  return (
    <Componente
      jogador={jogador}
      acoes={acoes}
      aoFechar={aoFechar}
      aoConcluir={(motivo) => aoConcluir?.(acao, jogador, motivo)}
    />
  )
}
