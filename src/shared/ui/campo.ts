import { createContext, useContext } from 'react'

export interface ContextoCampo {
  id: string
  /** Ids da dica, do motivo e do erro, para `aria-describedby`. */
  descricao: string | undefined
  invalido: boolean
  desabilitado: boolean
}

export const CampoContexto = createContext<ContextoCampo | null>(null)

/** Liga um controle ao `Field` em volta (rótulo, dica, erro e desabilitado). */
export function useCampo(): ContextoCampo | null {
  return useContext(CampoContexto)
}

/** Erro do número em relação aos limites, ou `null` se estiver certo. */
export function validarNumero(
  texto: string,
  { min, max, passo }: { min?: number; max?: number; passo?: number },
): string | null {
  const limpo = texto.trim().replace(',', '.')
  if (!limpo) return 'Informe um número.'
  if (!/^-?\d+(\.\d+)?$/.test(limpo)) return 'Use só números.'
  const valor = Number(limpo)
  if ((min !== undefined && valor < min) || (max !== undefined && valor > max)) {
    if (min !== undefined && max !== undefined) return `Use um valor entre ${min} e ${max}.`
    return min !== undefined ? `Use um valor a partir de ${min}.` : `Use um valor até ${max}.`
  }
  if (passo && !Number.isInteger(Math.round(((valor - (min ?? 0)) / passo) * 1e6) / 1e6)) {
    return `Use múltiplos de ${passo}.`
  }
  return null
}
