import { useId, type ReactNode } from 'react'

import { CampoContexto } from './campo'

export interface FieldProps {
  rotulo: ReactNode
  dica?: ReactNode
  erro?: string | null
  /** Desabilita o controle e explica o motivo abaixo dele. */
  motivoDesabilitado?: string | null
  className?: string
  /** O controle: Input, Select, Switch ou Slider. */
  children: ReactNode
}

/** Rótulo ligado ao controle, dica, motivo de estar desabilitado e erro anunciado. */
export function Field({ rotulo, dica, erro, motivoDesabilitado, className, children }: FieldProps) {
  const id = useId()
  const ids = [
    dica && `${id}-dica`,
    motivoDesabilitado && `${id}-motivo`,
    erro && `${id}-erro`,
  ].filter(Boolean)
  return (
    <div className={['field', className].filter(Boolean).join(' ')}>
      <label htmlFor={id}>{rotulo}</label>
      <CampoContexto.Provider
        value={{
          id,
          descricao: ids.length ? ids.join(' ') : undefined,
          invalido: Boolean(erro),
          desabilitado: Boolean(motivoDesabilitado),
        }}
      >
        {children}
      </CampoContexto.Provider>
      {dica && (
        <p id={`${id}-dica`} className="field-dica">
          {dica}
        </p>
      )}
      {motivoDesabilitado && (
        <p id={`${id}-motivo`} className="field-dica">
          {motivoDesabilitado}
        </p>
      )}
      {erro && (
        <p id={`${id}-erro`} className="field-erro" role="alert">
          {erro}
        </p>
      )}
    </div>
  )
}
