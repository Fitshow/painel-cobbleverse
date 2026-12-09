import { createHashRouter, createMemoryRouter, Navigate, type RouteObject } from 'react-router'

import { Carregando } from './Carregando'
import { AppLayout } from './AppLayout'
import { ROTAS } from './rotas'

/** Rotas do app: uma por tela, carregada sob demanda; qualquer outro caminho volta para o Início. */
export const objetosDeRota: RouteObject[] = [
  {
    path: '/',
    element: <AppLayout />,
    HydrateFallback: Carregando,
    children: [
      ...ROTAS.map((rota): RouteObject => ({
        ...(rota.caminho === '/' ? { index: true } : { path: rota.caminho.slice(1) }),
        caseSensitive: true,
        lazy: async () => ({ Component: (await rota.carregar()).Pagina }),
      })),
      { path: '*', element: <Navigate to="/" replace /> },
    ],
  },
]

/** Roteamento por hash (`#/console`), que funciona dentro do Tauri sem servidor de arquivos. */
export function criarRoteador() {
  return createHashRouter(objetosDeRota)
}

/** Para testes: roteador em memória começando no caminho dado. */
export function criarRoteadorDeTeste(caminho: string) {
  return createMemoryRouter(objetosDeRota, { initialEntries: [caminho] })
}
