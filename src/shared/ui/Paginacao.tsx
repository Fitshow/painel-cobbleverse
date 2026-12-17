import type { KeyboardEvent } from 'react'

import { contarPaginas, paginasVisiveis } from './tabela'

export interface PaginacaoProps {
  /** Página atual, a partir de 0. */
  pagina: number
  porPagina: number
  total: number
  /** Nome do que está paginado (ex.: "Backups salvos"). */
  rotulo: string
  aoMudar: (pagina: number) => void
  /** Quantos lugares para números de página (ímpar, padrão 7): menos em lugar estreito. */
  vagas?: number
}

/**
 * "1–12 de 30" à esquerda e os botões das páginas à direita. Com o foco nos botões, as setas
 * esquerda e direita também passam de página.
 */
export function Paginacao({
  pagina,
  porPagina,
  total,
  rotulo,
  aoMudar,
  vagas = 7,
}: PaginacaoProps) {
  const paginas = contarPaginas(total, porPagina)
  const atual = Math.min(pagina, paginas - 1)
  const primeira = Math.min(total, atual * porPagina + 1)
  const ultima = Math.min(total, (atual + 1) * porPagina)

  function irPara(p: number) {
    if (p >= 0 && p < paginas && p !== atual) aoMudar(p)
  }

  function teclas(e: KeyboardEvent) {
    if (e.key === 'ArrowLeft') irPara(atual - 1)
    else if (e.key === 'ArrowRight') irPara(atual + 1)
    else return
    e.preventDefault()
  }

  return (
    <nav className="tbl-paginas" aria-label={`Páginas de ${rotulo}`} onKeyDown={teclas}>
      <span className="caption muted">
        {primeira}–{ultima} de {total}
      </span>
      <span className="tbl-paginas-botoes">
        <button
          type="button"
          className="tbl-pagina"
          aria-label="Página anterior"
          aria-disabled={atual === 0}
          onClick={() => irPara(atual - 1)}
        >
          ‹
        </button>
        {paginasVisiveis(paginas, atual, vagas).map((p, i) =>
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
              aria-current={p === atual ? 'page' : undefined}
              onClick={() => irPara(p)}
            >
              {p + 1}
            </button>
          ),
        )}
        <button
          type="button"
          className="tbl-pagina"
          aria-label="Próxima página"
          aria-disabled={atual === paginas - 1}
          onClick={() => irPara(atual + 1)}
        >
          ›
        </button>
      </span>
    </nav>
  )
}
