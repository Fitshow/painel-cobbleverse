import { useId, type ReactNode } from 'react'

import {
  formatarNumero,
  numeroOuNulo,
  SEM_VALOR,
  tomPorFaixa,
  type Faixas,
  type TomFaixa,
} from './numeros'

const ROTULO_TOM: Record<Exclude<TomFaixa, 'neutro'>, string> = {
  success: 'bom',
  warning: 'atenção',
  danger: 'crítico',
}

export interface KpiCardProps {
  rotulo: string
  /** Vem do backend: qualquer coisa que não seja número mostra "—". */
  valor: unknown
  /** Ex.: "ms", "GB", "%". */
  unidade?: string
  /** Formatação própria (padrão: número brasileiro com 1 casa). */
  formatar?: (valor: number) => string
  nota?: ReactNode
  /** Cor por faixa (ex.: `FAIXAS_TPS`) ou um tom fixo. Sem isso o valor fica na cor do texto. */
  faixas?: Faixas | TomFaixa
  className?: string
}

/** Número de destaque com rótulo e nota (TPS, memória, entidades…), colorido pela faixa. */
export function KpiCard({
  rotulo,
  valor,
  unidade,
  formatar = formatarNumero,
  nota,
  faixas,
  className,
}: KpiCardProps) {
  const id = useId()
  const numero = numeroOuNulo(valor)
  const tom: TomFaixa =
    typeof faixas === 'object'
      ? tomPorFaixa(numero, faixas)
      : numero === null
        ? 'neutro'
        : (faixas ?? 'neutro')
  const texto =
    numero === null ? SEM_VALOR : unidade ? `${formatar(numero)} ${unidade}` : formatar(numero)

  return (
    <div
      role="group"
      aria-labelledby={`${id}-rotulo`}
      className={['card', 'kpi', className].filter(Boolean).join(' ')}
    >
      <span id={`${id}-rotulo`} className="caption muted">
        {rotulo}
      </span>
      <span className={`metric kpi-valor kpi-${tom}`}>
        {texto}
        {numero === null && <span className="visually-hidden">sem dados</span>}
        {tom !== 'neutro' && <span className="visually-hidden"> ({ROTULO_TOM[tom]})</span>}
      </span>
      {nota && <span className="caption subtle">{nota}</span>}
    </div>
  )
}
