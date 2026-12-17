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
  ProgressBar,
  Switch,
  type Coluna,
} from '@/shared/ui'

import { CartaoLista } from './CartaoLista'
import type { AcaoNaLinha, DadosJogadores, ListaEditavel } from './tipos'
import './jogadores.css'

/** Jogadores por página no online, na whitelist e no histórico. */
const JOGADORES_POR_PAGINA = 5
/** OPs e banidos dividem uma coluna; cada cartão mostra menos linhas. */
const POR_PAGINA_PEQUENA = 3

function tempo(min: number): string {
  const h = Math.floor(min / 60)
  const m = min % 60
  return h > 0 ? `${h} h ${String(m).padStart(2, '0')} min` : `${m} min`
}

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

/** Tela Jogadores: online no alto; whitelist, histórico, OPs e banidos lado a lado. */
export function TelaJogadores({
  dados,
  aoAbrirAcao,
  aoAlternarWhitelist,
  aoAdicionar,
  aoRemover,
}: TelaJogadoresProps) {
  const [remover, setRemover] = useState<{ lista: ListaEditavel; jogador: string } | null>(null)
  const [formAberto, setFormAberto] = useState({ ops: false, banidos: false })
  const maisTempo = Math.max(1, ...dados.historico.map((h) => h.minutosSemana))
  const online = dados.online.length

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

  /** Contagem e o botão que mostra o campo de nome, nos cartões OPs e Banidos. */
  function acoesPequenas(lista: 'ops' | 'banidos', total: number, rotulo: string) {
    const aberto = formAberto[lista]
    return (
      <>
        <Badge tom="neutral" semPonto>
          {total}
        </Badge>
        <Button
          tamanho="sm"
          variante="ghost"
          aria-expanded={aberto}
          onClick={() => setFormAberto((f) => ({ ...f, [lista]: !f[lista] }))}
        >
          {aberto ? 'Fechar' : rotulo}
        </Button>
      </>
    )
  }

  function botaoRemover(lista: ListaEditavel, nome: string) {
    if (lista === 'banidos') {
      return (
        <Button tamanho="sm" variante="ghost" onClick={() => aoRemover('banidos', nome)}>
          Desbanir
        </Button>
      )
    }
    return (
      <Button
        tamanho="sm"
        variante="ghost"
        className="kpi-danger"
        onClick={() => setRemover({ lista, jogador: nome })}
      >
        {lista === 'ops' ? 'Tirar OP' : 'Remover'}
      </Button>
    )
  }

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
          porPagina={JOGADORES_POR_PAGINA}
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
          chave={(j) => j.nome}
          porPagina={JOGADORES_POR_PAGINA}
          vazio="Ninguém na whitelist."
          adicionar={{
            rotuloCampo: 'Nome para a whitelist',
            rotuloBotao: 'Adicionar',
            aoEnviar: (nome) => aoAdicionar('whitelist', nome),
          }}
          linha={(j) => (
            <>
              <NomeComAvatar nome={j.nome} />
              {botaoRemover('whitelist', j.nome)}
            </>
          )}
        />

        <CartaoLista
          titulo="Histórico"
          acoes={<span className="small subtle">esta semana</span>}
          itens={dados.historico}
          chave={(h) => h.nome}
          porPagina={JOGADORES_POR_PAGINA}
          vazio="Nenhuma sessão registrada ainda."
          className="jogadores-historico"
          linha={(h) => (
            <>
              <PlayerAvatar nome={h.nome} tamanho={28} />
              <span className="jogadores-tempo">
                <span className="jogadores-tempo-topo">
                  <span className="body-strong">{h.nome}</span>
                  <span className="small muted">{tempo(h.minutosSemana)}</span>
                </span>
                <ProgressBar
                  valor={h.minutosSemana}
                  max={maisTempo}
                  rotulo={`Tempo de ${h.nome} esta semana`}
                  textoValor={tempo(h.minutosSemana)}
                />
              </span>
              <Button
                tamanho="sm"
                variante="ghost"
                motivoDesabilitado="As sessões chegam com o histórico de sessões."
              >
                Sessões
              </Button>
            </>
          )}
        />

        <div className="jogadores-coluna">
          <CartaoLista
            titulo="OPs"
            acoes={acoesPequenas('ops', dados.listas.ops.length, 'Adicionar')}
            itens={dados.listas.ops}
            chave={(j) => j.nome}
            porPagina={POR_PAGINA_PEQUENA}
            vazio="Nenhum OP. O servidor roda sem administradores no jogo; use o console do painel."
            adicionar={
              formAberto.ops
                ? {
                    rotuloCampo: 'Nome para OP',
                    rotuloBotao: 'Adicionar',
                    aoEnviar: (nome) => aoAdicionar('ops', nome),
                  }
                : undefined
            }
            linha={(j) => (
              <>
                <NomeComAvatar nome={j.nome} />
                {botaoRemover('ops', j.nome)}
              </>
            )}
          />
          <CartaoLista
            titulo="Banidos"
            acoes={acoesPequenas('banidos', dados.listas.banidos.length, 'Banir')}
            itens={dados.listas.banidos}
            chave={(b) => b.nome}
            porPagina={POR_PAGINA_PEQUENA}
            vazio="Nenhum jogador banido."
            adicionar={
              formAberto.banidos
                ? {
                    rotuloCampo: 'Nome para banir',
                    rotuloBotao: 'Banir',
                    aoEnviar: (nome) => aoAbrirAcao('ban', nome),
                  }
                : undefined
            }
            linha={(b) => (
              <>
                <NomeComAvatar nome={b.nome} detalhe={b.motivo} />
                {botaoRemover('banidos', b.nome)}
              </>
            )}
          />
        </div>
      </div>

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
