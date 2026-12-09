import { useId, useRef, type KeyboardEvent, type ReactNode } from 'react'

export interface Aba {
  id: string
  rotulo: ReactNode
}

export interface TabsProps {
  abas: readonly Aba[]
  ativa: string
  aoMudar: (id: string) => void
  /** Nome acessível da lista de abas. */
  rotulo: string
  /** Conteúdo da aba ativa. */
  children?: ReactNode
  className?: string
}

/** Abas com `role="tablist"`: clique, setas, Home e End trocam e focam a aba. */
export function Tabs({ abas, ativa, aoMudar, rotulo, children, className }: TabsProps) {
  const base = useId()
  const refs = useRef<(HTMLButtonElement | null)[]>([])
  const indiceAtivo = Math.max(
    0,
    abas.findIndex((a) => a.id === ativa),
  )

  function ir(indice: number) {
    const total = abas.length
    const destino = (indice + total) % total
    aoMudar(abas[destino].id)
    refs.current[destino]?.focus()
  }

  function aoTeclar(e: KeyboardEvent) {
    const acoes: Record<string, () => void> = {
      ArrowRight: () => ir(indiceAtivo + 1),
      ArrowLeft: () => ir(indiceAtivo - 1),
      Home: () => ir(0),
      End: () => ir(abas.length - 1),
    }
    const acao = acoes[e.key]
    if (acao) {
      e.preventDefault()
      acao()
    }
  }

  return (
    <div className={['abas', className].filter(Boolean).join(' ')}>
      <div role="tablist" aria-label={rotulo} className="tabs" onKeyDown={aoTeclar}>
        {abas.map((aba, i) => {
          const selecionada = i === indiceAtivo
          return (
            <button
              key={aba.id}
              ref={(el) => {
                refs.current[i] = el
              }}
              type="button"
              role="tab"
              id={`${base}-aba-${aba.id}`}
              aria-selected={selecionada}
              aria-controls={`${base}-painel`}
              tabIndex={selecionada ? 0 : -1}
              className={['tab', selecionada && 'on'].filter(Boolean).join(' ')}
              onClick={() => aoMudar(aba.id)}
            >
              {aba.rotulo}
            </button>
          )
        })}
      </div>
      <div
        role="tabpanel"
        id={`${base}-painel`}
        aria-labelledby={`${base}-aba-${abas[indiceAtivo]?.id}`}
        className="abas-painel"
      >
        {children}
      </div>
    </div>
  )
}
