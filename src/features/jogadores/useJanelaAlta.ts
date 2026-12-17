import { useSyncExternalStore } from 'react'

/**
 * Altura a partir da qual as listas da tela Jogadores mostram mais linhas sem a tela rolar: 53rem
 * (em media query o rem é o padrão do navegador, 16 px: 848 px de janela). 1440x868 e acima têm
 * listas maiores; abaixo, como 1280x688, menores.
 */
export const CONSULTA_JANELA_ALTA = '(min-height: 53rem)'

function consulta(): MediaQueryList | null {
  return typeof window.matchMedia === 'function' ? window.matchMedia(CONSULTA_JANELA_ALTA) : null
}

function assinar(avisar: () => void): () => void {
  const lista = consulta()
  lista?.addEventListener('change', avisar)
  return () => lista?.removeEventListener('change', avisar)
}

/** `true` quando a janela é alta; sem `matchMedia` (testes), conta como alta. */
export function useJanelaAlta(): boolean {
  return useSyncExternalStore(assinar, () => consulta()?.matches ?? true)
}
