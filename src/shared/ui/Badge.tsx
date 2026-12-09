import type { ReactNode } from 'react'

import { ROTULO_RARIDADE, type Raridade } from './raridades'

export type TomBadge = 'success' | 'warning' | 'danger' | 'info' | 'brand' | 'neutral'
type BadgeProps = {
  /** Esconde o ponto colorido. */
  semPonto?: boolean
  className?: string
} & (
  | { tom?: TomBadge; raridade?: never; children: ReactNode }
  | { raridade: Raridade; tom?: never; children?: ReactNode }
)

export function Badge({ tom, raridade, semPonto = false, className, children }: BadgeProps) {
  const variante = raridade ? `b-${raridade}` : `b-${tom ?? 'neutral'}`
  const classes = ['badge', variante, semPonto && 'plain', className].filter(Boolean).join(' ')
  const conteudo = children ?? (raridade && ROTULO_RARIDADE[raridade])
  return (
    <span className={classes}>
      {raridade === 'shiny' ? <span className="arco-iris">{conteudo}</span> : conteudo}
    </span>
  )
}
