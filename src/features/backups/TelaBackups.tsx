import { useState } from 'react'

import type { Backup, ConfigTextile, EspacoBackups, ProgressoRestauracao } from '@/shared/api'
import {
  Badge,
  Button,
  Card,
  DataTable,
  EmptyState,
  ErrorState,
  Field,
  LoadingState,
  ProgressBar,
  Select,
  Switch,
  type Coluna,
} from '@/shared/ui'

import {
  formatarQuando,
  formatarTamanho,
  INTERVALOS,
  nomeDoBackup,
  opcoesManter,
  ROTULO_ORIGEM,
  TOM_ORIGEM,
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
}

type Aberto =
  | { tipo: 'fazer' }
  | { tipo: 'apagar'; backup: Backup }
  | { tipo: 'restaurar'; backup: Backup }
  | null

function Espaco({ espaco }: { espaco: EspacoBackups }) {
  const { livreBytes: livre, totalBytes: total } = espaco
  const usadoDisco = livre !== null && total ? total - livre : null
  return (
    <Card titulo="Espaço em disco">
      <div className="backups-cartao">
        <ProgressBar
          rotulo="Disco do servidor"
          valor={usadoDisco}
          max={total ?? 1}
          textoValor={`${formatarTamanho(usadoDisco)} usados de ${formatarTamanho(total)}`}
          tom={espaco.poucoEspaco ? 'danger' : 'brand'}
        />
        <div className="kv">
          <span>Livre no disco</span>
          <span className="body-strong">{formatarTamanho(livre)}</span>
        </div>
        <div className="kv">
          <span>Usado pelos backups</span>
          <span className="body-strong">{formatarTamanho(espaco.usadoBytes)}</span>
        </div>
        {espaco.poucoEspaco ? (
          <p className="caption backups-alerta" role="alert">
            Menos de 10 GB livres: apague backups antigos ou libere espaço no disco.
          </p>
        ) : (
          <p className="caption subtle">Alerta quando o disco tiver menos de 10 GB livres.</p>
        )}
      </div>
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
    <Card titulo="Textile Backup">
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
        <div>
          <Button
            carregando={salvando}
            motivoDesabilitado={salvando || mudou ? null : 'Nada mudou.'}
            onClick={salvar}
          >
            Salvar configuração
          </Button>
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
  const colunas: readonly Coluna<Backup>[] = [
    {
      id: 'quando',
      titulo: 'Data e hora',
      largura: '8rem',
      valor: (b) => b.criadoEm,
      celula: (b) => <span className="body-strong">{formatarQuando(b.criadoEm, agora)}</span>,
      ordenavel: true,
    },
    {
      id: 'nome',
      titulo: 'Nome',
      valor: (b) => nomeDoBackup(b),
      celula: (b) => <span className="muted">{nomeDoBackup(b)}</span>,
    },
    {
      id: 'origem',
      titulo: 'Origem',
      largura: '8rem',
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
      largura: '6rem',
      valor: (b) => b.tamanhoBytes,
      celula: (b) => <span className="muted">{formatarTamanho(b.tamanhoBytes)}</span>,
      ordenavel: true,
    },
    {
      id: 'acoes',
      titulo: 'Ações',
      largura: '12.75rem',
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
}: TelaBackupsProps) {
  const [aberto, setAberto] = useState<Aberto>(null)
  const fechar = () => setAberto(null)

  return (
    <div className="backups">
      <div className="backups-barra">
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
      </div>
      {situacao.tipo === 'carregando' && <LoadingState rotulo="Carregando os backups" />}
      {situacao.tipo === 'erro' && (
        <ErrorState
          erro={situacao.erro}
          titulo="Não foi possível ler os backups"
          aoTentarDeNovo={aoTentarDeNovo}
        />
      )}
      {situacao.tipo === 'pronto' && (
        <div className="backups-conteudo">
          <Lista
            dados={situacao.dados}
            agora={agora}
            servidorDesligado={servidorDesligado}
            aoAbrir={setAberto}
          />
          <div className="backups-lateral">
            <Espaco espaco={situacao.dados.espaco} />
            <Textile
              key={JSON.stringify(situacao.dados.textile)}
              inicial={situacao.dados.textile}
              aoSalvar={aoSalvarTextile}
            />
            <Card titulo="Restaurar um backup" className="backups-aviso-restaurar">
              <p className="small muted">
                Desligue o servidor primeiro. O mundo atual é guardado como{' '}
                <span className="code">world_antes_restaurar_&lt;data&gt;</span> antes da troca.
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
