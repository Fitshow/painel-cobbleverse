import { createContext, useContext } from 'react'

export type TomToast = 'sucesso' | 'erro' | 'aviso'

export interface Toast {
  id: number
  tom: TomToast
  mensagem: string
}

export interface ContextoToasts {
  mostrar: (tom: TomToast, mensagem: string) => number
  fechar: (id: number) => void
}

export const ToastsContexto = createContext<ContextoToasts | null>(null)

/** Tempo na tela por tom: erros ficam mais para dar tempo de ler. */
export const DURACAO_TOAST: Record<TomToast, number> = { sucesso: 4000, aviso: 6000, erro: 8000 }

/** Acima disso o mais antigo sai. */
export const MAXIMO_TOASTS = 4

export function useToasts(): ContextoToasts {
  const contexto = useContext(ToastsContexto)
  if (!contexto) throw new Error('useToasts precisa estar dentro de <ProvedorToasts>.')
  return contexto
}
