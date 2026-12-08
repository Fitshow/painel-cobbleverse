export type Tema = 'dark' | 'light'

export const TEMA_PADRAO: Tema = 'dark'
export const CHAVE_TEMA = 'painel-cobbleverse:tema'

const ouvintes = new Set<() => void>()
let atual: Tema | null = null

/** Só aceita os dois temas conhecidos; qualquer outro valor volta ao padrão. */
export function validarTema(valor: unknown): Tema {
  return valor === 'dark' || valor === 'light' ? valor : TEMA_PADRAO
}

function lerSalvo(): Tema {
  try {
    return validarTema(window.localStorage.getItem(CHAVE_TEMA))
  } catch {
    return TEMA_PADRAO
  }
}

function salvar(tema: Tema) {
  try {
    window.localStorage.setItem(CHAVE_TEMA, tema)
  } catch {
    // Sem armazenamento (modo privado, cota cheia): o tema vale só até fechar.
  }
}

/** Tema em uso; na primeira leitura, vem da preferência salva. */
export function obterTema(): Tema {
  atual ??= lerSalvo()
  return atual
}

/** Aplica o tema no `<html>`, guarda a escolha e avisa quem estiver ouvindo. Não recarrega a janela. */
export function definirTema(valor: Tema) {
  const tema = validarTema(valor)
  atual = tema
  document.documentElement.dataset.theme = tema
  salvar(tema)
  ouvintes.forEach((ouvinte) => ouvinte())
}

/** Aplica o tema salvo antes do primeiro render, para a tela não piscar. */
export function aplicarTemaSalvo() {
  document.documentElement.dataset.theme = obterTema()
}

export function assinarTema(ouvinte: () => void) {
  ouvintes.add(ouvinte)
  return () => {
    ouvintes.delete(ouvinte)
  }
}

/** Só para testes: esquece o tema lido. */
export function reiniciarTemaParaTestes() {
  atual = null
}
