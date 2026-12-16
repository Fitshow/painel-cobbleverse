import { useState, type ReactNode } from 'react'

import type { Backup, ConfigTextile, EspacoBackups, ProgressoRestauracao } from '@/shared/api'
import {
  AcoesDaTela,
  Badge,
  Button,
  Card,
  DataTable,
  EmptyState,
  ErrorState,
  Field,
  formatarNumero,
  LineChart,
  LoadingState,
  ProgressBar,
  Select,
  Switch,
  type Coluna,
} from '@/shared/ui'

import {
  backupMaisRecente,
  formatarQuando,
  formatarTamanho,
  haQuantoTempo,
  INTERVALOS,
  lerVisao,
  nomeDoBackup,
  numerarBackups,
  opcoesManter,
  ROTULO_ORIGEM,
  salvarVisao,
  serieDeTamanhos,
  TOM_ORIGEM,
  VISOES,
} from './formato'
import { ModalApagar, ModalFazerBackup, ModalRestaurar } from './ModaisBackup'

import './backups.css'

export interface DadosBackups {
  backups: Backup[]
  espaco: EspacoBackups
  textile: ConfigTextile
}

export type SituacaoBackups =
  { tipo: 'carregando' } | { tipo: 'erro'; erro: unknown } | { tipo: 'pronto'; dados: DadosBackups }

export interface TelaBackupsProps {
  situacao: SituacaoBackups
  agora: Date
  /** Restaurar só com o servidor desligado. */
  servidorDesligado: boolean
  backupEmAndamento: boolean
  progressoRestauracao: ProgressoRestauracao | null
  aoAbrirPasta: () => void
  aoFazerBackup: (comentario: string) => Promise<void>
  aoApagar: (arquivo: string) => Promise<void>
  aoRestaurar: (arquivo: string) => Promise<void>
  aoSalvarTextile: (config: ConfigTextile) => Promise<void>
  aoTentarDeNovo?: () => void
  /** Largura fixa do gráfico (nos testes). */
  larguraGrafico?: number
}

/** A lista mostra sempre 12 backups por página. */
const BACKUPS_POR_PAGINA = 12

type Aberto =
  | { tipo: 'fazer' }
  | { tipo: 'apagar'; backup: Backup }
  | { tipo: 'restaurar'; backup: Backup }
  | null

function Indicador({
  rotulo,
  valor,
  className,
  children,
}: {
  rotulo: string
  valor: string
  className?: string
  children?: ReactNode
}) {
  return (
    <div className="card kpi" role="group" aria-label={rotulo}>
      <span className="caption muted">{rotulo}</span>
      <span className={['metric', className].filter(Boolean).join(' ')}>{valor}</span>
      {children}
    </div>
  )
}

function Indicadores({ dados, agora }: { dados: DadosBackups; agora: Date }) {
  const { backups, espaco, textile } = dados
  const ultimo = backupMaisRecente(backups)
  const { livreBytes: livre, totalBytes: total } = espaco
  const usadoDisco = livre !== null && total ? total - livre : null
  return (
    <div className="backups-kpis">
      <Indicador
        rotulo="Último backup"
        valor={ultimo ? haQuantoTempo(ultimo.criadoEm, agora) : '—'}
      >
        <span className="caption subtle">
          {ultimo
            ? `${formatarQuando(ultimo.criadoEm, agora)} · ${ROTULO_ORIGEM[ultimo.origem]}`
            : 'Nenhum ainda'}
        </span>
      </Indicador>
      <Indicador rotulo="Quantidade" valor={String(backups.length)}>
        <span className="caption subtle">O Textile mantém até {textile.manter}</span>
      </Indicador>
      <Indicador rotulo="Usado pelos backups" valor={formatarTamanho(espaco.usadoBytes)}>
        {total ? (
          <span className="caption subtle">
            {formatarNumero((espaco.usadoBytes / total) * 100)}% do disco
          </span>
        ) : null}
      </Indicador>
      <Indicador
        rotulo="Livre no disco"
        valor={formatarTamanho(livre)}
        className={espaco.poucoEspaco ? 'kpi-danger' : undefined}
      >
        <ProgressBar
          rotulo="Disco do servidor"
          valor={usadoDisco}
          max={total ?? 1}
          textoValor={`${formatarTamanho(usadoDisco)} usados de ${formatarTamanho(total)}`}
          tom={espaco.poucoEspaco ? 'danger' : 'brand'}
        />
        {espaco.poucoEspaco && (
          <span className="caption backups-alerta" role="alert">
            Menos de 10 GB livres: apague backups antigos.
          </span>
        )}
      </Indicador>
    </div>
  )
}

