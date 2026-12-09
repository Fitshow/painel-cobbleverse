import { formatarNumero, limitar, numeroOuNulo, type TomFaixa } from './numeros'

export interface ProgressBarProps {
  /** Valor atual; qualquer coisa que não seja número deixa a barra vazia e anuncia "sem dados". */
  valor: unknown
  /** Valor que equivale a 100% (padrão 100). */
  max?: number
  /** Nome acessível (ex.: "Memória em uso"). */
  rotulo: string
  /** Texto anunciado no lugar da porcentagem (ex.: "7,2 GB de 12 GB"). */
  textoValor?: string
  tom?: TomFaixa | 'brand'
  className?: string
}

/** Barra de progresso com `role="progressbar"`, sempre entre 0 e 100%. */
export function ProgressBar({
  valor,
  max = 100,
  rotulo,
  textoValor,
  tom = 'brand',
  className,
}: ProgressBarProps) {
  const numero = numeroOuNulo(valor)
  const total = Number.isFinite(max) && max > 0 ? max : 100
  const pct = numero === null ? null : limitar((numero / total) * 100, 0, 100)
  const anunciado =
    pct === null
      ? 'sem dados'
      : `${textoValor ? `${textoValor} (` : ''}${formatarNumero(pct, 0)}%${textoValor ? ')' : ''}`

  return (
    <div
      role="progressbar"
      aria-label={rotulo}
      aria-valuemin={0}
      aria-valuemax={100}
      aria-valuenow={pct === null ? undefined : Math.round(pct)}
      aria-valuetext={anunciado}
      className={['bar', `bar-${tom}`, className].filter(Boolean).join(' ')}
    >
      <span style={{ width: `${pct ?? 0}%` }} />
    </div>
  )
}
