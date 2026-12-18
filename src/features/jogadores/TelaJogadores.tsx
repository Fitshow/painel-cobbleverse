import { useState } from 'react'

import type { EstadoServidor, Jogador, ModoJogo } from '@/shared/api'
import {
  Badge,
  Button,
  Card,
  ConfirmModal,
  DataTable,
  EmptyState,
  PlayerAvatar,
  Switch,
  type Coluna,
} from '@/shared/ui'

import { CartaoLista } from './CartaoLista'
import { MODOS_JOGO } from './modos'
import type { AcaoNaLinha, DadosJogadores, ListaEditavel } from './tipos'
import { useJanelaAlta } from './useJanelaAlta'
import './jogadores.css'

/**
 * Linhas por página: a tabela online tem 8 (5 em janela baixa, para a tela não rolar). Os cartões das listas mostram quantas couberem
 * na altura da janela, sem sobrar espaço embaixo; o máximo só vale para telas muito altas.
 */
const POR_PAGINA_ONLINE = { alta: 8, baixa: 5 } as const
const MAXIMO_LISTA = 20
const MAXIMO_OPERADORES = 20
const WHITELIST_DESLIGADA = 'Ligue a whitelist para mudar a lista.'

/** Tabela online vazia com o servidor fora do Online. */
const FORA_DO_AR: Record<Exclude<EstadoServidor, 'online'>, string> = {
  desligado: 'O servidor está desligado.',
  travou: 'O servidor travou e está desligado.',
  iniciando: 'O servidor está iniciando.',
  parando: 'O servidor está parando.',
}

function tempo(min: number): string {
  const h = Math.floor(min / 60)
  const m = min % 60
  return h > 0 ? `${h} h ${String(m).padStart(2, '0')} min` : `${m} min`
}

/** O que pede confirmação antes de mudar. */
type Confirmacao =
  | { tipo: 'tirar_whitelist'; jogador: string }
  | { tipo: 'promover'; jogador: string }
  | { tipo: 'rebaixar'; jogador: string }
  | { tipo: 'unban'; jogador: string }

const TEXTOS_CONFIRMACAO = {
  tirar_whitelist: {
    titulo: (j: string) => `Tirar ${j} da whitelist?`,
    descricao: 'Com a whitelist ligada, ele não consegue mais entrar.',
    botao: 'Remover',
  },
  promover: {
    titulo: (j: string) => `Tornar ${j} operador?`,
    descricao: 'Ele passa a ter permissão de administrador no jogo.',
    botao: 'Promover',
  },
  rebaixar: {
    titulo: (j: string) => `Tirar o operador de ${j}?`,
    descricao: 'Ele deixa de ter permissão de administrador no jogo.',
    botao: 'Rebaixar',
  },
  unban: {
    titulo: (j: string) => `Desbanir ${j}?`,
    descricao: 'Ele sai da blacklist, volta para a whitelist e pode entrar de novo.',
    botao: 'Unban',
  },
} as const

/** Cor do botão de confirmar: a mesma do botão que abriu o modal. */
const TOM_CONFIRMACAO = {
  tirar_whitelist: undefined,
  promover: 'positivo',
  rebaixar: undefined,
  unban: 'aviso',
} as const

export interface TelaJogadoresProps {
  dados: DadosJogadores
  aoAbrirAcao: (acao: AcaoNaLinha, jogador: string) => void
  aoAlternarWhitelist: (ligada: boolean) => void
  /** O interruptor da whitelist está esperando o backend. */
  mudandoWhitelist?: boolean
  /** Adicionar pelo campo da whitelist (sem confirmação: só acrescenta). */
  aoAdicionar: (lista: ListaEditavel, jogador: string) => void | Promise<void>
  /**
   * Mudança confirmada no modal (remover da whitelist, Promote, Demote, Unban). O modal espera a
   * promessa e mostra o erro se ela falhar.
   */
  aoConfirmarMudanca: (
    lista: ListaEditavel,
    jogador: string,
    adicionar: boolean,
  ) => void | Promise<void>
  /** Clique no nome do Histórico: abre as sessões da semana. */
  aoVerSessoes?: (jogador: string) => void
  /** Botões A, C, S e E da lista online: muda o modo de jogo pelo console. */
  aoMudarModo?: (jogador: string, modo: ModoJogo) => void
  /** Um modo de jogo está esperando o backend. */
  mudandoModo?: boolean
}

