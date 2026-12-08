import { ConfiguracaoServidor } from '@/features/servidor'
import { useTema } from '@/shared/tema'

export function App() {
  const { tema, alternar } = useTema()
  return (
    <div className="layout">
      <nav className="sidebar" aria-label="Navegação principal">
        <p className="marca">Painel COBBLEVERSE</p>
        <p className="muted">Início</p>
        <div className="sidebar-rodape">
          <button type="button" className="btn btn-secundario" onClick={alternar}>
            {tema === 'dark' ? 'Tema claro' : 'Tema escuro'}
          </button>
        </div>
      </nav>
      <main className="conteudo">
        <h1 className="display">Início</h1>
        <ConfiguracaoServidor />
      </main>
    </div>
  )
}
