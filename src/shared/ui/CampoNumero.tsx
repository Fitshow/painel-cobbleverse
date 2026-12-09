import { useState, type ReactNode } from 'react'

import { validarNumero } from './campo'
import { Field } from './Field'
import { Input } from './Input'

export interface CampoNumeroProps {
  rotulo: ReactNode
  valor: number
  /** Só é chamado com números válidos, dentro dos limites. */
  aoMudar: (valor: number) => void
  min?: number
  max?: number
  passo?: number
  dica?: ReactNode
  motivoDesabilitado?: string | null
}

/** Campo numérico que mostra o erro e nunca repassa um valor fora dos limites (o backend valida de novo). */
export function CampoNumero({
  rotulo,
  valor,
  aoMudar,
  min,
  max,
  passo,
  dica,
  motivoDesabilitado,
}: CampoNumeroProps) {
  const [texto, setTexto] = useState(String(valor))
  const erro = validarNumero(texto, { min, max, passo })

  return (
    <Field rotulo={rotulo} dica={dica} erro={erro} motivoDesabilitado={motivoDesabilitado}>
      <Input
        inputMode="decimal"
        value={texto}
        onChange={(e) => {
          setTexto(e.target.value)
          if (!validarNumero(e.target.value, { min, max, passo }))
            aoMudar(Number(e.target.value.trim().replace(',', '.')))
        }}
      />
    </Field>
  )
}
