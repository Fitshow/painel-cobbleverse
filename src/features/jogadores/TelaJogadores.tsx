import { useId, useState, type FormEvent } from 'react'

import type { Jogador } from '@/shared/api'
import {
  AcoesDaTela,
  Button,
  contarPaginas,
  Card,
  ConfirmModal,
  DataTable,
  EmptyState,
  Input,
  PlayerAvatar,
  Paginacao,
  Switch,
  Tabs,
  type Coluna,
} from '@/shared/ui'

import type { AbaJogadores, AcaoNaLinha, DadosJogadores, ListaEditavel } from './tipos'
import './jogadores.css'

/** Jogadores por página, no online e nas listas. */
const JOGADORES_POR_PAGINA = 10
const ROTULO_LISTA = {
  whitelist: 'Whitelist',
  ops: 'OPs',
  banidos: 'Banidos',
  historico: 'Histórico',
} as const

const NOME_VALIDO = /^[A-Za-z0-9_]{3,16}$/

function sessao(min: number): string {
  const h = Math.floor(min / 60)
  return h > 0 ? `${h} h ${min % 60} min` : `${min} min`
}

const VAZIO: Record<Exclude<AbaJogadores, 'online'>, string> = {
  whitelist: 'Ninguém na whitelist.',
  ops: 'Nenhum OP. O servidor roda sem administradores no jogo; use o console do painel.',
  banidos: 'Nenhum jogador banido.',
  historico: 'Nenhuma sessão registrada ainda.',
}

const ROTULO_REMOVER: Record<ListaEditavel, string> = {
  whitelist: 'Remover',
  ops: 'Tirar OP',
  banidos: 'Desbanir',
}

export interface TelaJogadoresProps {
  dados: DadosJogadores
  aoAbrirAcao: (acao: AcaoNaLinha, jogador: string) => void
  aoAlternarWhitelist: (ligada: boolean) => void
  aoAdicionar: (lista: ListaEditavel, jogador: string) => void
  aoRemover: (lista: ListaEditavel, jogador: string) => void
}

