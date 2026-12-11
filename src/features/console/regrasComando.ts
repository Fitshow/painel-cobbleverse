/** Quantos comandos o histórico guarda. */
export const HISTORICO_MAXIMO = 50
export const CHAVE_HISTORICO = 'painel-cobbleverse:historico-comandos'

/** Comandos que mexem no servidor ou nos jogadores e pedem confirmação. */
export const PERIGOSOS = ['stop', 'ban', 'kick', 'op', 'deop'] as const

/** Tira a barra (ou barras) do começo: o console do servidor não usa `/`. */
export function semBarra(texto: string): string {
  return texto.replace(/^[\s/]+/, '')
}

/** Mesma regra do Rust: nada de quebra de linha nem caractere de controle. */
export function temControle(texto: string): boolean {
  return [...texto].some((c) => {
    const ponto = c.codePointAt(0) ?? 0
    return ponto < 0x20 || (ponto >= 0x7f && ponto <= 0x9f)
  })
}

/** O comando começa com um dos perigosos? (`stop`, `ban Fulano`…) */
export function ehPerigoso(texto: string): boolean {
  const primeira = semBarra(texto).trim().split(/\s+/)[0]?.toLowerCase() ?? ''
  return (PERIGOSOS as readonly string[]).includes(primeira)
}

/** Põe um comando no topo do histórico, sem repetir e com no máximo 50. */
export function adicionarAoHistorico(historico: readonly string[], comando: string): string[] {
  return [comando, ...historico.filter((c) => c !== comando)].slice(0, HISTORICO_MAXIMO)
}

export function lerHistorico(): string[] {
  try {
    const valor: unknown = JSON.parse(localStorage.getItem(CHAVE_HISTORICO) ?? '[]')
    return Array.isArray(valor)
      ? valor
          .filter((c): c is string => typeof c === 'string' && !temControle(c))
          .slice(0, HISTORICO_MAXIMO)
      : []
  } catch {
    return []
  }
}

export function salvarHistorico(historico: readonly string[]): void {
  try {
    localStorage.setItem(CHAVE_HISTORICO, JSON.stringify(historico.slice(0, HISTORICO_MAXIMO)))
  } catch {
    // Sem armazenamento, o histórico vale só nesta sessão.
  }
}

/**
 * Tab: completa a última palavra com o primeiro candidato (em ordem alfabética) que começa com
 * ela. Sem palavra ou sem candidato, devolve o texto igual.
 */
export function completar(texto: string, candidatos: readonly string[]): string {
  const espaco = texto.lastIndexOf(' ')
  const inicio = texto.slice(0, espaco + 1)
  const palavra = texto.slice(espaco + 1)
  if (!palavra) return texto
  const minuscula = palavra.toLowerCase()
  const achado = [...candidatos]
    .sort((a, b) => a.localeCompare(b))
    .find((c) => c.toLowerCase().startsWith(minuscula) && c.length > palavra.length)
  return achado ? `${inicio}${achado} ` : texto
}
