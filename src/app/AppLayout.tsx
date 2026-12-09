import { useEffect } from 'react'
import { Outlet, useLocation } from 'react-router'

import { obterBackend } from '@/shared/api'
import { useTema } from '@/shared/tema'
import { Button } from '@/shared/ui'

import { rotaPorCaminho, tituloDaJanela } from './rotas'
import { Sidebar } from './Sidebar'

/**
 * Estrutura de todas as telas: Sidebar à esquerda, barra superior e a área de conteúdo.
 * A página nunca rola; só a área de conteúdo rola se a janela for menor que o previsto.
 * A barra superior definitiva (estado do servidor, Iniciar/Parar e tema) chega na issue #17.
 */
export function AppLayout() {
  const { pathname } = useLocation()
  const rota = rotaPorCaminho(pathname)
  const { tema, alternar } = useTema()

  useEffect(() => {
    const titulo = tituloDaJanela(rota)
    document.title = titulo
    obterBackend()
      .then((backend) => backend.definirTituloJanela(titulo))
      .catch(() => {
        // O título da aba já mudou; a janela nativa é só um extra.
      })
  }, [rota])

  return (
    <div className="app-layout">
      <Sidebar />
      <div className="app-area">
        <header className="app-topo">
          <Button tamanho="sm" variante="ghost" onClick={alternar}>
            {tema === 'dark' ? 'Tema claro' : 'Tema escuro'}
          </Button>
        </header>
        <main className="app-conteudo">
          {rota && (
            <header>
              <h1 className="title">{rota.titulo}</h1>
              <p className="muted">{rota.descricao}</p>
            </header>
          )}
          <Outlet />
        </main>
      </div>
    </div>
  )
}
