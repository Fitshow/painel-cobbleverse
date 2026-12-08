import { ConfiguracaoServidor } from '@/features/servidor'

export function App() {
  return (
    <div className="layout">
      <nav className="sidebar" aria-label="Navegação principal">
        <p className="marca">Painel COBBLEVERSE</p>
        <p className="muted">Início</p>
      </nav>
      <main className="conteudo">
        <h1>Início</h1>
        <ConfiguracaoServidor />
      </main>
    </div>
  )
}
