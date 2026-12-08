import { useState } from 'react'

import { obterBackend, PASTA_PADRAO, type Propriedades } from '@/shared/api'

const CHAVES_EXIBIDAS = ['motd', 'difficulty', 'max-players', 'view-distance', 'server-port']

export function ConfiguracaoServidor() {
  const [pasta, setPasta] = useState(PASTA_PADRAO)
  const [propriedades, setPropriedades] = useState<Propriedades | null>(null)
  const [erro, setErro] = useState<string | null>(null)

  async function carregar() {
    setErro(null)
    try {
      const backend = await obterBackend()
      setPropriedades(await backend.lerPropriedades(pasta))
    } catch (e) {
      setPropriedades(null)
      setErro(e instanceof Error ? e.message : String(e))
    }
  }

  return (
    <section className="card" aria-labelledby="titulo-config">
      <h2 id="titulo-config">Configuração do servidor</h2>
      <div className="campo">
        <label htmlFor="pasta">Pasta do servidor</label>
        <input id="pasta" value={pasta} onChange={(e) => setPasta(e.target.value)} />
      </div>
      <button type="button" className="btn" onClick={carregar}>
        Ler server.properties
      </button>
      {erro && (
        <p role="alert" className="erro">
          {erro}
        </p>
      )}
      {propriedades &&
        CHAVES_EXIBIDAS.map((chave) => (
          <div className="kv" key={chave}>
            <span className="muted">{chave}</span>
            <span>{propriedades[chave] ?? '—'}</span>
          </div>
        ))}
    </section>
  )
}
