const CHAVE = 'painel-cobbleverse:menu-recolhido'

/** Lê se o menu estava recolhido; qualquer valor estranho (ou storage indisponível) vale como aberto. */
export function lerMenuRecolhido(): boolean {
  try {
    return localStorage.getItem(CHAVE) === 'sim'
  } catch {
    return false
  }
}

export function salvarMenuRecolhido(recolhido: boolean): void {
  try {
    localStorage.setItem(CHAVE, recolhido ? 'sim' : 'nao')
  } catch {
    // Sem storage o menu funciona, só não lembra da escolha.
  }
}