function Tamanhos({ backups, largura }: { backups: readonly Backup[]; largura?: number }) {
  const [visao, setVisao] = useState(lerVisao)
  const { pontos, numeros, descrever, unidade, marcas, casas, diferencaBytes } = serieDeTamanhos(
    backups,
    visao,
  )
  const emDiferenca = visao === 'diferenca'

  function trocar(valor: string) {
    const nova = VISOES.find((v) => v.valor === valor)?.valor
    if (!nova) return
    setVisao(nova)
    salvarVisao(nova)
  }

  if (pontos.length < 2) {
    return (
      <Card titulo="Tamanho dos backups" className="backups-tamanhos">
        <p className="small muted">O gráfico aparece a partir do segundo backup.</p>
      </Card>
    )
  }
  return (
    <Card
      titulo="Tamanho dos backups"
      acoes={
        <Select
          aria-label="Visão do gráfico"
          opcoes={VISOES}
          value={visao}
          onChange={(e) => trocar(e.target.value)}
        />
      }
      className="backups-tamanhos"
    >
      <p className="caption subtle">
        {emDiferenca
          ? `Em ${unidade}, comparado ao backup anterior`
          : `Em ${unidade} · varia ${formatarTamanho(diferencaBytes)}`}
      </p>
      <LineChart
        titulo={emDiferenca ? 'Diferença para o backup anterior' : 'Tamanho dos backups'}
        unidade={unidade}
        serie={pontos}
        dominioY={[marcas[0], marcas[marcas.length - 1]]}
        marcasY={marcas}
        referenciaY={emDiferenca ? 0 : undefined}
        itens={numeros}
        formatarInstante={descrever}
        formatarValor={(n) => `${emDiferenca && n > 0 ? '+' : ''}${formatarNumero(n, casas)}`}
        comPontos
        preencher
        largura={largura}
      />
    </Card>
  )
}

function Textile({
  inicial,
  aoSalvar,
}: {
  inicial: ConfigTextile
  aoSalvar: (config: ConfigTextile) => Promise<void>
}) {
  const [config, setConfig] = useState(inicial)
  const [salvando, setSalvando] = useState(false)
  const mudou = JSON.stringify(config) !== JSON.stringify(inicial)

  async function salvar() {
    setSalvando(true)
    try {
      await aoSalvar(config)
    } finally {
      setSalvando(false)
    }
  }

  return (
    <Card
      titulo="Textile Backup"
      acoes={
        <Button
          tamanho="sm"
          carregando={salvando}
          motivoDesabilitado={salvando || mudou ? null : 'Nada mudou.'}
          onClick={salvar}
        >
          Salvar configuração
        </Button>
      }
    >
      <div className="backups-cartao">
        <div className="backups-campos">
          <Field rotulo="Intervalo entre backups">
            <Select
              value={String(config.intervaloS)}
              onChange={(e) => setConfig((c) => ({ ...c, intervaloS: Number(e.target.value) }))}
              opcoes={INTERVALOS.map((i) => ({ valor: String(i.segundos), rotulo: i.rotulo }))}
            />
          </Field>
          <Field rotulo="Quantos manter">
            <Select
              value={String(config.manter)}
              onChange={(e) => setConfig((c) => ({ ...c, manter: Number(e.target.value) }))}
              opcoes={opcoesManter(inicial.manter).map((n) => ({
                valor: String(n),
                rotulo: `${n} backups`,
              }))}
            />
          </Field>
        </div>
        <div className="kv backups-interruptor">
          <span>Backup ao desligar o servidor</span>
          <Switch
            rotulo="Backup ao desligar o servidor"
            ligado={config.backupAoDesligar}
            aoMudar={(ligado) => setConfig((c) => ({ ...c, backupAoDesligar: ligado }))}
          />
        </div>
        <div className="kv backups-interruptor">
          <span>Pular se ninguém jogou desde o último</span>
          <Switch
            rotulo="Pular se ninguém jogou desde o último"
            ligado={config.pularSemJogadores}
            aoMudar={(ligado) => setConfig((c) => ({ ...c, pularSemJogadores: ligado }))}
          />
        </div>
      </div>
    </Card>
  )
}

