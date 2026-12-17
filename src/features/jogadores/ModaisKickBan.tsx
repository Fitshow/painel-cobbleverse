import { useState } from 'react'

import { Badge, ConfirmModal, Field, Input, TypedConfirmModal, useToasts } from '@/shared/ui'

import type { AcoesJogador } from './acoes'
import { TituloModal } from './TituloModal'
import { tituloDaAcao } from './titulos'

/** Mesmo limite do Rust (`TAMANHO_MAXIMO_TEXTO`). */
export const TAMANHO_MAXIMO_MOTIVO = 200

export interface ModalKickBanProps {
  jogador: string
  acoes: Pick<AcoesJogador, 'acaoJogador'>
  aoFechar: () => void
  /** Avisa a página para atualizar as listas depois que deu certo. */
  aoConcluir?: (motivo: string | null) => void
}

function motivoLimpo(texto: string): string | null {
  const limpo = texto.trim()
  return limpo ? limpo : null
}

function CampoMotivo({
  rotulo,
  placeholder,
  valor,
  aoMudar,
}: {
  rotulo: string
  placeholder: string
  valor: string
  aoMudar: (v: string) => void
}) {
  return (
    <Field rotulo={rotulo}>
      <Input
        value={valor}
        maxLength={TAMANHO_MAXIMO_MOTIVO}
        autoComplete="off"
        placeholder={placeholder}
        onChange={(e) => aoMudar(e.target.value)}
      />
    </Field>
  )
}

/** Kick: desconecta agora; o jogador pode voltar logo em seguida. Motivo opcional. */
export function ModalKick({ jogador, acoes, aoFechar, aoConcluir }: ModalKickBanProps) {
  const [motivo, setMotivo] = useState('')
  const { mostrar } = useToasts()

  async function expulsar() {
    const limpo = motivoLimpo(motivo)
    await acoes.acaoJogador('kick', jogador, limpo ?? undefined)
    mostrar('sucesso', `${jogador} foi expulso.`)
    aoConcluir?.(limpo)
  }

  return (
    <ConfirmModal
      aberto
      titulo={<TituloModal jogador={jogador}>{tituloDaAcao('kick', jogador)}</TituloModal>}
      descricao={
        <p className="muted">
          {jogador} será desconectado do servidor agora. Ele pode entrar de novo logo em seguida.
        </p>
      }
      rotuloConfirmar={`Expulsar ${jogador}`}
      tom="aviso"
      aoConfirmar={expulsar}
      aoFechar={aoFechar}
    >
      <CampoMotivo
        rotulo="Motivo (opcional, aparece para o jogador)"
        placeholder="Ex.: reinício em 1 minuto"
        valor={motivo}
        aoMudar={setMotivo}
      />
    </ConfirmModal>
  )
}

/** Ban: desconecta e só volta se for desbanido. Pede CONFIRMAR digitado exatamente. */
export function ModalBan({ jogador, acoes, aoFechar, aoConcluir }: ModalKickBanProps) {
  const [motivo, setMotivo] = useState('')
  const { mostrar } = useToasts()

  async function banir() {
    const limpo = motivoLimpo(motivo)
    await acoes.acaoJogador('ban', jogador, limpo ?? undefined)
    mostrar('sucesso', `${jogador} foi banido.`)
    aoConcluir?.(limpo)
  }

  return (
    <TypedConfirmModal
      aberto
      titulo={<TituloModal jogador={jogador}>{tituloDaAcao('ban', jogador)}</TituloModal>}
      descricao={
        <Badge tom="danger" semPonto className="jogadores-aviso">
          {jogador} será desconectado, perde o operador, sai da whitelist e não poderá mais entrar
          até receber Unban na Blacklist.
        </Badge>
      }
      rotuloConfirmar={`Banir ${jogador}`}
      textoEsperado="CONFIRMAR"
      aoConfirmar={banir}
      aoFechar={aoFechar}
    >
      <CampoMotivo
        rotulo="Motivo"
        placeholder="Ex.: destruiu a base de outro jogador"
        valor={motivo}
        aoMudar={setMotivo}
      />
    </TypedConfirmModal>
  )
}
