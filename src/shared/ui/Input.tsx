import type { InputHTMLAttributes } from 'react'

import { useCampo } from './campo'

export interface InputProps extends InputHTMLAttributes<HTMLInputElement> {
  /** Fonte mono, para ids, caminhos e comandos. */
  mono?: boolean
}

export function Input({ mono = false, className, disabled, ...resto }: InputProps) {
  const campo = useCampo()
  return (
    <input
      id={campo?.id}
      aria-describedby={campo?.descricao}
      aria-invalid={campo?.invalido || undefined}
      {...resto}
      disabled={disabled || campo?.desabilitado}
      className={['input', mono && 'input-mono', className].filter(Boolean).join(' ')}
    />
  )
}
