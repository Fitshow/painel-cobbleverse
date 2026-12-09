import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from 'react'

import { limitarMensagem } from '../api'

import { DURACAO_TOAST, MAXIMO_TOASTS, ToastsContexto, type Toast, type TomToast } from './toast'

const ROTULO_TOM: Record<TomToast, string> = { sucesso: 'Sucesso', erro: 'Erro', aviso: 'Aviso' }

function ItemToast({ toast, aoFechar }: { toast: Toast; aoFechar: (id: number) => void }) {
  const [pausado, setPausado] = useState(false)

  // Some sozinho no tempo do tom; parar o mouse em cima (ou focar o botão) pausa e recomeça a contagem.
  useEffect(() => {
    if (pausado) return
    const timer = setTimeout(() => aoFechar(toast.id), DURACAO_TOAST[toast.tom])
    return () => clearTimeout(timer)
  }, [pausado, toast, aoFechar])

  return (
    <li
      className={`toast toast-${toast.tom}`}
      role={toast.tom === 'erro' ? 'alert' : 'status'}
      onMouseEnter={() => setPausado(true)}
      onMouseLeave={() => setPausado(false)}
      onFocus={() => setPausado(true)}
      onBlur={() => setPausado(false)}
    >
      <span className="toast-ponto" aria-hidden="true" />
      <p className="toast-mensagem">
        <span className="visually-hidden">{ROTULO_TOM[toast.tom]}: </span>
        {toast.mensagem}
      </p>
      <button
        type="button"
        className="toast-fechar"
        aria-label="Fechar aviso"
        onClick={() => aoFechar(toast.id)}
      >
        <svg
          viewBox="0 0 24 24"
          fill="none"
          stroke="currentColor"
          strokeWidth="2"
          aria-hidden="true"
        >
          <path d="M18 6 6 18M6 6l12 12" />
        </svg>
      </button>
    </li>
  )
}

/** Fila de toasts no canto da tela, lida por leitores de tela (`aria-live`). */
export function ProvedorToasts({ children }: { children: ReactNode }) {
  const [toasts, setToasts] = useState<Toast[]>([])
  const proximoId = useRef(1)

  const fechar = useCallback(
    (id: number) => setToasts((lista) => lista.filter((t) => t.id !== id)),
    [],
  )

  const mostrar = useCallback((tom: TomToast, mensagem: string) => {
    const id = proximoId.current++
    const texto = limitarMensagem(mensagem) || 'Pronto.'
    setToasts((lista) => [...lista, { id, tom, mensagem: texto }].slice(-MAXIMO_TOASTS))
    return id
  }, [])

  const valor = useMemo(() => ({ mostrar, fechar }), [mostrar, fechar])

  return (
    <ToastsContexto.Provider value={valor}>
      {children}
      <ol className="toasts" aria-live="polite" aria-label="Avisos">
        {toasts.map((t) => (
          <ItemToast key={t.id} toast={t} aoFechar={fechar} />
        ))}
      </ol>
    </ToastsContexto.Provider>
  )
}
