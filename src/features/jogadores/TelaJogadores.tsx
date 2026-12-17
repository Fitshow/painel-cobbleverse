import { useState } from 'react'

import type { Jogador } from '@/shared/api'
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
import type { AcaoNaLinha, DadosJogadores, ListaEditavel } from './tipos'
import './jogadores.css'

/** Linhas por página: a tabela online tem 5; whitelist e histórico, 3 (mais o campo de cima, que
 * ocupa uma linha); operadores, 4, para os três cartões terem a mesma altura. A tela cabe sem rolar. */
const POR_PAGINA_ONLINE = 5
const POR_PAGINA_LISTA = 3
const POR_PAGINA_OPERADORES = 4
const WHITELIST_DESLIGADA = 'Ligue a whitelist para mudar a lista.'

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
} as const

export interface TelaJogadoresProps {
  dados: DadosJogadores
  aoAbrirAcao: (acao: AcaoNaLinha, jogador: string) => void
  aoAlternarWhitelist: (ligada: boolean) => void
  aoAdicionar: (lista: ListaEditavel, jogador: string) => void
  aoRemover: (lista: ListaEditavel, jogador: string) => void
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

/** Linha do histórico: os banidos entram também, mesmo sem tempo jogado na semana. */
interface LinhaHistorico {
  nome: string
  minutosSemana: number
  /** `undefined` quando não está banido; `null` quando está, sem motivo. */
  motivoBan?: string | null
}

function detalheHistorico(h: LinhaHistorico): string {
  if (h.motivoBan === undefined) return tempo(h.minutosSemana)
  return h.motivoBan ? `Banido · ${h.motivoBan}` : 'Banido'
}

/** Tela Jogadores: online no alto; whitelist, histórico e operadores lado a lado. */
export function TelaJogadores({
  dados,
  aoAbrirAcao,
  aoAlternarWhitelist,
  aoAdicionar,
  aoRemover,
}: TelaJogadoresProps) {
  const [confirmar, setConfirmar] = useState<Confirmacao | null>(null)
  const online = dados.online.length
  const operadores = new Set(dados.listas.ops.map((j) => j.nome))
  const motivoBan = new Map(dados.listas.banidos.map((b) => [b.nome, b.motivo]))
  const semHistorico = dados.listas.banidos
    .filter((b) => !dados.historico.some((h) => h.nome === b.nome))
    .map((b) => ({ nome: b.nome, minutosSemana: 0 }))
  const historico: LinhaHistorico[] = [...dados.historico, ...semHistorico]
    .sort((a, b) => b.minutosSemana - a.minutosSemana)
    .map((h) => (motivoBan.has(h.nome) ? { ...h, motivoBan: motivoBan.get(h.nome) } : h))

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

  function concluir() {
    if (!confirmar) return
    if (confirmar.tipo === 'tirar_whitelist') aoRemover('whitelist', confirmar.jogador)
    else if (confirmar.tipo === 'promover') aoAdicionar('ops', confirmar.jogador)
    else aoRemover('ops', confirmar.jogador)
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
        className="jogadores-online"
      >
        <DataTable
          rotulo="Jogadores online"
          colunas={colunas}
          linhas={dados.online}
          chave={(j) => j.nome}
          porPagina={POR_PAGINA_ONLINE}
          vazio={<EmptyState titulo="Ninguém online agora." />}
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
              />
            </span>
          }
          itens={dados.listas.whitelist}
          nome={(j) => j.nome}
          porPagina={POR_PAGINA_LISTA}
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
          titulo="Histórico"
          acoes={<span className="small subtle">esta semana</span>}
          itens={historico}
          nome={(h) => h.nome}
          porPagina={POR_PAGINA_LISTA}
          vazio="Nenhuma sessão registrada ainda."
          busca="Pesquisar no histórico"
          linha={(h) => {
            const operador = operadores.has(h.nome)
            return (
              <>
                <NomeComAvatar nome={h.nome} detalhe={detalheHistorico(h)} />
                <span
                  className="jogadores-acoes"
                  role="group"
                  aria-label={`Permissões de ${h.nome}`}
                >
                  {h.motivoBan !== undefined ? (
                    <Button
                      tamanho="sm"
                      variante="ghost"
                      className="kpi-warning"
                      onClick={() => aoRemover('banidos', h.nome)}
                    >
                      Unban
                    </Button>
                  ) : (
                    <>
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
                    </>
                  )}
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
          porPagina={POR_PAGINA_OPERADORES}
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
        positivo={confirmar?.tipo === 'promover'}
        aoConfirmar={concluir}
        aoFechar={() => setConfirmar(null)}
      />
    </div>
  )
}
