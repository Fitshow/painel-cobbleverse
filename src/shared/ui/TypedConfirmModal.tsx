import { useState, type ReactNode } from 'react'

import { textoConfere } from './confirmacao'
import { ConfirmModal, type ConfirmModalProps } from './ConfirmModal'
import { Field } from './Field'
import { Input } from './Input'

export interface TypedConfirmModalProps extends Omit<ConfirmModalProps, 'bloqueio'> {
  /** Texto que a pessoa precisa digitar exatamente (CONFIRMAR no Ban, RESTAURAR no backup ou o nome do mundo). */
  textoEsperado: string
  /** Campos antes da confirmação (ex.: o motivo do Ban). */
  children?: ReactNode
}

/** Confirmação para ações sem volta: o botão só libera com o texto exato. */
export function TypedConfirmModal({
  textoEsperado,
  aoFechar,
  children,
  ...resto
}: TypedConfirmModalProps) {
  const [digitado, setDigitado] = useState('')
  const confere = textoConfere(digitado, textoEsperado)

  function fechar() {
    setDigitado('')
    aoFechar()
  }

  return (
    <ConfirmModal
      {...resto}
      aoFechar={fechar}
      bloqueio={confere ? null : `Digite ${textoEsperado} para liberar.`}
    >
      {children}
      <Field
        rotulo={
          <>
            Digite <strong className="texto-esperado">{textoEsperado}</strong> para confirmar
          </>
        }
      >
        <Input
          mono
          value={digitado}
          autoComplete="off"
          spellCheck={false}
          onChange={(e) => setDigitado(e.target.value)}
          onKeyDown={(e) => {
            // Enter não confirma: a ação exige o clique (ou Tab até o botão).
            if (e.key === 'Enter') e.preventDefault()
          }}
        />
      </Field>
    </ConfirmModal>
  )
}
