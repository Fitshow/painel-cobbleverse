import type { SelectHTMLAttributes } from 'react'

import { useCampo } from './campo'

export interface OpcaoSelect {
  valor: string
  rotulo: string
}

export interface SelectProps extends Omit<SelectHTMLAttributes<HTMLSelectElement>, 'children'> {
  opcoes: readonly OpcaoSelect[]
}

/** Lista suspensa nativa (teclado e leitores de tela já funcionam) com a seta do design system. */
export function Select({ opcoes, className, disabled, ...resto }: SelectProps) {
  const campo = useCampo()
  return (
    <div className="select-wrap">
      <select
        id={campo?.id}
        aria-describedby={campo?.descricao}
        aria-invalid={campo?.invalido || undefined}
        {...resto}
        disabled={disabled || campo?.desabilitado}
        className={['input', 'select', className].filter(Boolean).join(' ')}
      >
        {opcoes.map((o) => (
          <option key={o.valor} value={o.valor}>
            {o.rotulo}
          </option>
        ))}
      </select>
      <svg
        className="chev"
        viewBox="0 0 24 24"
        fill="none"
        stroke="currentColor"
        strokeWidth="2"
        aria-hidden="true"
      >
        <path d="m6 9 6 6 6-6" />
      </svg>
    </div>
  )
}
