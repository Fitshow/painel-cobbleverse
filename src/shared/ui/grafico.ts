import type { Faixas } from './numeros'

/** Um ponto da série: instante em segundos desde 1970 (UTC) e o valor (ou sem dado). */
export interface PontoGrafico {
  instante: number
  valor: number | null
}

/** Faixa de cor ao fundo, entre dois valores do eixo Y. */
export interface FaixaFundo {
  de: number
  ate: number
  tom: 'success' | 'warning' | 'danger'
}

/** Marcador de evento num instante (reinício, backup, entrada de jogador). */
export interface MarcadorGrafico {
  instante: number
  rotulo: string
}

/**
 * Faixas de fundo a partir dos limites de uma métrica (verde, amarelo e vermelho), dentro do
 * domínio do eixo Y.
 */
export function faixasDosLimites(faixas: Faixas, [min, max]: [number, number]): FaixaFundo[] {
  const limitar = (n: number) => Math.min(max, Math.max(min, n))
  const { bom, alerta } = faixas
  const lista: FaixaFundo[] = faixas.maiorEhMelhor
    ? [
        { de: limitar(bom), ate: max, tom: 'success' },
        { de: limitar(alerta), ate: limitar(bom), tom: 'warning' },
        { de: min, ate: limitar(alerta), tom: 'danger' },
      ]
    : [
        { de: min, ate: limitar(bom), tom: 'success' },
        { de: limitar(bom), ate: limitar(alerta), tom: 'warning' },
        { de: limitar(alerta), ate: max, tom: 'danger' },
      ]
  return lista.filter((f) => f.ate > f.de)
}

/** Hora curta (`21:10`) do instante, no fuso do PC. */
export function horaDoInstante(instante: number): string {
  if (!Number.isFinite(instante)) return '—'
  return new Date(instante * 1000).toLocaleTimeString('pt-BR', {
    hour: '2-digit',
    minute: '2-digit',
  })
}
