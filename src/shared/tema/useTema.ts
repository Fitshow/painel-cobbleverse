import { useCallback, useSyncExternalStore } from 'react'

import { assinarTema, definirTema, obterTema, type Tema } from './tema'

export function useTema() {
  const tema = useSyncExternalStore(assinarTema, obterTema, obterTema)
  const alternar = useCallback(() => definirTema(obterTema() === 'dark' ? 'light' : 'dark'), [])
  const definir = useCallback((novo: Tema) => definirTema(novo), [])
  return { tema, alternar, definir }
}
