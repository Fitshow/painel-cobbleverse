import { useId, type ButtonHTMLAttributes, type ReactNode, type Ref } from 'react'

export type VarianteBotao = 'primary' | 'secondary' | 'ghost' | 'danger' | 'warning' | 'success'

export interface ButtonProps extends Omit<ButtonHTMLAttributes<HTMLButtonElement>, 'disabled'> {
  variante?: VarianteBotao
  tamanho?: 'md' | 'sm'
  /** Mostra o indicador de carregamento e bloqueia novos cliques. */
  carregando?: boolean
  /** Desabilita o botão e explica o motivo (dica ao passar o mouse e descrição para leitores de tela). */
  motivoDesabilitado?: string | null
  /** Desabilita sem motivo (prefira `motivoDesabilitado`). */
  desabilitado?: boolean
  icone?: ReactNode
  /** Ocupa toda a largura disponível (ex.: Cancelar e Confirmar lado a lado num modal). */
  larguraTotal?: boolean
  ref?: Ref<HTMLButtonElement>
}

export function Button({
  variante = 'secondary',
  tamanho = 'md',
  carregando = false,
  motivoDesabilitado,
  desabilitado = false,
  icone,
  larguraTotal = false,
  type = 'button',
  className,
  children,
  onClick,
  ...resto
}: ButtonProps) {
  const idMotivo = useId()
  const bloqueado = desabilitado || carregando || Boolean(motivoDesabilitado)
  const classes = [
    'btn',
    `btn-${variante}`,
    tamanho === 'sm' && 'btn-sm',
    larguraTotal && 'btn-total',
    className,
  ]
    .filter(Boolean)
    .join(' ')

  return (
    <>
      <button
        {...resto}
        type={type}
        className={classes}
        disabled={bloqueado}
        aria-busy={carregando || undefined}
        aria-describedby={motivoDesabilitado ? idMotivo : resto['aria-describedby']}
        title={motivoDesabilitado ?? resto.title}
        onClick={bloqueado ? undefined : onClick}
      >
        {carregando ? <span className="btn-spinner" aria-hidden="true" /> : icone}
        {children}
      </button>
      {motivoDesabilitado && (
        <span id={idMotivo} className="visually-hidden">
          {motivoDesabilitado}
        </span>
      )}
    </>
  )
}
