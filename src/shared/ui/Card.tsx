import { useId, type ReactNode } from 'react'

export interface CardProps {
  titulo?: ReactNode
  /** Uma linha abaixo do título explicando o que o cartão controla. */
  descricao?: ReactNode
  /** Badge ou botões à direita do título. */
  acoes?: ReactNode
  /** Botões do rodapé; ficam colados no fim do cartão, alinhados com os cartões vizinhos. */
  rodape?: ReactNode
  /** Nome acessível quando o cartão não tem título visível. */
  rotulo?: string
  className?: string
  children?: ReactNode
}

export function Card({ titulo, descricao, acoes, rodape, rotulo, className, children }: CardProps) {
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
            <div className="card-titulos">
              <h2 id={idTitulo} className="heading">
                {titulo}
              </h2>
              {descricao && <p className="card-descricao">{descricao}</p>}
            </div>
          )}
          {acoes && <div className="card-acoes">{acoes}</div>}
        </div>
      )}
      {children}
      {rodape && <div className="card-rodape">{rodape}</div>}
    </section>
  )
}