function Lista({
  dados,
  agora,
  servidorDesligado,
  aoAbrir,
}: {
  dados: DadosBackups
  agora: Date
  servidorDesligado: boolean
  aoAbrir: (aberto: Aberto) => void
}) {
  const numeros = numerarBackups(dados.backups)
  const colunas: readonly Coluna<Backup>[] = [
    {
      id: 'numero',
      titulo: 'Nº',
      largura: 'var(--backups-numero)',
      valor: (b) => numeros.get(b.arquivo) ?? 0,
      celula: (b) => <span className="muted">{numeros.get(b.arquivo)}</span>,
    },
    {
      id: 'quando',
      titulo: 'Data e hora',
      largura: 'var(--backups-quando)',
      valor: (b) => b.criadoEm,
      celula: (b) => <span className="body-strong">{formatarQuando(b.criadoEm, agora)}</span>,
      ordenavel: true,
    },
    {
      id: 'nome',
      titulo: 'Nome',
      valor: (b) => nomeDoBackup(b),
      celula: (b) => (
        <span className="muted" title={nomeDoBackup(b)}>
          {nomeDoBackup(b)}
        </span>
      ),
    },
    {
      id: 'origem',
      titulo: 'Origem',
      largura: 'var(--backups-origem)',
      valor: (b) => ROTULO_ORIGEM[b.origem],
      celula: (b) => (
        <Badge tom={TOM_ORIGEM[b.origem]} semPonto>
          {ROTULO_ORIGEM[b.origem]}
        </Badge>
      ),
    },
    {
      id: 'tamanho',
      titulo: 'Tamanho',
      largura: 'var(--backups-tamanho)',
      valor: (b) => b.tamanhoBytes,
      celula: (b) => <span className="muted">{formatarTamanho(b.tamanhoBytes)}</span>,
      ordenavel: true,
    },
    {
      id: 'acoes',
      titulo: 'Ações',
      largura: 'var(--backups-acoes)',
      alinhar: 'fim',
      valor: () => '',
      celula: (b) => (
        <span className="backups-acoes" role="group" aria-label={`Ações para ${nomeDoBackup(b)}`}>
          <Button
            tamanho="sm"
            variante="ghost"
            motivoDesabilitado={
              !b.arquivo.endsWith('.zip')
                ? 'Só backups .zip podem ser restaurados pelo painel.'
                : servidorDesligado
                  ? null
                  : 'Restaurar exige o servidor desligado.'
            }
            onClick={() => aoAbrir({ tipo: 'restaurar', backup: b })}
          >
            Restaurar
          </Button>
          <Button
            tamanho="sm"
            variante="ghost"
            className="kpi-danger"
            onClick={() => aoAbrir({ tipo: 'apagar', backup: b })}
          >
            Apagar
          </Button>
        </span>
      ),
    },
  ]
  return (
    <Card
      titulo={`Backups salvos (${dados.backups.length})`}
      acoes={<span className="caption subtle">Mais recente primeiro</span>}
      className="backups-lista"
    >
      <DataTable
        rotulo="Backups salvos"
        colunas={colunas}
        linhas={dados.backups}
        chave={(b) => b.arquivo}
        ordemInicial={{ coluna: 'quando', direcao: 'desc' }}
        porPagina={BACKUPS_POR_PAGINA}
        vazio={
          <EmptyState
            titulo="Nenhum backup ainda"
            mensagem="O Textile Backup faz o primeiro no próximo intervalo, ou use Fazer backup agora."
          />
        }
      />
    </Card>
  )
}

