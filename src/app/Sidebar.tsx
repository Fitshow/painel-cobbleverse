import { useState } from 'react'
import { NavLink } from 'react-router'

import icone from './icone.png'
import { lerMenuRecolhido, salvarMenuRecolhido } from './menu'
import { NOMES_GRUPOS, ROTAS, type GrupoRota } from './rotas'

const GRUPOS: GrupoRota[] = ['servidor', 'manutencao']

export interface SidebarProps {
  /** Versão do modpack mostrada abaixo do nome (vem do servidor). */
  versaoModpack?: string
  /** IP:porta da rede Radmin, mostrado no rodapé (por prop até o backend ficar pronto). */
  enderecoRadmin?: string
}

function Icone({ d }: { d: string }) {
  return (
    <svg
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.8"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
    >
      <path d={d} />
    </svg>
  )
}

/** Menu lateral fixo na altura toda; recolhe para só ícones (68 px) e lembra a escolha. */
export function Sidebar({ versaoModpack, enderecoRadmin }: SidebarProps) {
  const [recolhido, setRecolhido] = useState(lerMenuRecolhido)
  const rotuloBotao = recolhido ? 'Expandir menu' : 'Recolher menu'

  function alternar() {
    setRecolhido((atual) => {
      salvarMenuRecolhido(!atual)
      return !atual
    })
  }

  return (
    <nav
      className={['sidebar', recolhido && 'recolhida'].filter(Boolean).join(' ')}
      aria-label="Menu principal"
    >
      <div className="sidebar-topo">
        <img src={icone} alt="" width={32} height={32} className="sidebar-logo" />
        {!recolhido && (
          <div className="sidebar-marca">
            <span className="body-strong">Painel</span>
            <span className="caption muted">
              {versaoModpack ? `COBBLEVERSE ${versaoModpack}` : 'COBBLEVERSE'}
            </span>
          </div>
        )}
        <button
          type="button"
          className="btn btn-ghost btn-sm sidebar-alternar"
          aria-label={rotuloBotao}
          title={rotuloBotao}
          aria-expanded={!recolhido}
          onClick={alternar}
        >
          <Icone d={`M4 5h16v14H4zM9 5v14${recolhido ? 'M14 10l2 2-2 2' : 'M16 10l-2 2 2 2'}`} />
        </button>
      </div>

      {GRUPOS.map((grupo) => (
        <div key={grupo} className="sidebar-grupo" role="group" aria-label={NOMES_GRUPOS[grupo]}>
          {recolhido ? (
            grupo !== GRUPOS[0] && <div className="sidebar-divisor" aria-hidden="true" />
          ) : (
            <span className="overline subtle sidebar-titulo" aria-hidden="true">
              {NOMES_GRUPOS[grupo]}
            </span>
          )}
          {ROTAS.filter((r) => r.grupo === grupo).map((r) => (
            <NavLink
              key={r.chave}
              to={r.caminho}
              end
              className="nav-item"
              title={recolhido ? r.titulo : undefined}
            >
              <Icone d={r.icone} />
              <span className={recolhido ? 'visually-hidden' : undefined}>{r.titulo}</span>
            </NavLink>
          ))}
        </div>
      ))}

      {!recolhido && (
        <div className="sidebar-rodape">
          <span className="caption muted">Rede Radmin</span>
          <span className="code">{enderecoRadmin ?? 'IP do Radmin indisponível'}</span>
        </div>
      )}
    </nav>
  )
}
