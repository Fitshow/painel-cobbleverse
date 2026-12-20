import { useCallback, useEffect, useState } from 'react'
import { Outlet, useLocation } from 'react-router'

import { obterBackend } from '@/shared/api'
import type { ContextoServidor } from '@/shared/servidor'
import { EncaixeAcoesDaTela } from '@/shared/ui'
import { PerguntasDaBandeja } from './PerguntasDaBandeja'
import { rotaPorCaminho, tituloDaJanela } from './rotas'
import { Sidebar } from './Sidebar'
import { Topbar } from './Topbar'
import { useServidor } from './useServidor'
import { useTelaCheia } from './useTelaCheia'

/**
 * Estrutura de todas as telas: Sidebar à esquerda, barra superior e a área de conteúdo.
 * A página nunca rola; só a área de conteúdo rola se a janela for menor que o previsto.
 */
export function AppLayout() {
  const { pathname } = useLocation()
  const rota = rotaPorCaminho(pathname)
  const servidor = useServidor()
  useTelaCheia()
  const [pedidoParar, setPedidoParar] = useState(0)
  const pedirParar = useCallback(() => setPedidoParar((n) => n + 1), [])
  // Onde cada tela põe as próprias ações, à direita do título.
  const [encaixe, setEncaixe] = useState<HTMLDivElement | null>(null)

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
      <Sidebar enderecoRadmin={servidor.enderecoRadmin} />
      <div className="app-area">
        <Topbar
          estado={servidor.estado}
          tempoLigado={servidor.tempoLigado}
          jogadores={servidor.jogadores}
          tps={servidor.tps}
          aoIniciar={servidor.iniciar}
          aoReiniciar={servidor.reiniciar}
          aoParar={servidor.parar}
          pedidoParar={pedidoParar}
        />
        <main className="app-conteudo">
          {rota && (
            <header className="app-cabecalho">
              <h1 className="title">{rota.titulo}</h1>
              <div ref={setEncaixe} className="app-cabecalho-acoes" />
            </header>
          )}
          <EncaixeAcoesDaTela.Provider value={encaixe}>
            <Outlet
              context={
                {
                  reiniciar: servidor.reiniciar,
                  propriedadesMudaram: servidor.recarregarPropriedades,
                } satisfies ContextoServidor
              }
            />
          </EncaixeAcoesDaTela.Provider>
        </main>
        <PerguntasDaBandeja aoPedirParar={pedirParar} />
      </div>
    </div>
  )
}
