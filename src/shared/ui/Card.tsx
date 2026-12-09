import { useId, type ReactNode } from 'react'

export interface CardProps {
  titulo?: ReactNode
  /** Badge ou botões à direita do título. */
  acoes?: ReactNode
  /** Botões do rodapé; ficam colados no fim do cartão, alinhados com os cartões vizinhos. */
  rodape?: ReactNode
  /** Nome acessível quando o cartão não tem título visível. */
  rotulo?: string
  className?: string
  children?: ReactNode
}

export function Card({ titulo, acoes, rodape, rotulo, className, children }: CardProps) {
  const idTitulo = useId()
  return (
    <section
      className={['card', className].filter(Boolean).join(' ')}
      aria-labelledby={titulo ? idTitulo : undefined}
      aria-label={titulo ? undefined : rotulo}
    >
      {(titulo || acoes) && (
        <div className="card-head">
          {titulo && (
            <h2 id={idTitulo} className="heading">
              {titulo}
            </h2>
          )}
          {acoes && <div className="card-acoes">{acoes}</div>}
        </div>
      )}
      {children}
      {rodape && <div className="card-rodape">{rodape}</div>}
    </section>
  )
}
