import type { MarcadorMetricas, PeriodoMetricas, PontoMetricas, SerieMetricas } from '@/shared/api'
import type { MarcadorGrafico, PontoGrafico } from '@/shared/ui'

/** Períodos da tela. O de 15 min sai da série de 1 h do backend. */
export type PeriodoTela = '15m' | '1h' | '6h' | '24h'

export const PERIODOS: readonly { valor: PeriodoTela; rotulo: string }[] = [
  { valor: '15m', rotulo: '15 min' },
  { valor: '1h', rotulo: '1 h' },
  { valor: '6h', rotulo: '6 h' },
  { valor: '24h', rotulo: '24 h' },
]

const GB = 1024 ** 3

/** Período que o backend entende. */
export function periodoDoBackend(periodo: PeriodoTela): PeriodoMetricas {
  return periodo === '15m' ? '1h' : periodo
}

/** Deixa só os últimos 15 min quando o período da tela é 15 min. */
export function recortar(serie: SerieMetricas, periodo: PeriodoTela, agora: number): SerieMetricas {
  if (periodo !== '15m') return serie
  const inicio = agora - 15 * 60
  return {
    pontos: serie.pontos.filter((p) => p.instante >= inicio),
    marcadores: serie.marcadores.filter((m) => m.instante >= inicio),
  }
}

export function bytesParaGb(bytes: number | null): number | null {
  return bytes === null ? null : bytes / GB
}

/**
 * CPU do processo Java em % do processador inteiro. O `sysinfo` soma os núcleos (pode passar de
 * 100%); o painel roda no mesmo PC do servidor, então divide pelos núcleos daqui.
 */
export function cpuDoPc(cpu: number | null, nucleos: number): number | null {
  if (cpu === null || !Number.isFinite(cpu)) return null
  return Math.min(100, Math.max(0, cpu / Math.max(1, nucleos)))
}

type Campo = (p: PontoMetricas) => number | null

export function pontosDe(serie: SerieMetricas, campo: Campo): PontoGrafico[] {
  return serie.pontos.map((p) => ({ instante: p.instante, valor: campo(p) }))
}

/** Rótulo do marcador; o nome do jogador vem do servidor e aparece só como texto. */
export function rotuloDoMarcador(m: MarcadorMetricas): string {
  if (m.tipo === 'reinicio') return 'Reinício'
  if (m.tipo === 'backup') return 'Backup'
  return m.detalhe ? `${m.detalhe} entrou` : 'Entrada'
}

export function marcadoresDe(serie: SerieMetricas): MarcadorGrafico[] {
  return serie.marcadores.map((m) => ({ instante: m.instante, rotulo: rotuloDoMarcador(m) }))
}
