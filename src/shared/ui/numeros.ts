export type TomFaixa = 'success' | 'warning' | 'danger' | 'neutro'

export interface Faixas {
  /** A partir daqui (ou até aqui, se menor for melhor) está bom. */
  bom: number
  /** A partir daqui (ou até aqui) é atenção; além disso é crítico. */
  alerta: number
  /** `true` quando valores maiores são melhores (TPS); `false` quando menores são (MSPT). */
  maiorEhMelhor: boolean
}

/** TPS: verde ≥ 19, amarelo de 15 a 19, vermelho < 15. */
export const FAIXAS_TPS: Faixas = { bom: 19, alerta: 15, maiorEhMelhor: true }
/** MSPT: verde ≤ 50 ms, amarelo até 100 ms, vermelho acima. */
export const FAIXAS_MSPT: Faixas = { bom: 50, alerta: 100, maiorEhMelhor: false }

/** Converte o que veio do backend em número, ou `null` se não for um número finito. */
export function numeroOuNulo(valor: unknown): number | null {
  const numero =
    typeof valor === 'number'
      ? valor
      : typeof valor === 'string' && /^\s*-?\d+([.,]\d+)?\s*$/.test(valor)
        ? Number(valor.trim().replace(',', '.'))
        : NaN
  // Acima do maior inteiro seguro o valor perde precisão: trata como dado quebrado.
  return Number.isFinite(numero) && Math.abs(numero) <= Number.MAX_SAFE_INTEGER ? numero : null
}

export function tomPorFaixa(
  valor: number | null,
  { bom, alerta, maiorEhMelhor }: Faixas,
): TomFaixa {
  if (valor === null) return 'neutro'
  if (maiorEhMelhor) return valor >= bom ? 'success' : valor >= alerta ? 'warning' : 'danger'
  return valor <= bom ? 'success' : valor <= alerta ? 'warning' : 'danger'
}

/** Número no formato brasileiro (1.842 · 19,8), com até `casas` decimais. */
export function formatarNumero(valor: number, casas = 1): string {
  return valor.toLocaleString('pt-BR', { maximumFractionDigits: casas })
}

export function limitar(valor: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, valor))
}

export const SEM_VALOR = '—'
