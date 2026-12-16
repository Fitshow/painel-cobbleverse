import type { EstadoRelatorioSpark, PontoMetricas, SerieMetricas } from '@/shared/api'
import {
  AcoesDaTela,
  Button,
  Card,
  ErrorState,
  FAIXAS_MSPT,
  FAIXAS_TPS,
  faixasDosLimites,
  formatarNumero,
  KpiCard,
  LineChart,
  LoadingState,
  ServerOffline,
} from '@/shared/ui'

import { bytesParaGb, cpuDoPc, marcadoresDe, PERIODOS, pontosDe, type PeriodoTela } from './dados'
import { RelatorioSpark } from './RelatorioSpark'

import './desempenho.css'

export interface DadosDesempenho {
  atual: PontoMetricas | null
  serie: SerieMetricas
  /** Memória máxima do Java (configuração do painel). */
  memoriaMaximaBytes: number | null
  /** Núcleos do processador deste PC. */
  nucleos: number
}

export type SituacaoDesempenho =
  | { tipo: 'carregando' }
  | { tipo: 'desligado' }
  | { tipo: 'erro'; erro: unknown }
  | { tipo: 'pronto'; dados: DadosDesempenho }

export interface TelaDesempenhoProps {
  situacao: SituacaoDesempenho
  periodo: PeriodoTela
  aoMudarPeriodo: (periodo: PeriodoTela) => void
  relatorio: EstadoRelatorioSpark
  /** Segundos que faltam no relatório em andamento. */
  faltam: number | null
  aoGerarRelatorio: () => void
  aoAbrirRelatorio: () => void
  aoIniciar?: () => void
  aoTentarDeNovo?: () => void
  /** Largura fixa dos gráficos (nos testes). */
  larguraGraficos?: number
}

/** TPS abaixo de 10 ainda aparece: o eixo cresce para caber o dado. */
const DOMINIO_TPS: [number, number] = [10, 20]
const SEM_COLETA = 'Ainda não coletado'

function inteiro(n: number): string {
  return formatarNumero(n, 0)
}

function Graficos({ dados, largura }: { dados: DadosDesempenho; largura?: number }) {
  const { serie } = dados
  const marcadores = marcadoresDe(serie)
  const memoriaMaxGb = bytesParaGb(dados.memoriaMaximaBytes)
  const dominioMemoria: [number, number] | undefined = memoriaMaxGb
    ? [0, Math.ceil(memoriaMaxGb)]
    : undefined
  return (
    <div className="desempenho-graficos">
      <Card
        titulo="TPS"
        acoes={
          <span className="caption subtle">
            Faixa verde = 19 a 20 (bom) · amarelo 15–19 · vermelho abaixo de 15
          </span>
        }
      >
        <LineChart
          titulo="TPS"
          serie={pontosDe(serie, (p) => p.tps)}
          faixas={faixasDosLimites(FAIXAS_TPS, DOMINIO_TPS)}
          dominioY={DOMINIO_TPS}
          marcadores={marcadores}
          largura={largura}
          preencher
        />
      </Card>
      <Card
        titulo="Memória (GB)"
        acoes={
          memoriaMaxGb ? (
            <span className="caption subtle">Limite {formatarNumero(memoriaMaxGb)} GB</span>
          ) : undefined
        }
      >
        <LineChart
          titulo="Memória"
          unidade="GB"
          serie={pontosDe(serie, (p) => bytesParaGb(p.memoriaBytes))}
          dominioY={dominioMemoria}
          marcadores={marcadores}
          largura={largura}
          preencher
        />
      </Card>
      <Card
        titulo="CPU do processo Java (%)"
        acoes={<span className="caption subtle">Percentual do processador inteiro</span>}
      >
        <LineChart
          titulo="CPU do processo Java"
          unidade="%"
          serie={pontosDe(serie, (p) => cpuDoPc(p.cpu, dados.nucleos))}
          dominioY={[0, 100]}
          formatarValor={inteiro}
          marcadores={marcadores}
          largura={largura}
          preencher
        />
      </Card>
    </div>
  )
}

