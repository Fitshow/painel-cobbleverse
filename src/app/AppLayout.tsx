import { useEffect } from 'react'
import { Outlet, useLocation } from 'react-router'

import { obterBackend } from '@/shared/api'
import { rotaPorCaminho, tituloDaJanela } from './rotas'
import { Sidebar } from './Sidebar'
import { Topbar } from './Topbar'

/**
 * Estrutura de todas as telas: Sidebar à esquerda, barra superior e a área de conteúdo.
 * A página nunca rola; só a área de conteúdo rola se a janela for menor que o previsto.
 */
export function AppLayout() {
  const { pathname } = useLocation()
  const rota = rotaPorCaminho(pathname)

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
        {/* Estado e ações do servidor chegam com o backend (Fase 1). */}
        <Topbar estado="desligado" />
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
