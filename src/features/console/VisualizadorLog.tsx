import { useId, useLayoutEffect, useMemo, useRef, useState, type UIEvent } from 'react'

import type { LinhaLog } from '@/shared/api'
import { Button, CopyButton, Input } from '@/shared/ui'
import { faixaVisivel } from '@/shared/ui/tabela'

import {
  estaNoFim,
  FILTROS,
  filtrarLinhas,
  partesDestaque,
  ROTULO_TIPO,
  trechoDoErro,
  type FiltroLog,
} from './logVisao'
import './console.css'

/** Altura fixa de cada linha, para a lista virtualizada. */
export const ALTURA_LINHA = 22
/** Altura usada antes de medir a caixa (e em ambiente sem layout, como os testes). */
const ALTURA_PADRAO = 300

export interface VisualizadorLogProps {
  linhas: readonly LinhaLog[]
  /** Copia um texto para a área de transferência (trocável nos testes). */
  copiar?: (texto: string) => Promise<void>
}

async function copiarPadrao(texto: string) {
  if (!navigator.clipboard) throw new Error('sem área de transferência')
  await navigator.clipboard.writeText(texto)
}

/** Log ao vivo: filtros, busca com destaque, rolagem que segue o fim e pausa ao subir. */
export function VisualizadorLog({ linhas, copiar = copiarPadrao }: VisualizadorLogProps) {
  const [filtro, setFiltro] = useState<FiltroLog>('tudo')
  const [busca, setBusca] = useState('')
  const [limpoAte, setLimpoAte] = useState<LinhaLog | null>(null)
  const [rolagem, setRolagem] = useState(0)
  const [alturaVisivel, setAlturaVisivel] = useState(ALTURA_PADRAO)
  const [seguindo, setSeguindo] = useState(true)
  const [aviso, setAviso] = useState('')
  const caixa = useRef<HTMLDivElement>(null)
  const idBusca = useId()

  const desdeLimpar = useMemo(() => {
    if (!limpoAte) return linhas
    const corte = linhas.lastIndexOf(limpoAte)
    return corte === -1 ? linhas : linhas.slice(corte + 1)
  }, [linhas, limpoAte])
  const visiveis = useMemo(
    () => filtrarLinhas(desdeLimpar, filtro, busca),
    [desdeLimpar, filtro, busca],
  )
  const total = visiveis.length
  const { inicio, fim } = faixaVisivel(total, rolagem, alturaVisivel, ALTURA_LINHA)

  useLayoutEffect(() => {
    const el = caixa.current
    if (el && el.clientHeight > 0) setAlturaVisivel(el.clientHeight)
  }, [])

  useLayoutEffect(() => {
    const el = caixa.current
    if (seguindo && el) {
      el.scrollTop = el.scrollHeight
      setRolagem(el.scrollTop)
    }
  }, [total, seguindo])

  function aoRolar(e: UIEvent<HTMLDivElement>) {
    const el = e.currentTarget
    setRolagem(el.scrollTop)
    setSeguindo(estaNoFim(el.scrollTop, el.scrollHeight, el.clientHeight))
  }

  async function copiarSelecao() {
    const texto = window.getSelection()?.toString() ?? ''
    if (!texto) {
      setAviso('Selecione um trecho do log para copiar.')
      return
    }
    try {
      await copiar(texto)
      setAviso('Seleção copiada.')
    } catch {
      setAviso('Não foi possível copiar.')
    }
  }

  return (
    <div className="console-visao">
      <div className="console-acoes">
        <Button variante="secondary" onClick={copiarSelecao}>
          Copiar seleção
        </Button>
        <Button
          variante="secondary"
          onClick={() => {
            setLimpoAte(linhas.at(-1) ?? null)
            setAviso('Tela limpa. O log do servidor continua igual.')
          }}
        >
          Limpar tela
        </Button>
        <Button
          variante="ghost"
          motivoDesabilitado="Abrir pastas chega com a tela de Configurações."
        >
          Abrir pasta de logs
        </Button>
        <span className="caption muted" role="status">
          {aviso}
        </span>
      </div>

      <div className="console-filtros">
        <div className="console-tipos" role="group" aria-label="Filtrar o log">
          {FILTROS.map((f) => (
            <Button
              key={f.valor}
              tamanho="sm"
              variante={filtro === f.valor ? 'primary' : 'secondary'}
              aria-pressed={filtro === f.valor}
              onClick={() => setFiltro(f.valor)}
            >
              {f.rotulo}
            </Button>
          ))}
        </div>
        <label htmlFor={idBusca} className="visually-hidden">
          Buscar no log
        </label>
        <Input
          id={idBusca}
          placeholder="Buscar no log…"
          value={busca}
          maxLength={200}
          onChange={(e) => setBusca(e.target.value)}
        />
      </div>

      <div className="console-moldura">
        <div
          ref={caixa}
          className="console-log console"
          // O fundo do console é escuro nos dois temas, então as cores também são.
          data-theme="dark"
          role="log"
          aria-label="Log do servidor"
          aria-live="off"
          tabIndex={0}
          onScroll={aoRolar}
        >
          {total === 0 ? (
            <p className="console-vazio">
              {desdeLimpar.length === 0 ? 'Nenhuma linha ainda.' : 'Nenhuma linha com esse filtro.'}
            </p>
          ) : (
            <div style={{ height: total * ALTURA_LINHA, position: 'relative' }}>
              {visiveis.slice(inicio, fim).map(({ indice, linha }, i) => (
                <div
                  key={`${indice}-${linha.hora}`}
                  className={`console-linha console-${linha.tipo}`}
                  style={{ top: (inicio + i) * ALTURA_LINHA, height: ALTURA_LINHA }}
                  data-linha={indice}
                >
                  <span className="console-hora">{linha.hora}</span>
                  <span className="console-tag">{ROTULO_TIPO[linha.tipo] ?? 'INFO'}</span>
                  <span className="console-texto">
                    {partesDestaque(linha.texto, busca).map((p, j) =>
                      p.destaque ? <mark key={j}>{p.texto}</mark> : <span key={j}>{p.texto}</span>,
                    )}
                  </span>
                  {linha.tipo === 'error' && (
                    <CopyButton
                      tamanho="sm"
                      variante="ghost"
                      texto={trechoDoErro(desdeLimpar, indice)}
                      rotulo="Copiar trecho"
                      descricao="Copiar trecho: o erro e as 20 linhas de antes"
                    />
                  )}
                </div>
              ))}
            </div>
          )}
        </div>
        {!seguindo && (
          <Button
            className="console-voltar"
            tamanho="sm"
            variante="primary"
            onClick={() => setSeguindo(true)}
          >
            Voltar ao fim
          </Button>
        )}
      </div>
    </div>
  )
}
