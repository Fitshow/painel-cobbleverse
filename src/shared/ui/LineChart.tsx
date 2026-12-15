import { useId } from 'react'
import {
  CartesianGrid,
  Line,
  LineChart as GraficoRecharts,
  ReferenceArea,
  ReferenceLine,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts'

import { horaDoInstante, type FaixaFundo, type MarcadorGrafico, type PontoGrafico } from './grafico'
import { formatarNumero } from './numeros'

export interface LineChartProps {
  /** Nome do gráfico (vai para o leitor de tela e para a tabela de dados). */
  titulo: string
  serie: readonly PontoGrafico[]
  /** Unidade mostrada na dica e na tabela (ex.: "ms"). */
  unidade?: string
  faixas?: readonly FaixaFundo[]
  marcadores?: readonly MarcadorGrafico[]
  /** Domínio do eixo Y; sem ele, o Recharts escolhe pelos dados. */
  dominioY?: [number, number]
  /** Valores marcados no eixo Y; sem eles, o Recharts escolhe. A largura do eixo acompanha o texto. */
  marcasY?: readonly number[]
  /** Linha de referência na horizontal (ex.: o zero de uma diferença). */
  referenciaY?: number
  formatarValor?: (valor: number) => string
  /** Texto do instante no eixo, na dica e na tabela (padrão: só a hora). */
  formatarInstante?: (instante: number) => string
  /**
   * Números do eixo X, quando ele conta itens em vez de tempo: o `instante` de cada ponto é o número
   * do item, e `formatarInstante` diz o que ele é na dica e na tabela.
   */
  itens?: readonly number[]
  /** Mostra cada ponto: para poucos dados, espaçados no tempo. */
  comPontos?: boolean
  altura?: number
  /** Ocupa a altura que sobra no cartão, em vez de `altura`. */
  preencher?: boolean
  /** Largura fixa (nos testes); sem ela, o gráfico ocupa a largura do bloco. */
  largura?: number
}

interface DicaProps {
  active?: boolean
  payload?: readonly { payload?: PontoGrafico }[]
  unidade?: string
  formatarValor: (valor: number) => string
  formatarInstante?: (instante: number) => string
}

/** Dica do gráfico: valor e hora, sempre como texto. */
export function DicaGrafico({
  active,
  payload,
  unidade,
  formatarValor,
  formatarInstante = horaDoInstante,
}: DicaProps) {
  const ponto = active ? payload?.[0]?.payload : undefined
  if (!ponto) return null
  const valor =
    ponto.valor === null
      ? 'sem dado'
      : `${formatarValor(ponto.valor)}${unidade ? ` ${unidade}` : ''}`
  return (
    <div className="grafico-dica" role="status">
      <span className="body-strong">{valor}</span>
      <span className="caption muted">{formatarInstante(ponto.instante)}</span>
    </div>
  )
}

/** Gráfico de linha com faixas de cor ao fundo, eixo de tempo, marcadores de eventos e dica. */
export function LineChart({
  titulo,
  serie,
  unidade,
  faixas = [],
  marcadores = [],
  dominioY,
  marcasY,
  referenciaY,
  formatarValor = formatarNumero,
  formatarInstante = horaDoInstante,
  itens,
  comPontos = false,
  altura = 240,
  preencher = false,
  largura,
}: LineChartProps) {
  const idTitulo = useId()
  const dados = serie.map((p) => ({ ...p }))
  const grafico = (
    <GraficoRecharts
      data={dados}
      width={largura}
      height={largura ? altura : undefined}
      margin={{ top: 16, right: 16, bottom: 0, left: 0 }}
      accessibilityLayer
    >
      <CartesianGrid className="grafico-grade" vertical={false} />
      {faixas.map((f) => (
        <ReferenceArea
          key={`${f.tom}-${f.de}`}
          y1={f.de}
          y2={f.ate}
          className={`grafico-faixa grafico-faixa-${f.tom}`}
          ifOverflow="hidden"
        />
      ))}
      <XAxis
        dataKey="instante"
        type="number"
        scale={itens ? 'linear' : 'time'}
        ticks={itens}
        domain={itens?.length ? [itens[0], itens[itens.length - 1]] : ['dataMin', 'dataMax']}
        tickFormatter={itens ? String : formatarInstante}
        className="grafico-eixo"
        minTickGap={itens ? 8 : 48}
      />
      <YAxis
        domain={dominioY ?? ['auto', 'auto']}
        ticks={marcasY}
        tickFormatter={(v: number) => formatarValor(v)}
        className="grafico-eixo"
        width={marcasY ? 'auto' : 48}
      />
      {referenciaY !== undefined && (
        <ReferenceLine y={referenciaY} className="grafico-referencia" />
      )}
      {marcadores.map((m) => (
        <ReferenceLine
          key={`${m.instante}-${m.rotulo}`}
          x={m.instante}
          strokeWidth={1.5}
          className="grafico-marcador"
          label={{
            value: m.rotulo,
            position: 'insideTopLeft',
            className: 'grafico-marcador-rotulo',
          }}
        />
      ))}
      <Tooltip
        content={
          <DicaGrafico
            unidade={unidade}
            formatarValor={formatarValor}
            formatarInstante={formatarInstante}
          />
        }
        cursor={{ className: 'grafico-cursor' }}
        isAnimationActive={false}
      />
      <Line
        dataKey="valor"
        className="grafico-linha"
        type="monotone"
        dot={comPontos ? { r: 3, className: 'grafico-ponto' } : false}
        activeDot={{ r: 4, className: 'grafico-ponto' }}
        strokeWidth={2}
        connectNulls={false}
        isAnimationActive={false}
      />
    </GraficoRecharts>
  )

  return (
    <figure
      className={preencher ? 'grafico grafico-preencher' : 'grafico'}
      aria-labelledby={idTitulo}
    >
      <figcaption id={idTitulo} className="visually-hidden">
        {titulo}
      </figcaption>
      <div className="grafico-area" style={preencher ? undefined : { height: altura }}>
        {largura ? (
          grafico
        ) : (
          <ResponsiveContainer width="100%" height="100%">
            {grafico}
          </ResponsiveContainer>
        )}
      </div>
      <details className="grafico-dados">
        <summary className="caption muted">Ver dados</summary>
        <table className="tbl">
          <caption className="visually-hidden">{titulo}</caption>
          <thead>
            <tr>
              <th scope="col">{itens ? 'Item' : 'Hora'}</th>
              <th scope="col">{unidade ? `Valor (${unidade})` : 'Valor'}</th>
            </tr>
          </thead>
          <tbody>
            {serie.map((p) => (
              <tr key={p.instante}>
                <td>{formatarInstante(p.instante)}</td>
                <td>{p.valor === null ? '—' : formatarValor(p.valor)}</td>
              </tr>
            ))}
          </tbody>
        </table>
        {marcadores.length > 0 && (
          <ul className="grafico-eventos">
            {marcadores.map((m) => (
              <li key={`${m.instante}-${m.rotulo}`} className="small">
                {formatarInstante(m.instante)} · {m.rotulo}
              </li>
            ))}
          </ul>
        )}
      </details>
    </figure>
  )
}
