import { useOutletContext } from 'react-router'

/** O que o layout passa às telas pelo `Outlet`: reiniciar pelo mesmo caminho da Topbar. */
export interface ContextoServidor {
  reiniciar: () => Promise<void>
  /** Avisa a Topbar e o menu lateral que o `server.properties` mudou. */
  propriedadesMudaram: () => void
}

/** Contexto do servidor dado pelo layout, ou `undefined` fora dele (testes de uma tela só). */
export function useContextoServidor(): ContextoServidor | undefined {
  return useOutletContext<ContextoServidor | undefined>() ?? undefined
}
