import { useEffect } from 'react'
import { NavLink, Outlet, useLocation } from 'react-router'

import { obterBackend } from '@/shared/api'
import { useTema } from '@/shared/tema'
import { Button } from '@/shared/ui'

import { NOMES_GRUPOS, ROTAS, rotaPorCaminho, tituloDaJanela, type GrupoRota } from './rotas'

const GRUPOS: GrupoRota[] = ['servidor', 'manutencao']

/** Estrutura provisória: menu lateral e cabeçalho da tela atual. A Sidebar e a Topbar definitivas vêm depois. */
export function Layout() {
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
    <div className="layout">
      <nav className="sidebar" aria-label="Navegação principal">
        <p className="marca">Painel COBBLEVERSE</p>
        {GRUPOS.map((grupo) => (
          <div key={grupo} className="menu-grupo">
            <p className="overline muted">{NOMES_GRUPOS[grupo]}</p>
            <ul className="menu">
              {ROTAS.filter((r) => r.grupo === grupo).map((r) => (
                <li key={r.chave}>
                  <NavLink to={r.caminho} end className="menu-item">
                    {r.titulo}
                  </NavLink>
                </li>
              ))}
            </ul>
          </div>
        ))}
        <div className="sidebar-rodape">
          <Button tamanho="sm" onClick={alternar}>
            {tema === 'dark' ? 'Tema claro' : 'Tema escuro'}
          </Button>
        </div>
      </nav>
      <main className="conteudo">
        {rota && (
          <header>
            <h1 className="title">{rota.titulo}</h1>
            <p className="muted">{rota.descricao}</p>
          </header>
        )}
        <Outlet />
      </main>
    </div>
  )
}
