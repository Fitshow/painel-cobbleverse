import { Fragment, useEffect, useRef, useState } from 'react'

import { Badge, Button, Card } from '@/shared/ui'

import { CATEGORIAS, filtrarComandos, type FiltroCategoria } from './listaComandos'
import './comandos-uteis.css'

/** Quanto tempo o selo Copiado fica na linha. */
export const TEMPO_COPIADO = 2000

export interface ComandosUteisProps {
  /** Copia um texto para a área de transferência (trocável nos testes). */
  copiar?: (texto: string) => Promise<void>
}

async function copiarPadrao(texto: string) {
  if (!navigator.clipboard) throw new Error('sem área de transferência')
  await navigator.clipboard.writeText(texto)
}

/** Deixa o JSON longo (tellraw, title) quebrar linha depois das vírgulas, não no meio de uma palavra. */
function comQuebras(comando: string) {
  return comando.split(',').map((parte, i) => (
    <Fragment key={i}>
      {i > 0 && (
        <>
          ,<wbr />
        </>
      )}
      {parte}
    </Fragment>
  ))
}

/** Tabela de comandos úteis: filtro por categoria e clique que copia (não executa nada). */
export function ComandosUteis({ copiar = copiarPadrao }: ComandosUteisProps) {
  const [categoria, setCategoria] = useState<FiltroCategoria>('Todos')
  const [copiado, setCopiado] = useState<string | null>(null)
  const [falhou, setFalhou] = useState(false)
  const timer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined)

  useEffect(() => () => clearTimeout(timer.current), [])

  async function aoCopiar(comando: string) {
    clearTimeout(timer.current)
    try {
      await copiar(comando)
      setFalhou(false)
      setCopiado(comando)
    } catch {
      setFalhou(true)
      setCopiado(null)
    }
    timer.current = setTimeout(() => {
      setCopiado(null)
      setFalhou(false)
    }, TEMPO_COPIADO)
  }

  return (
    <Card
      className="comandos-uteis"
      titulo="Comandos úteis"
      acoes={
        <div className="comandos-categorias" role="group" aria-label="Categoria">
          {(['Todos', ...CATEGORIAS] as const).map((c) => (
            <Button
              key={c}
              tamanho="sm"
              variante={categoria === c ? 'primary' : 'secondary'}
              aria-pressed={categoria === c}
              onClick={() => setCategoria(c)}
            >
              {c}
            </Button>
          ))}
        </div>
      }
    >
      <p className="caption muted">
        Clique no comando para copiar. <span className="code">&lt;obrigatório&gt;</span> ·{' '}
        <span className="code">[opcional]</span> · <span className="code">a|b</span> = escolha um
      </p>
      <span className="visually-hidden" aria-live="polite">
        {copiado ? `Copiado: ${copiado}` : falhou ? 'Não foi possível copiar' : ''}
      </span>
      <div className="tbl-wrap comandos-rolagem">
        <table className="tbl">
          <thead>
            <tr>
              <th>Comando</th>
              <th>O que faz</th>
              <th>Categoria</th>
            </tr>
          </thead>
          <tbody>
            {filtrarComandos(categoria).map((c) => (
              <tr key={c.comando}>
                <td className="comandos-comando">
                  <Button
                    variante="ghost"
                    tamanho="sm"
                    className="comandos-copiar"
                    title="Copiar comando"
                    onClick={() => void aoCopiar(c.comando)}
                  >
                    {comQuebras(c.comando)}
                  </Button>
                  {copiado === c.comando && <Badge tom="success">Copiado</Badge>}
                </td>
                <td className="muted comandos-descricao">{c.descricao}</td>
                <td>
                  <Badge tom="neutral" semPonto>
                    {c.categoria}
                  </Badge>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </Card>
  )
}