function Indicadores({ dados }: { dados: DadosDesempenho }) {
  const atual = dados.atual
  const memoria = bytesParaGb(atual?.memoriaBytes ?? null)
  const maxima = bytesParaGb(dados.memoriaMaximaBytes)
  const notaMemoria =
    maxima && memoria !== null
      ? `de ${formatarNumero(maxima)} GB (${inteiro((memoria / maxima) * 100)}%)`
      : maxima
        ? `de ${formatarNumero(maxima)} GB`
        : undefined
  return (
    <div className="desempenho-kpis">
      <KpiCard rotulo="TPS" valor={atual?.tps} faixas={FAIXAS_TPS} nota="meta 20" />
      <KpiCard
        rotulo="MSPT"
        valor={atual?.mspt}
        unidade="ms"
        formatar={inteiro}
        faixas={FAIXAS_MSPT}
        nota="meta abaixo de 50 ms"
      />
      <KpiCard rotulo="Memória" valor={memoria} unidade="GB" nota={notaMemoria} />
      <KpiCard
        rotulo="CPU (Java)"
        valor={cpuDoPc(atual?.cpu ?? null, dados.nucleos)}
        unidade="%"
        formatar={inteiro}
        nota={`${dados.nucleos} ${dados.nucleos === 1 ? 'núcleo' : 'núcleos'}`}
      />
      <KpiCard rotulo="Entidades" valor={null} nota={SEM_COLETA} />
      <KpiCard rotulo="Chunks carregados" valor={null} nota={SEM_COLETA} />
    </div>
  )
}

/** Tela Desempenho: indicadores, período, gráficos de TPS, memória e CPU e o relatório do Spark. */
export function TelaDesempenho({
  situacao,
  periodo,
  aoMudarPeriodo,
  relatorio,
  faltam,
  aoGerarRelatorio,
  aoAbrirRelatorio,
  aoIniciar,
  aoTentarDeNovo,
  larguraGraficos,
}: TelaDesempenhoProps) {
  return (
    <div className="desempenho tela-compacta">
      <div className="desempenho-barra">
        <div className="desempenho-periodos" role="group" aria-label="Período dos gráficos">
          {PERIODOS.map((p) => (
            <Button
              key={p.valor}
              tamanho="sm"
              variante={p.valor === periodo ? 'primary' : 'secondary'}
              aria-pressed={p.valor === periodo}
              onClick={() => aoMudarPeriodo(p.valor)}
            >
              {p.rotulo}
            </Button>
          ))}
        </div>
      </div>
      <AcoesDaTela>
        <RelatorioSpark
          relatorio={relatorio}
          faltam={faltam}
          aoGerar={aoGerarRelatorio}
          aoAbrir={aoAbrirRelatorio}
          motivoDesabilitado={
            situacao.tipo === 'pronto' ? null : 'O relatório precisa do servidor ligado.'
          }
        />
      </AcoesDaTela>
      {situacao.tipo === 'carregando' && <LoadingState rotulo="Carregando as métricas" />}
      {situacao.tipo === 'desligado' && (
        <ServerOffline
          aoIniciar={aoIniciar}
          mensagem="As métricas são coletadas a cada 5 s enquanto o servidor está ligado pelo painel."
        />
      )}
      {situacao.tipo === 'erro' && (
        <ErrorState
          erro={situacao.erro}
          titulo="Não foi possível carregar as métricas"
          aoTentarDeNovo={aoTentarDeNovo}
        />
      )}
      {situacao.tipo === 'pronto' && (
        <div className="desempenho-corpo">
          <Indicadores dados={situacao.dados} />
          <Graficos dados={situacao.dados} largura={larguraGraficos} />
        </div>
      )}
    </div>
  )
}
