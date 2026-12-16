import { useLayoutEffect, useMemo, useRef, useState, type ReactNode } from 'react'

import { faixaVisivel, LIMITE_VIRTUALIZAR, ordenar, paginasVisiveis, type Direcao } from './tabela'

export interface Coluna<T> {
  id: string
  titulo: string
  /** Valor da célula: mostrado como texto e usado para ordenar. */
  valor: (linha: T) => string | number
  /** Conteúdo próprio (ex.: Badge). O texto continua escapado pelo React; nunca use HTML cru. */
  celula?: (linha: T) => ReactNode
  ordenavel?: boolean
  alinhar?: 'inicio' | 'fim'
  /** Largura CSS da coluna, com token (ex.: "var(--space-7)") ou fração ("30%"). */
  largura?: string
}

export interface DataTableProps<T> {
  colunas: readonly Coluna<T>[]
  linhas: readonly T[]
  chave: (linha: T) => string
  /** Nome acessível da tabela. */
  rotulo: string
  carregando?: boolean
  erro?: ReactNode
  vazio?: ReactNode
  /** Ordenação inicial. */
  ordemInicial?: { coluna: string; direcao: Direcao }
  /** Mostra as linhas em páginas desse tamanho, com navegação embaixo, em vez de rolar. */
  porPagina?: number
  className?: string
}

/** Altura usada antes da primeira medição (e no jsdom, que não mede nada). */
const ALTURA_PADRAO = 600
const ROTULO_ORDEM = { asc: 'ascending', desc: 'descending' } as const

function alturaDaLinha(el: HTMLElement): number {
  const valor = parseFloat(getComputedStyle(el).getPropertyValue('--row-height'))
  return Number.isFinite(valor) && valor > 0 ? valor : 44
}

/**
 * Tabela com cabeçalho fixo e rolagem só no corpo; ocupa a altura que sobra no card.
 * Acima de 200 linhas desenha só as visíveis.
 */
