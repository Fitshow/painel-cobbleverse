/** O texto só confere se for idêntico: sem aparar espaços nem ignorar maiúsculas. */
export function textoConfere(digitado: string, esperado: string): boolean {
  return esperado.length > 0 && digitado === esperado
}

export function normalizarMensagem(erro: unknown): string {
  if (erro instanceof Error && erro.message) return erro.message
  if (typeof erro === 'string' && erro) return erro
  return 'Não foi possível concluir a ação.'
}
