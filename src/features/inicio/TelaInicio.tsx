import { useId, useMemo, useState } from 'react'
import { Link } from 'react-router'

import type { EstadoServidor, Jogador } from '@/shared/api'
import {
  AcoesDaTela,
  Badge,
  Button,
  Card,
  DataTable,
  EmptyState,
  FAIXAS_TPS,
  formatarNumero,
  Input,
  KpiCard,
  PlayerAvatar,
  ProgressBar,
  Select,
  type Coluna,
  type TomBadge,
} from '@/shared/ui'

import {
  DIMENSOES,
  filtrarJogadores,
  formatarGb,
  formatarSessao,
  ORDENS,
  PING_ALTO_MS,
  type FiltroDimensao,
  type Ordem,
} from './filtros'
import type { DadosInicio } from './tipos'
import './inicio.css'

const TOM_DIMENSAO: Record<NonNullable<Jogador['dimensao']>, TomBadge> = {
  Overworld: 'success',
  Nether: 'danger',
  End: 'brand',
}

const COLUNAS: readonly Coluna<Jogador>[] = [
  {
    id: 'jogador',
    titulo: 'Jogador',
    largura: '11rem',
    valor: (j) => j.nome,
    celula: (j) => (
      <span className="inicio-jogador">
        <PlayerAvatar nome={j.nome} tamanho={24} />
        <span className="body-strong">{j.nome}</span>
      </span>
    ),
  },
  {
    id: 'sessao',
    titulo: 'Sessão',
    largura: '7rem',
    valor: (j) => j.sessaoMin,
    celula: (j) => <span className="muted">{formatarSessao(j.sessaoMin)}</span>,
  },
  {
    id: 'dimensao',
    titulo: 'Dimensão',
    largura: '9.5rem',
    valor: (j) => j.dimensao ?? '',
    celula: (j) =>
      j.dimensao ? (
        <Badge tom={TOM_DIMENSAO[j.dimensao] ?? 'neutral'}>{j.dimensao}</Badge>
      ) : (
        <span className="muted">—</span>
      ),
  },
  {
    id: 'time',
    titulo: 'Time Pokémon',
    valor: (j) => j.time?.quantidade ?? 0,
    celula: (j) => (
      <span className="muted">
        {j.time ? [j.time.quantidade, j.time.destaque].filter((p) => p !== null).join(' · ') : '—'}
      </span>
    ),
  },
  {
    id: 'ping',
    titulo: 'Ping',
    largura: '5rem',
    valor: (j) => j.pingMs ?? -1,
    alinhar: 'fim',
    celula: (j) =>
      j.pingMs === null ? (
        <span className="muted">—</span>
      ) : (
        <span className={j.pingMs > PING_ALTO_MS ? 'kpi-warning' : 'muted'}>{j.pingMs} ms</span>
      ),
  },
]

/** Lista vazia com o servidor fora do Online. */
const FORA_DO_AR: Record<Exclude<EstadoServidor, 'online'>, string> = {
  desligado: 'O servidor está desligado.',
  travou: 'O servidor travou e está desligado.',
  iniciando: 'O servidor está iniciando.',
  parando: 'O servidor está parando.',
}

const ROTULO_ORIGEM = {
  automatico: 'automático',
  manual: 'manual',
  antes_reset: 'antes do reset',
  ao_desligar: 'ao desligar',
}

function horaCurta(iso: string): string {
  const data = new Date(iso)
  return Number.isNaN(data.getTime())
    ? '—'
    : data.toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' })
}

export interface TelaInicioProps {
  dados: DadosInicio
  aoFazerBackup?: () => void
  /** Um backup pedido pelo painel ainda está rodando. */
  backupEmAndamento?: boolean
  /** Motivo do botão Fazer backup agora estar desabilitado. */
  motivoBackup?: string | null
}

