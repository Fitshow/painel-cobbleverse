import { useState } from 'react'

import { obterBackend, PASTA_PADRAO, type Propriedades } from '@/shared/api'
import { Button, Card } from '@/shared/ui'

const CHAVES_EXIBIDAS = ['motd', 'difficulty', 'max-players', 'view-distance', 'server-port']

export function ConfiguracaoServidor() {
  const [pasta, setPasta] = useState(PASTA_PADRAO)
  const [propriedades, setPropriedades] = useState<Propriedades | null>(null)
  const [erro, setErro] = useState<string | null>(null)
  const [carregando, setCarregando] = useState(false)

  async function carregar() {
    setErro(null)
    setCarregando(true)
    try {
      const backend = await obterBackend()
      setPropriedades(await backend.lerPropriedades(pasta))
    } catch (e) {
      setPropriedades(null)
      setErro(e instanceof Error ? e.message : String(e))
    } finally {
      setCarregando(false)
    }
  }

  return (
    <Card
      titulo="Configuração do servidor"
      rodape={
        <Button
          variante="primary"
          carregando={carregando}
          motivoDesabilitado={pasta.trim() ? null : 'Informe a pasta do servidor.'}
          onClick={carregar}
        >
          Ler server.properties
        </Button>
      }
    >
      <div className="campo">
        <label htmlFor="pasta">Pasta do servidor</label>
        <input id="pasta" value={pasta} onChange={(e) => setPasta(e.target.value)} />
      </div>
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
    </Card>
  )
}
