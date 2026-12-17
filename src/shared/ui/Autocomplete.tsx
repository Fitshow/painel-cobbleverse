import { useEffect, useId, useMemo, useRef, useState, type KeyboardEvent } from 'react'

import { inicioDaJanela, JANELA_SUGESTOES, parecidos, restoDoNome, sugerir } from './sugestoes'
import { useCampo } from './campo'

export type FonteSugestoes = readonly string[] | (() => Promise<readonly string[]>)

export interface AutocompleteProps {
  valor: string
  aoMudar: (texto: string) => void
  /** Lista pronta ou função que busca a lista (chamada no primeiro foco e de novo se a função mudar). */
  opcoes: FonteSugestoes
  /** Enter com a lista fechada ou já completa (ex.: Localizar). */
  aoEnviar?: (texto: string) => void
  placeholder?: string
  /** Nome acessível quando não há `Field` em volta. */
  rotulo?: string
  desabilitado?: boolean
}

const SEM_OPCOES: readonly string[] = []

type Busca = () => Promise<readonly string[]>
type Carga =
  | { fonte: Busca; estado: 'carregando' | 'erro' }
  | { fonte: Busca; estado: 'pronto'; lista: readonly string[] }

/** Campo com sugestões no estilo do chat do Minecraft: Tab/Enter completam, ↑↓ navegam, Esc fecha. */
export function Autocomplete({
  valor,
  aoMudar,
  opcoes,
  aoEnviar,
  placeholder,
  rotulo,
  desabilitado = false,
}: AutocompleteProps) {
  const campo = useCampo()
  const base = useId()
  const id = campo?.id ?? `${base}-campo`
  const idLista = `${base}-lista`
  const [aberta, setAberta] = useState(false)
  const [selecionada, setSelecionada] = useState(0)
  const [carga, setCarga] = useState<Carga | null>(null)
  const fonteAtual = useRef(opcoes)
  useEffect(() => {
    fonteAtual.current = opcoes
  }, [opcoes])

  // Lista assíncrona: busca no primeiro uso e de novo quando a função muda (troca de tipo, por exemplo).
  const cargaValida = typeof opcoes === 'function' && carga?.fonte === opcoes ? carga : null
  function carregarSeNecessario() {
    if (typeof opcoes !== 'function' || cargaValida) return
    const fonte = opcoes
    setCarga({ fonte, estado: 'carregando' })
    fonte().then(
      (lista) => fonteAtual.current === fonte && setCarga({ fonte, estado: 'pronto', lista }),
      () => fonteAtual.current === fonte && setCarga({ fonte, estado: 'erro' }),
    )
  }
  const estado = Array.isArray(opcoes) ? 'pronto' : (cargaValida?.estado ?? 'ocioso')

  const lista: readonly string[] = Array.isArray(opcoes)
    ? opcoes
    : cargaValida?.estado === 'pronto'
      ? cargaValida.lista
      : SEM_OPCOES
  // Sem nada que comece igual, sugere os de nome parecido (erro de digitação).
  const { todas, aproximadas } = useMemo(() => {
    const exatas = sugerir(lista, valor)
    return exatas.length > 0
      ? { todas: exatas, aproximadas: false }
      : { todas: parecidos(lista, valor), aproximadas: true }
  }, [lista, valor])
  const exata = todas.length === 1 && todas[0].id.toLowerCase() === valor.trim().toLowerCase()
  const mostrar = aberta && !exata && !desabilitado
  const atual = Math.min(selecionada, Math.max(todas.length - 1, 0))
  const inicio = inicioDaJanela(atual, todas.length)
  const visiveis = todas.slice(inicio, inicio + JANELA_SUGESTOES)
  const escolhida = todas[atual]?.id ?? ''
  const resto = mostrar ? restoDoNome(escolhida, valor) : ''
  const idOpcao = (i: number) => `${base}-op-${i}`

  function completar(texto: string) {
    aoMudar(texto)
    setAberta(false)
    setSelecionada(0)
  }

  function aoTeclar(e: KeyboardEvent<HTMLInputElement>) {
    if (!mostrar) {
      if (e.key === 'ArrowDown') {
        e.preventDefault()
        carregarSeNecessario()
        setAberta(true)
      } else if (e.key === 'Enter' && aoEnviar) {
        e.preventDefault()
        aoEnviar(valor)
      }
      return
    }
    const n = todas.length
    if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
      e.preventDefault()
      if (n) setSelecionada((atual + (e.key === 'ArrowDown' ? 1 : n - 1)) % n)
    } else if ((e.key === 'Tab' || e.key === 'Enter') && escolhida) {
      e.preventDefault()
      completar(escolhida)
    } else if (e.key === 'Escape') {
      e.stopPropagation()
      setAberta(false)
    }
  }

  const bloqueado = desabilitado || Boolean(campo?.desabilitado)

  return (
    <div className="ac">
      <div className="ac-campo">
        <div className="ac-fantasma" aria-hidden="true">
          <span className="ac-digitado">{valor}</span>
          <span className="ac-resto">{resto}</span>
        </div>
        <input
          id={id}
          role="combobox"
          aria-label={rotulo}
          aria-describedby={campo?.descricao}
          aria-invalid={campo?.invalido || undefined}
          aria-autocomplete="list"
          aria-expanded={mostrar}
          aria-controls={idLista}
          aria-activedescendant={mostrar && escolhida ? idOpcao(atual) : undefined}
          className="input input-mono ac-input"
          value={valor}
          placeholder={placeholder}
          autoComplete="off"
          spellCheck={false}
          disabled={bloqueado}
          onChange={(e) => {
            aoMudar(e.target.value)
            setSelecionada(0)
            carregarSeNecessario()
            setAberta(true)
          }}
          onFocus={() => {
            carregarSeNecessario()
            setAberta(true)
          }}
          onBlur={() => setAberta(false)}
          onKeyDown={aoTeclar}
        />
      </div>
      {mostrar && (
        <div className="ac-sugestoes">
          {aproximadas && todas.length > 0 && (
            <div className="ac-vazio">Nenhum resultado para “{valor}”. Você quis dizer:</div>
          )}
          {inicio > 0 && <div className="ac-mais">▲ mais {inicio}</div>}
          <ul id={idLista} role="listbox" aria-label="Sugestões" className="ac-lista">
            {visiveis.map((s, j) => {
              const i = inicio + j
              return (
                <li
                  key={s.id}
                  id={idOpcao(i)}
                  role="option"
                  aria-selected={i === atual}
                  className={i === atual ? 'on' : undefined}
                  onMouseDown={(e) => {
                    e.preventDefault()
                    completar(s.id)
                  }}
                  onMouseEnter={() => setSelecionada(i)}
                >
                  {s.id.slice(0, s.inicio)}
                  <span className="ac-trecho">{s.id.slice(s.inicio, s.inicio + s.tamanho)}</span>
                  {s.id.slice(s.inicio + s.tamanho)}
                </li>
              )
            })}
          </ul>
          {inicio + JANELA_SUGESTOES < todas.length && (
            <div className="ac-mais">▼ mais {todas.length - inicio - JANELA_SUGESTOES}</div>
          )}
          {estado === 'carregando' && <div className="ac-mais">Carregando…</div>}
          {estado === 'erro' && <div className="ac-vazio">Não foi possível carregar a lista.</div>}
          {estado === 'pronto' && todas.length === 0 && (
            <div className="ac-vazio">Nenhum resultado para “{valor}”</div>
          )}
        </div>
      )}
      <span className="visually-hidden" aria-live="polite">
        {mostrar && estado === 'pronto'
          ? `${todas.length} sugest${todas.length === 1 ? 'ão' : 'ões'}`
          : ''}
      </span>
    </div>
  )
}
