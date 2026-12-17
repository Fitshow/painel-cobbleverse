import { useId, useState, type FormEvent, type ReactNode } from 'react'

import { Button, Card, contarPaginas, Input, Paginacao } from '@/shared/ui'

import { nomeValido } from './regras'

export interface CartaoListaProps<T> {
  titulo: string
  /** Badge, interruptor ou botões à direita do título. */
  acoes?: ReactNode
  itens: readonly T[]
  chave: (item: T) => string
  porPagina: number
  vazio: string
  /** Conteúdo de cada linha. */
  linha: (item: T) => ReactNode
  /** Campo para adicionar pelo nome; some quando a lista não aceita nomes novos. */
  adicionar?: { rotuloCampo: string; rotuloBotao: string; aoEnviar: (nome: string) => void }
  className?: string
}

/** Cartão com uma lista de jogadores, o campo para adicionar e as páginas no rodapé. */
export function CartaoLista<T>({
  titulo,
  acoes,
  itens,
  chave,
  porPagina,
  vazio,
  linha,
  adicionar,
  className,
}: CartaoListaProps<T>) {
  const [pagina, setPagina] = useState(0)
  const [novo, setNovo] = useState('')
  const [erro, setErro] = useState('')
  const idCampo = useId()
  const atual = Math.min(pagina, contarPaginas(itens.length, porPagina) - 1)
  const visiveis = itens.slice(atual * porPagina, (atual + 1) * porPagina)

  function enviar(e: FormEvent) {
    e.preventDefault()
    const nome = novo.trim()
    if (!nomeValido(nome)) {
      setErro('Use o nome do Minecraft: de 3 a 16 letras sem acento, números ou _.')
      return
    }
    setErro('')
    setNovo('')
    adicionar?.aoEnviar(nome)
  }

  return (
    <Card
      titulo={titulo}
      acoes={acoes}
      className={['jogadores-cartao', className].filter(Boolean).join(' ')}
    >
      {adicionar && (
        <form className="jogadores-adicionar" onSubmit={enviar}>
          <label htmlFor={idCampo} className="visually-hidden">
            {adicionar.rotuloCampo}
          </label>
          <Input
            id={idCampo}
            placeholder="Nome no Minecraft"
            value={novo}
            maxLength={16}
            aria-invalid={Boolean(erro) || undefined}
            onChange={(e) => setNovo(e.target.value)}
          />
          <Button variante="primary" type="submit">
            {adicionar.rotuloBotao}
          </Button>
        </form>
      )}
      {erro && (
        <p className="field-erro" role="alert">
          {erro}
        </p>
      )}
      {itens.length === 0 ? (
        <p className="jogadores-vazio muted">{vazio}</p>
      ) : (
        <ul className="jogadores-linhas" aria-label={titulo}>
          {visiveis.map((item) => (
            <li className="jogadores-linha" key={chave(item)}>
              {linha(item)}
            </li>
          ))}
        </ul>
      )}
      {itens.length > 0 && (
        <Paginacao
          pagina={atual}
          porPagina={porPagina}
          total={itens.length}
          rotulo={titulo}
          aoMudar={setPagina}
        />
      )}
    </Card>
  )
}