/** Tela Jogadores: abas Online, Whitelist, OPs, Banidos e Histórico. */
export function TelaJogadores({
  dados,
  aoAbrirAcao,
  aoAlternarWhitelist,
  aoAdicionar,
  aoRemover,
}: TelaJogadoresProps) {
  const [aba, setAba] = useState<AbaJogadores>('online')
  const [pagina, setPagina] = useState(0)
  const [novo, setNovo] = useState('')
  const [erro, setErro] = useState('')
  const [remover, setRemover] = useState<{ lista: ListaEditavel; jogador: string } | null>(null)
  const idNovo = useId()

  const abas = [
    { id: 'online', rotulo: `Online (${dados.online.length})` },
    { id: 'whitelist', rotulo: 'Whitelist' },
    { id: 'ops', rotulo: 'OPs' },
    { id: 'banidos', rotulo: 'Banidos' },
    { id: 'historico', rotulo: 'Histórico' },
  ]

  const colunas: readonly Coluna<Jogador>[] = [
    {
      id: 'jogador',
      titulo: 'Jogador',
      largura: 'var(--jogadores-nome)',
      valor: (j) => j.nome,
      celula: (j) => (
        <span className="jogadores-nome">
          <PlayerAvatar nome={j.nome} tamanho={28} />
          <span className="body-strong">{j.nome}</span>
        </span>
      ),
    },
    {
      id: 'sessao',
      titulo: 'Sessão',
      largura: 'var(--jogadores-sessao)',
      valor: (j) => j.sessaoMin,
      celula: (j) => <span className="muted">{sessao(j.sessaoMin)}</span>,
    },
    {
      id: 'dimensao',
      titulo: 'Dimensão',
      largura: 'var(--jogadores-dimensao)',
      valor: (j) => j.dimensao ?? '',
      celula: (j) => <span className="muted">{j.dimensao ?? '—'}</span>,
    },
    {
      id: 'ping',
      titulo: 'Ping',
      largura: 'var(--jogadores-ping)',
      valor: (j) => j.pingMs ?? -1,
      celula: (j) => <span className="muted">{j.pingMs === null ? '—' : `${j.pingMs} ms`}</span>,
    },
    {
      id: 'acoes',
      titulo: 'Ações',
      largura: 'var(--jogadores-acoes)',
      alinhar: 'fim',
      valor: () => '',
      celula: (j) => (
        <span className="jogadores-acoes" role="group" aria-label={`Ações para ${j.nome}`}>
          <Button tamanho="sm" variante="ghost" onClick={() => aoAbrirAcao('teleportar', j.nome)}>
            Teleportar
          </Button>
          <Button tamanho="sm" variante="ghost" onClick={() => aoAbrirAcao('dar_item', j.nome)}>
            Dar item
          </Button>
          <Button
            tamanho="sm"
            variante="ghost"
            className="kpi-warning"
            onClick={() => aoAbrirAcao('kick', j.nome)}
          >
            Kick
          </Button>
          <Button
            tamanho="sm"
            variante="ghost"
            className="kpi-danger"
            onClick={() => aoAbrirAcao('ban', j.nome)}
          >
            Ban
          </Button>
        </span>
      ),
    },
  ]

  function adicionar(e: FormEvent, lista: ListaEditavel) {
    e.preventDefault()
    const nome = novo.trim()
    if (!NOME_VALIDO.test(nome)) {
      setErro('Use o nome do Minecraft: de 3 a 16 letras sem acento, números ou _.')
      return
    }
    setErro('')
    setNovo('')
    if (lista === 'banidos') aoAbrirAcao('ban', nome)
    else aoAdicionar(lista, nome)
  }

  function lista() {
    if (aba === 'online') return null
    const linhas =
      aba === 'historico'
        ? dados.historico.map((h) => ({ nome: h.nome, info: h.resumo }))
        : aba === 'banidos'
          ? dados.listas.banidos.map((b) => ({ nome: b.nome, info: b.motivo ?? '' }))
          : dados.listas[aba].map((j) => ({ nome: j.nome, info: '' }))
    const editavel: ListaEditavel | null = aba === 'historico' ? null : aba
    const atual = Math.min(pagina, contarPaginas(linhas.length, JOGADORES_POR_PAGINA) - 1)
    const visiveis = linhas.slice(atual * JOGADORES_POR_PAGINA, (atual + 1) * JOGADORES_POR_PAGINA)
    return (
      <Card className="jogadores-lista">
        {editavel && (
          <form className="jogadores-adicionar" onSubmit={(e) => adicionar(e, editavel)}>
            <label htmlFor={idNovo} className="visually-hidden">
              Nome do jogador
            </label>
            <Input
              id={idNovo}
              placeholder="Nome do jogador no Minecraft"
              value={novo}
              maxLength={16}
              aria-invalid={Boolean(erro) || undefined}
              onChange={(e) => setNovo(e.target.value)}
            />
            <Button variante="primary" type="submit">
              {editavel === 'banidos' ? 'Banir' : 'Adicionar'}
            </Button>
          </form>
        )}
        {erro && editavel && (
          <p className="field-erro" role="alert">
            {erro}
          </p>
        )}
        {linhas.length === 0 ? (
          <EmptyState titulo={VAZIO[aba]} />
        ) : (
          <ul className="jogadores-linhas">
            {visiveis.map((l) => (
              <li className="kv" key={l.nome}>
                <span className="body-strong">{l.nome}</span>
                <span className="jogadores-linha-fim">
                  {l.info && <span className="caption subtle">{l.info}</span>}
                  {editavel ? (
                    <Button
                      tamanho="sm"
                      variante="ghost"
                      className={editavel === 'banidos' ? undefined : 'kpi-danger'}
                      onClick={() =>
                        editavel === 'banidos'
                          ? aoRemover('banidos', l.nome)
                          : setRemover({ lista: editavel, jogador: l.nome })
                      }
                    >
                      {ROTULO_REMOVER[editavel]}
                    </Button>
                  ) : (
                    <Button
                      tamanho="sm"
                      variante="ghost"
                      motivoDesabilitado="As sessões chegam com o histórico de sessões."
                    >
                      Ver sessões
                    </Button>
                  )}
                </span>
              </li>
            ))}
          </ul>
        )}
        {linhas.length > 0 && (
          <Paginacao
            pagina={atual}
            porPagina={JOGADORES_POR_PAGINA}
            total={linhas.length}
            rotulo={ROTULO_LISTA[aba]}
            aoMudar={setPagina}
          />
        )}
      </Card>
    )
  }

  return (
    <div className="jogadores">
      <AcoesDaTela>
        <span className="jogadores-whitelist">
          <span className="small muted" aria-hidden="true">
            Whitelist
          </span>
          <Switch ligado={dados.whitelistLigada} aoMudar={aoAlternarWhitelist} rotulo="Whitelist" />
        </span>
      </AcoesDaTela>
      <Tabs
        abas={abas}
        ativa={aba}
        aoMudar={(id) => {
          setAba(id as AbaJogadores)
          setPagina(0)
          setErro('')
        }}
        rotulo="Seções de jogadores"
        className="jogadores-abas"
      >
        {aba === 'online' ? (
          <Card className="jogadores-lista jogadores-online">
            <DataTable
              rotulo="Jogadores online"
              colunas={colunas}
              linhas={dados.online}
              chave={(j) => j.nome}
              porPagina={JOGADORES_POR_PAGINA}
              vazio={<EmptyState titulo="Ninguém online agora." />}
            />
          </Card>
        ) : (
          lista()
        )}
      </Tabs>
      <ConfirmModal
        aberto={remover !== null}
        titulo={
          remover?.lista === 'ops'
            ? `Tirar o OP de ${remover.jogador}?`
            : `Tirar ${remover?.jogador ?? ''} da whitelist?`
        }
        descricao={
          remover?.lista === 'ops'
            ? 'Ele deixa de ter permissão de administrador no jogo.'
            : 'Com a whitelist ligada, ele não consegue mais entrar.'
        }
        rotuloConfirmar={remover?.lista === 'ops' ? 'Tirar OP' : 'Remover'}
        perigoso
        aoConfirmar={() => {
          if (remover) aoRemover(remover.lista, remover.jogador)
        }}
        aoFechar={() => setRemover(null)}
      />
    </div>
  )
}
