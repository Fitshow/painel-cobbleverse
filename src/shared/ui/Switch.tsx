import { useCampo } from './campo'

export interface SwitchProps {
  ligado: boolean
  aoMudar: (ligado: boolean) => void
  /** Nome acessível quando não há `Field` em volta. */
  rotulo?: string
  desabilitado?: boolean
}

/** Interruptor liga/desliga (`role="switch"`); alterna com clique, Espaço ou Enter. */
export function Switch({ ligado, aoMudar, rotulo, desabilitado = false }: SwitchProps) {
  const campo = useCampo()
  const bloqueado = desabilitado || Boolean(campo?.desabilitado)
  return (
    <button
      type="button"
      role="switch"
      id={campo?.id}
      aria-checked={ligado}
      aria-label={rotulo}
      aria-describedby={campo?.descricao}
      disabled={bloqueado}
      className={['switch', ligado && 'on'].filter(Boolean).join(' ')}
      onClick={bloqueado ? undefined : () => aoMudar(!ligado)}
    />
  )
}
