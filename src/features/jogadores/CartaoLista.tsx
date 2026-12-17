import { useId, useRef, useState, type CSSProperties, type FormEvent, type ReactNode } from 'react'

import { Button, Card, contarPaginas, Input, Paginacao } from '@/shared/ui'

import { nomeValido } from './regras'
import { useMedidaLista } from './useMedidaLista'

export interface CartaoListaProps<T> {
  titulo: string
  /** Badge, interruptor ou texto à direita do título. */
  acoes?: ReactNode
  itens: readonly T[]
  /** Nome do jogador de cada item: chave da linha e texto da busca. */
  nome: (item: T) => string
  /** Máximo de linhas por página; o cartão mostra menos se a janela for baixa. */
  porPagina: number
  vazio: string
  /** Conteúdo de cada linha. */
  linha: (item: T) => ReactNode
  /** Campo para adicionar pelo nome. */
  adicionar?: { rotuloCampo: string; rotuloBotao: string; aoEnviar: (nome: string) => void }
  /** Campo que filtra a lista pelo nome, no lugar do campo de adicionar. */
  busca?: string
  /** Por que a lista está parada (ex.: whitelist desligada): fica cinza e o campo trava. */
  motivoInativo?: string | null
  className?: string
}

/** Cartão com uma lista de jogadores, o campo de cima e as páginas no rodapé. */
export function CartaoLista<T>({
  titulo,
  acoes,
  itens,
  nome,
  porPagina,
  vazio,
  linha,
  adicionar,
  busca,
  motivoInativo = null,
  className,
}: CartaoListaProps<T>) {
  const [pagina, setPagina] = useState(0)
  const [novo, setNovo] = useState('')
  const [termo, setTermo] = useState('')
  const [erro, setErro] = useState('')
  const idCampo = useId()
  const area = useRef<HTMLDivElement>(null)
  const procura = termo.trim().toLowerCase()
  const filtrados = procura ? itens.filter((i) => nome(i).toLowerCase().includes(procura)) : itens
  const { linhas, vagas, alturaLinha } = useMedidaLista(area, porPagina, filtrados.length > 0)
  const atual = Math.min(pagina, contarPaginas(filtrados.length, linhas) - 1)
  const visiveis = filtrados.slice(atual * linhas, (atual + 1) * linhas)

  function enviar(e: FormEvent) {
    e.preventDefault()
    const texto = novo.trim()
    if (!nomeValido(texto)) {
      setErro('Use o nome do Minecraft: de 3 a 16 letras sem acento, números ou _.')
      return
    }
    setErro('')
    setNovo('')
    adicionar?.aoEnviar(texto)
  }

  const classes = ['jogadores-cartao', motivoInativo && 'jogadores-inativo', className]

  return (
    <Card titulo={titulo} acoes={acoes} className={classes.filter(Boolean).join(' ')}>
      {adicionar && (
        <form className="jogadores-adicionar" onSubmit={enviar}>
          <label htmlFor={idCampo} className="visually-hidden">
            {adicionar.rotuloCampo}
          </label>
          <Input
            id={idCampo}
            placeholder="Nome no jogo"
            value={novo}
            maxLength={16}
            disabled={Boolean(motivoInativo)}
            aria-invalid={Boolean(erro) || undefined}
            onChange={(e) => setNovo(e.target.value)}
          />
          <Button variante="primary" type="submit" motivoDesabilitado={motivoInativo}>
            {adicionar.rotuloBotao}
          </Button>
        </form>
      )}
      {busca && (
        <div className="jogadores-adicionar" role="search">
          <label htmlFor={idCampo} className="visually-hidden">
            {busca}
          </label>
          <Input
            id={idCampo}
            type="search"
            placeholder="Pesquisar jogador"
            value={termo}
            maxLength={16}
            onChange={(e) => {
              setTermo(e.target.value)
              setPagina(0)
            }}
          />
        </div>
      )}
      {erro && (
        <p className="field-erro" role="alert">
          {erro}
        </p>
      )}
      <div className="jogadores-area" ref={area}>
        {filtrados.length === 0 ? (
          <p className="jogadores-vazio muted">
            {itens.length === 0 ? vazio : 'Nenhum jogador com esse nome.'}
          </p>
        ) : (
          <ul
            className="jogadores-linhas"
            aria-label={titulo}
            style={
              alturaLinha === null
                ? undefined
                : ({ '--jogadores-linha-altura': `${alturaLinha}px` } as CSSProperties)
            }
          >
            {visiveis.map((item) => (
              <li className="jogadores-linha" key={nome(item)}>
                {linha(item)}
              </li>
            ))}
          </ul>
        )}
      </div>
      {filtrados.length > 0 && (
        <Paginacao
          pagina={atual}
          porPagina={linhas}
          total={filtrados.length}
          rotulo={titulo}
          aoMudar={setPagina}
          vagas={vagas}
        />
      )}
    </Card>
  )
}