function NomeComAvatar({ nome, detalhe }: { nome: string; detalhe?: string | null }) {
  return (
    <span className="jogadores-nome">
      <PlayerAvatar nome={nome} tamanho={28} />
      <span className="jogadores-nome-texto">
        <span className="body-strong">{nome}</span>
        {detalhe && <span className="caption subtle">{detalhe}</span>}
      </span>
    </span>
  )
}

/** Tela Jogadores: online no alto; whitelist, blacklist, histórico e operadores lado a lado. */
export function TelaJogadores({
  dados,
  aoAbrirAcao,
  aoAlternarWhitelist,
  mudandoWhitelist = false,
  aoAdicionar,
  aoConfirmarMudanca,
  aoVerSessoes,
  aoMudarModo,
  mudandoModo = false,
}: TelaJogadoresProps) {
  const [confirmar, setConfirmar] = useState<Confirmacao | null>(null)
  const online = dados.online.length
  const operadores = new Set(dados.listas.ops.map((j) => j.nome))
  const porPaginaOnline = POR_PAGINA_ONLINE[useJanelaAlta() ? 'alta' : 'baixa']
  // Banidos ficam só na blacklist.
  const banidos = new Set(dados.listas.banidos.map((b) => b.nome))
  const historico = dados.historico
    .filter((h) => !banidos.has(h.nome))
    .sort((a, b) => b.minutosSemana - a.minutosSemana)

  const colunas: readonly Coluna<Jogador>[] = [
    {
      id: 'jogador',
      titulo: 'Jogador',
      largura: 'var(--jogadores-nome)',
      valor: (j) => j.nome,
      celula: (j) => <NomeComAvatar nome={j.nome} />,
    },
    {
      id: 'sessao',
      titulo: 'Sessão',
      largura: 'var(--jogadores-sessao)',
      valor: (j) => j.sessaoMin,
      celula: (j) => <span className="muted">{tempo(j.sessaoMin)}</span>,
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
    ...(aoMudarModo
      ? [
          {
            id: 'modo',
            titulo: 'Modo',
            largura: 'var(--jogadores-modo)',
            valor: () => '',
            celula: (j: Jogador) => (
              <span
                className="jogadores-acoes jogadores-modos"
                role="group"
                aria-label={`Modo de jogo de ${j.nome}`}
              >
                {MODOS_JOGO.map((m) => (
                  <Button
                    key={m.modo}
                    tamanho="sm"
                    variante="ghost"
                    className={`jogadores-modo jogadores-modo-${m.modo}`}
                    aria-label={`Modo ${m.nome} para ${j.nome}`}
                    title={m.nome}
                    desabilitado={mudandoModo}
                    onClick={() => aoMudarModo(j.nome, m.modo)}
                  >
                    {m.letra}
                  </Button>
                ))}
              </span>
            ),
          } satisfies Coluna<Jogador>,
        ]
      : []),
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

  async function concluir() {
    if (!confirmar) return
    const { tipo, jogador } = confirmar
    if (tipo === 'tirar_whitelist') await aoConfirmarMudanca('whitelist', jogador, false)
    else if (tipo === 'promover') await aoConfirmarMudanca('ops', jogador, true)
    else if (tipo === 'unban') await aoConfirmarMudanca('banidos', jogador, false)
    else await aoConfirmarMudanca('ops', jogador, false)
  }

  const texto = confirmar ? TEXTOS_CONFIRMACAO[confirmar.tipo] : null

  return (
    <div className="jogadores">
      <Card
        titulo="Online agora"
        acoes={
          <Badge tom={online > 0 ? 'success' : 'neutral'}>
            {online} {online === 1 ? 'jogador' : 'jogadores'}
          </Badge>
        }
        className={`jogadores-online jogadores-online-${porPaginaOnline}`}
      >
        <DataTable
          rotulo="Jogadores online"
          colunas={colunas}
          linhas={dados.online}
          chave={(j) => j.nome}
          porPagina={porPaginaOnline}
          vazio={
            <EmptyState
              titulo={
                dados.estado === 'online' ? 'Ninguém online agora.' : FORA_DO_AR[dados.estado]
              }
            />
          }
        />
      </Card>

      <div className="jogadores-grade">
        <CartaoLista
          titulo="Whitelist"
          acoes={
            <span className="jogadores-whitelist">
              <span className="small muted" aria-hidden="true">
                {dados.whitelistLigada ? 'Ligada' : 'Desligada'}
              </span>
              <Switch
                ligado={dados.whitelistLigada}
                aoMudar={aoAlternarWhitelist}
                rotulo="Whitelist"
                desabilitado={mudandoWhitelist}
              />
            </span>
          }
          itens={dados.listas.whitelist}
          nome={(j) => j.nome}
          porPagina={MAXIMO_LISTA}
          vazio="Ninguém na whitelist."
          motivoInativo={dados.whitelistLigada ? null : WHITELIST_DESLIGADA}
          adicionar={{
            rotuloCampo: 'Nome para a whitelist',
            rotuloBotao: 'Adicionar',
            aoEnviar: (nome) => aoAdicionar('whitelist', nome),
          }}
          linha={(j) => (
            <>
              <NomeComAvatar nome={j.nome} />
              <Button
                tamanho="sm"
                variante="ghost"
                className="kpi-danger"
                motivoDesabilitado={dados.whitelistLigada ? null : WHITELIST_DESLIGADA}
                onClick={() => setConfirmar({ tipo: 'tirar_whitelist', jogador: j.nome })}
              >
                Remover
              </Button>
            </>
          )}
        />

        <CartaoLista
          titulo="Blacklist"
          acoes={
            <Badge tom="neutral" semPonto>
              {dados.listas.banidos.length}
            </Badge>
          }
          itens={dados.listas.banidos}
          nome={(b) => b.nome}
          porPagina={MAXIMO_LISTA}
          vazio="Nenhum jogador banido."
          busca="Pesquisar na blacklist"
          linha={(b) => (
            <>
              <NomeComAvatar nome={b.nome} detalhe={b.motivo} />
              <Button
                tamanho="sm"
                variante="ghost"
                className="kpi-warning"
                onClick={() => setConfirmar({ tipo: 'unban', jogador: b.nome })}
              >
                Unban
              </Button>
            </>
          )}
        />

        <CartaoLista
          titulo="Histórico"
          acoes={<span className="small subtle">esta semana</span>}
          itens={historico}
          nome={(h) => h.nome}
          porPagina={MAXIMO_LISTA}
          vazio="Nenhuma sessão registrada ainda."
          busca="Pesquisar no histórico"
          linha={(h) => {
            const operador = operadores.has(h.nome)
            return (
              <>
                {aoVerSessoes ? (
                  <button
                    type="button"
                    className="jogadores-ver-sessoes"
                    aria-label={`Ver sessões de ${h.nome}`}
                    onClick={() => aoVerSessoes(h.nome)}
                  >
                    <NomeComAvatar nome={h.nome} detalhe={tempo(h.minutosSemana)} />
                  </button>
                ) : (
                  <NomeComAvatar nome={h.nome} detalhe={tempo(h.minutosSemana)} />
                )}
                <span
                  className="jogadores-acoes"
                  role="group"
                  aria-label={`Permissões de ${h.nome}`}
                >
                  <Button
                    tamanho="sm"
                    variante="ghost"
                    className="kpi-danger"
                    onClick={() => aoAbrirAcao('ban', h.nome)}
                  >
                    Ban
                  </Button>
                  <Button
                    tamanho="sm"
                    variante="ghost"
                    className="kpi-success"
                    motivoDesabilitado={operador ? 'Já é operador.' : null}
                    onClick={() => setConfirmar({ tipo: 'promover', jogador: h.nome })}
                  >
                    Promote
                  </Button>
                  <Button
                    tamanho="sm"
                    variante="ghost"
                    motivoDesabilitado={operador ? null : 'Não é operador.'}
                    onClick={() => setConfirmar({ tipo: 'rebaixar', jogador: h.nome })}
                  >
                    Demote
                  </Button>
                </span>
              </>
            )
          }}
        />

        <CartaoLista
          titulo="Operadores"
          acoes={
            <Badge tom="neutral" semPonto>
              {dados.listas.ops.length}
            </Badge>
          }
          itens={dados.listas.ops}
          nome={(j) => j.nome}
          porPagina={MAXIMO_OPERADORES}
          vazio="Nenhum operador."
          linha={(j) => <NomeComAvatar nome={j.nome} />}
        />
      </div>

      <ConfirmModal
        aberto={confirmar !== null}
        titulo={confirmar && texto ? texto.titulo(confirmar.jogador) : ''}
        descricao={texto?.descricao ?? ''}
        rotuloConfirmar={texto?.botao ?? ''}
        perigoso
        tom={TOM_CONFIRMACAO[confirmar?.tipo ?? 'tirar_whitelist']}
        aoConfirmar={concluir}
        aoFechar={() => setConfirmar(null)}
      />
    </div>
  )
}