/** Tela Backups: lista, espaço em disco, configuração do Textile, restaurar e apagar. */
export function TelaBackups({
  situacao,
  agora,
  servidorDesligado,
  backupEmAndamento,
  progressoRestauracao,
  aoAbrirPasta,
  aoFazerBackup,
  aoApagar,
  aoRestaurar,
  aoSalvarTextile,
  aoTentarDeNovo,
  larguraGrafico,
}: TelaBackupsProps) {
  const [aberto, setAberto] = useState<Aberto>(null)
  const fechar = () => setAberto(null)

  return (
    <div className="backups tela-compacta tela-arejada">
      <AcoesDaTela>
        <Button variante="ghost" onClick={aoAbrirPasta}>
          Abrir pasta
        </Button>
        <Button
          variante="primary"
          carregando={backupEmAndamento}
          onClick={() => setAberto({ tipo: 'fazer' })}
        >
          {backupEmAndamento ? 'Fazendo backup…' : 'Fazer backup agora'}
        </Button>
      </AcoesDaTela>
      {situacao.tipo === 'carregando' && <LoadingState rotulo="Carregando os backups" />}
      {situacao.tipo === 'erro' && (
        <ErrorState
          erro={situacao.erro}
          titulo="Não foi possível ler os backups"
          aoTentarDeNovo={aoTentarDeNovo}
        />
      )}
      {situacao.tipo === 'pronto' && <Indicadores dados={situacao.dados} agora={agora} />}
      {situacao.tipo === 'pronto' && (
        <div className="backups-conteudo">
          <Lista
            dados={situacao.dados}
            agora={agora}
            servidorDesligado={servidorDesligado}
            aoAbrir={setAberto}
          />
          <div className="backups-lateral">
            <Tamanhos backups={situacao.dados.backups} largura={larguraGrafico} />
            <Textile
              key={JSON.stringify(situacao.dados.textile)}
              inicial={situacao.dados.textile}
              aoSalvar={aoSalvarTextile}
            />
            <Card titulo="Restaurar um backup" className="backups-aviso-restaurar">
              <p className="small muted">
                Desligue o servidor primeiro. O mundo atual é guardado como{' '}
                <span className="code">
                  backups/mundos-antigos/antes-de-restaurar/world_antes_restaurar_&lt;data&gt;
                </span>{' '}
                antes da troca.
              </p>
            </Card>
          </div>
        </div>
      )}
      {aberto?.tipo === 'fazer' && (
        <ModalFazerBackup aoConfirmar={aoFazerBackup} aoFechar={fechar} />
      )}
      {aberto?.tipo === 'apagar' && (
        <ModalApagar
          backup={aberto.backup}
          agora={agora}
          aoConfirmar={() => aoApagar(aberto.backup.arquivo)}
          aoFechar={fechar}
        />
      )}
      {aberto?.tipo === 'restaurar' && (
        <ModalRestaurar
          backup={aberto.backup}
          agora={agora}
          progresso={progressoRestauracao}
          aoConfirmar={() => aoRestaurar(aberto.backup.arquivo)}
          aoFechar={fechar}
        />
      )}
    </div>
  )
}
