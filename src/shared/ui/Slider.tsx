import { useCampo } from './campo'

export interface SliderProps {
  valor: number
  aoMudar: (valor: number) => void
  min: number
  max: number
  passo?: number
  /** Valores marcados abaixo da trilha (ex.: 4, 8, 12, 16). */
  marcas?: readonly number[]
  /** Unidade mostrada e anunciada (ex.: "GB"). */
  unidade?: string
  rotulo?: string
  desabilitado?: boolean
}

function limitar(valor: number, min: number, max: number) {
  return Math.min(max, Math.max(min, valor))
}

export function Slider({
  valor,
  aoMudar,
  min,
  max,
  passo = 1,
  marcas = [],
  unidade,
  rotulo,
  desabilitado = false,
}: SliderProps) {
  const campo = useCampo()
  const texto = (n: number) => (unidade ? `${n} ${unidade}` : String(n))
  const atual = limitar(valor, min, max)
  return (
    <div className="slider">
      <input
        type="range"
        id={campo?.id}
        aria-label={rotulo}
        aria-describedby={campo?.descricao}
        aria-valuetext={texto(atual)}
        min={min}
        max={max}
        step={passo}
        value={atual}
        disabled={desabilitado || campo?.desabilitado}
        onChange={(e) => aoMudar(limitar(Number(e.target.value), min, max))}
      />
      <div className="slider-escala" aria-hidden="true">
        <span>{texto(min)}</span>
        <span className="slider-atual">{texto(atual)}</span>
        <span>{texto(max)}</span>
      </div>
      {marcas.length > 0 && (
        <div className="slider-marcas" aria-hidden="true">
          {marcas.map((m) => (
            <span key={m} style={{ left: `${((m - min) / (max - min)) * 100}%` }} />
          ))}
        </div>
      )}
    </div>
  )
}
