import { useEffect, useState } from 'react'

import { obterBackend, type LinhaLog } from '@/shared/api'

/** Quantas linhas a tela guarda (as mesmas 5 mil do backend). */
export const MAXIMO_LINHAS = 5000

/** Linhas do console: as recentes ao abrir e as novas pelo evento `log://linhas`. */
export function useLogAoVivo(): LinhaLog[] {
  const [linhas, setLinhas] = useState<LinhaLog[]>([])

  useEffect(() => {
    let ativo = true
    let cancelar: (() => void) | undefined
    void (async () => {
      try {
        const backend = await obterBackend()
        const parar = await backend.ouvir('log://linhas', (lote) => {
          setLinhas((atuais) => [...atuais, ...lote].slice(-MAXIMO_LINHAS))
        })
        if (!ativo) {
          parar()
          return
        }
        cancelar = parar
        const recentes = await backend.linhasRecentes(MAXIMO_LINHAS)
        if (ativo) setLinhas((novas) => [...recentes, ...novas].slice(-MAXIMO_LINHAS))
      } catch {
        // Sem backend, o console fica vazio.
      }
    })()
    return () => {
      ativo = false
      cancelar?.()
    }
  }, [])

  return linhas
}
