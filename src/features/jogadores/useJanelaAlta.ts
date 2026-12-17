import { useSyncExternalStore } from 'react'

/**
 * Altura a partir da qual a tabela online da tela Jogadores mostra 8 linhas sem a tela rolar:
 * 47.5rem (em media query o rem é o padrão do navegador, 16 px: 760 px de janela). 1536x816
 * (maximizada com zoom de 125%) e acima mostram 8; abaixo, como 1280x688, 5.
 */
export const CONSULTA_JANELA_ALTA = '(min-height: 47.5rem)'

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