/** Tela Início: versões, KPIs, jogadores online com filtros, último backup, agenda e histórico. */
export function TelaInicio({
  dados,
  aoFazerBackup,
  backupEmAndamento = false,
  motivoBackup = null,
}: TelaInicioProps) {
  const [busca, setBusca] = useState('')
  const [dimensao, setDimensao] = useState<FiltroDimensao>('todas')
  const [ordem, setOrdem] = useState<Ordem>('tempo')
  const idBusca = useId()
  const idOrdem = useId()
  const visiveis = useMemo(
    () => filtrarJogadores(dados.jogadores, busca, dimensao, ordem),
    [dados.jogadores, busca, dimensao, ordem],
  )
  const memoria = dados.memoria
  const usoMemoria =
    memoria && memoria.maximaBytes > 0 ? memoria.usadaBytes / memoria.maximaBytes : null

  return (
    <div className="inicio tela-compacta tela-arejada">
      <AcoesDaTela>
        <span className="small muted">{dados.versoes}</span>
        <Button
          variante="primary"
          motivoDesabilitado={motivoBackup}
          carregando={backupEmAndamento}
          onClick={aoFazerBackup}
        >
          {backupEmAndamento ? 'Fazendo backup…' : 'Fazer backup agora'}
        </Button>
      </AcoesDaTela>

      <div className="inicio-kpis">
        <KpiCard
          rotulo="Jogadores online"
          valor={dados.jogadores.length}
          unidade={`/ ${dados.maximoJogadores}`}
          formatar={(n) => String(n)}
          nota={dados.picoHoje === null ? undefined : `Pico hoje: ${dados.picoHoje}`}
        />
        <KpiCard
          rotulo="TPS"
          valor={dados.tps}
          faixas={FAIXAS_TPS}
          nota={
            dados.msptMs === null
              ? 'MSPT —'
              : `MSPT ${formatarNumero(dados.msptMs)} ms · meta abaixo de 50`
          }
        />
        <div className="card kpi" role="group" aria-label="Memória">
          <span className="caption muted">Memória</span>
          <span className="metric">
            {memoria
              ? `${formatarGb(memoria.usadaBytes)} / ${formatarGb(memoria.maximaBytes)} GB`
              : '—'}
          </span>
          <ProgressBar
            valor={usoMemoria === null ? null : Math.round(usoMemoria * 100)}
            rotulo="Memória em uso"
            textoValor={
              usoMemoria === null
                ? 'sem dados'
                : `${Math.round(usoMemoria * 100)}% da memória em uso`
            }
          />
        </div>
        <KpiCard
          rotulo="Disco D: livre"
          valor={dados.disco ? dados.disco.livreBytes / 1024 ** 3 : null}
          unidade="GB"
          formatar={(n) => formatarGb(n * 1024 ** 3)}
          nota={dados.disco ? `Backups usam ${formatarGb(dados.disco.backupsBytes)} GB` : undefined}
        />
      </div>

      <div className="inicio-corpo">
        <Card
          className="inicio-jogadores"
          titulo={
            <>
              Jogadores online{' '}
              <span className="muted">
                · {dados.jogadores.length} de {dados.maximoJogadores}
              </span>
            </>
          }
          acoes={
            <Link className="btn btn-ghost btn-sm" to="/jogadores">
              Gerenciar
            </Link>
          }
        >
          <div className="inicio-filtros">
            <label htmlFor={idBusca} className="visually-hidden">
              Buscar jogador
            </label>
            <Input
              id={idBusca}
              placeholder="Buscar jogador…"
              value={busca}
              maxLength={16}
              onChange={(e) => setBusca(e.target.value)}
            />
            <span className="caption muted">Dimensão</span>
            <div className="inicio-dimensoes" role="group" aria-label="Dimensão">
              {DIMENSOES.map((d) => (
                <Button
                  key={d.valor}
                  tamanho="sm"
                  variante={dimensao === d.valor ? 'primary' : 'secondary'}
                  aria-pressed={dimensao === d.valor}
                  onClick={() => setDimensao(d.valor)}
                >
                  {d.rotulo}
                </Button>
              ))}
            </div>
            <div className="inicio-ordem">
              <label htmlFor={idOrdem} className="caption muted">
                Ordenar por
              </label>
              <Select
                id={idOrdem}
                opcoes={ORDENS}
                value={ordem}
                onChange={(e) => setOrdem(e.target.value as Ordem)}
              />
            </div>
          </div>
          <DataTable
            rotulo="Jogadores online"
            colunas={COLUNAS}
            linhas={visiveis}
            chave={(j) => j.nome}
            vazio={
              <EmptyState
                titulo={
                  dados.estado !== 'online'
                    ? FORA_DO_AR[dados.estado]
                    : dados.jogadores.length === 0
                      ? 'Ninguém online agora.'
                      : 'Nenhum jogador com esse filtro agora.'
                }
              />
            }
          />
        </Card>

        <div className="inicio-lateral">
          <Card
            titulo="Último backup"
            acoes={dados.ultimoBackup ? <Badge tom="success">Concluído</Badge> : undefined}
          >
            {dados.ultimoBackup ? (
              <>
                <p className="body-strong">
                  {horaCurta(dados.ultimoBackup.quando)} ·{' '}
                  {ROTULO_ORIGEM[dados.ultimoBackup.origem]}
                </p>
                <p className="small muted">{formatarGb(dados.ultimoBackup.tamanhoBytes)} GB</p>
              </>
            ) : (
              <p className="muted">Nenhum backup ainda.</p>
            )}
          </Card>
          <Card
            titulo="Próximos agendamentos"
            acoes={
              <Link className="btn btn-ghost btn-sm" to="/agendamentos">
                Editar
              </Link>
            }
          >
            {dados.agendamentos.length === 0 ? (
              <p className="muted">Nada agendado.</p>
            ) : (
              dados.agendamentos.map((a) => (
                <div className="kv" key={a.nome}>
                  <span>{a.nome}</span>
                  <span className="muted">{a.daquiA}</span>
                </div>
              ))
            )}
          </Card>
          <Card titulo="Histórico de ações" className="inicio-historico">
            {dados.historico.length === 0 ? (
              <p className="muted">Nenhuma ação ainda.</p>
            ) : (
              dados.historico.map((a, i) => (
                <div className="kv" key={`${a.quando}-${i}`}>
                  <span className="inicio-acao" title={a.acao}>
                    {a.acao}
                  </span>
                  <span className="caption subtle">{horaCurta(a.quando)}</span>
                </div>
              ))
            )}
          </Card>
        </div>
      </div>
    </div>
  )
}