export function DataTable<T>({
  colunas,
  linhas,
  chave,
  rotulo,
  carregando = false,
  erro,
  vazio = 'Nada por aqui ainda.',
  ordemInicial,
  porPagina,
  className,
}: DataTableProps<T>) {
  const [ordem, setOrdem] = useState(ordemInicial)
  const [rolagem, setRolagem] = useState(0)
  const [alturaVisivel, setAlturaVisivel] = useState(ALTURA_PADRAO)
  const [alturaLinha, setAlturaLinha] = useState(44)
  const [pagina, setPagina] = useState(0)
  const caixa = useRef<HTMLDivElement>(null)

  const todas = useMemo(() => {
    const coluna = ordem && colunas.find((c) => c.id === ordem.coluna && c.ordenavel)
    return coluna ? ordenar(linhas, coluna.valor, ordem.direcao) : linhas
  }, [linhas, colunas, ordem])
  const paginas = porPagina ? Math.max(1, Math.ceil(todas.length / porPagina)) : 1
  const paginaAtual = Math.min(pagina, paginas - 1)
  const ordenadas = porPagina
    ? todas.slice(paginaAtual * porPagina, (paginaAtual + 1) * porPagina)
    : todas

  const virtualizar = ordenadas.length > LIMITE_VIRTUALIZAR

  useLayoutEffect(() => {
    const el = caixa.current
    if (!el || !virtualizar) return
    setAlturaLinha(alturaDaLinha(el))
    const medir = () => setAlturaVisivel(el.clientHeight || ALTURA_PADRAO)
    medir()
    if (typeof ResizeObserver === 'undefined') return
    const observador = new ResizeObserver(medir)
    observador.observe(el)
    return () => observador.disconnect()
  }, [virtualizar])

  const { inicio, fim } = virtualizar
    ? faixaVisivel(ordenadas.length, rolagem, alturaVisivel, alturaLinha)
    : { inicio: 0, fim: ordenadas.length }
  const visiveis = ordenadas.slice(inicio, fim)

  function alternarOrdem(id: string) {
    setPagina(0)
    setOrdem((atual) =>
      atual?.coluna === id
        ? { coluna: id, direcao: atual.direcao === 'asc' ? 'desc' : 'asc' }
        : { coluna: id, direcao: 'asc' },
    )
  }

  const estado = carregando ? 'carregando' : erro ? 'erro' : linhas.length === 0 ? 'vazio' : null

  const tabela = (
    <div
      ref={caixa}
      className={['tabela', className].filter(Boolean).join(' ')}
      onScroll={virtualizar ? (e) => setRolagem(e.currentTarget.scrollTop) : undefined}
      aria-busy={carregando || undefined}
    >
      <table
        className="tbl"
        aria-label={rotulo}
        aria-rowcount={virtualizar ? ordenadas.length + 1 : undefined}
      >
        <colgroup>
          {colunas.map((c) => (
            <col key={c.id} style={c.largura ? { width: c.largura } : undefined} />
          ))}
        </colgroup>
        <thead>
          <tr aria-rowindex={virtualizar ? 1 : undefined}>
            {colunas.map((c) => {
              const direcao = ordem?.coluna === c.id ? ordem.direcao : undefined
              return (
                <th
                  key={c.id}
                  scope="col"
                  className={c.alinhar === 'fim' ? 'fim' : undefined}
                  aria-sort={c.ordenavel ? (direcao ? ROTULO_ORDEM[direcao] : 'none') : undefined}
                >
                  {c.ordenavel ? (
                    <button
                      type="button"
                      className="tbl-ordenar"
                      onClick={() => alternarOrdem(c.id)}
                    >
                      {c.titulo}
                      <svg
                        viewBox="0 0 24 24"
                        fill="none"
                        stroke="currentColor"
                        strokeWidth="2"
                        aria-hidden="true"
                      >
                        <path
                          d={
                            direcao === 'desc'
                              ? 'm6 9 6 6 6-6'
                              : direcao === 'asc'
                                ? 'm6 15 6-6 6 6'
                                : 'm8 9 4-4 4 4M8 15l4 4 4-4'
                          }
                        />
                      </svg>
                    </button>
                  ) : (
                    c.titulo
                  )}
                </th>
              )
            })}
          </tr>
        </thead>
        <tbody>
          {estado ? (
            <tr>
              <td
                colSpan={colunas.length}
                className={`tbl-estado tbl-${estado}`}
                role={estado === 'erro' ? 'alert' : undefined}
              >
                {estado === 'carregando' ? 'Carregando…' : estado === 'erro' ? erro : vazio}
              </td>
            </tr>
          ) : (
            <>
              {inicio > 0 && (
                <tr
                  aria-hidden="true"
                  className="tbl-espaco"
                  style={{ height: inicio * alturaLinha }}
                />
              )}
              {visiveis.map((linha, i) => (
                <tr key={chave(linha)} aria-rowindex={virtualizar ? inicio + i + 2 : undefined}>
                  {colunas.map((c) => (
                    <td key={c.id} className={c.alinhar === 'fim' ? 'fim' : undefined}>
                      {c.celula ? c.celula(linha) : String(c.valor(linha))}
                    </td>
                  ))}
                </tr>
              ))}
              {fim < ordenadas.length && (
                <tr
                  aria-hidden="true"
                  className="tbl-espaco"
                  style={{ height: (ordenadas.length - fim) * alturaLinha }}
                />
              )}
            </>
          )}
        </tbody>
      </table>
    </div>
  )
  if (!porPagina || estado) return tabela

  const primeira = paginaAtual * porPagina + 1
  const ultima = paginaAtual * porPagina + ordenadas.length
  return (
    <>
      {tabela}
      <nav className="tbl-paginas" aria-label={`Páginas de ${rotulo}`}>
        <span className="caption muted">
          {primeira}–{ultima} de {todas.length}
        </span>
        <span className="tbl-paginas-botoes">
          <button
            type="button"
            className="tbl-pagina"
            aria-label="Página anterior"
            disabled={paginaAtual === 0}
            onClick={() => setPagina(paginaAtual - 1)}
          >
            ‹
          </button>
          {paginasVisiveis(paginas, paginaAtual).map((p, i) =>
            p === null ? (
              <span key={`pulo-${i}`} className="tbl-pagina-pulo" aria-hidden="true">
                …
              </span>
            ) : (
              <button
                key={p}
                type="button"
                className="tbl-pagina"
                aria-label={`Página ${p + 1}`}
                aria-current={p === paginaAtual ? 'page' : undefined}
                onClick={() => setPagina(p)}
              >
                {p + 1}
              </button>
            ),
          )}
          <button
            type="button"
            className="tbl-pagina"
            aria-label="Próxima página"
            disabled={paginaAtual === paginas - 1}
            onClick={() => setPagina(paginaAtual + 1)}
          >
            ›
          </button>
        </span>
      </nav>
    </>
  )
}
