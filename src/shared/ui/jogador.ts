/** Regra de nome do Minecraft Java: 3 a 16 caracteres, só letras, números e _. */
export function nomeValido(nome: unknown): nome is string {
  return typeof nome === 'string' && /^[A-Za-z0-9_]{3,16}$/.test(nome)
}

/** URL da cabeça da skin, ou `null` se o nome não passar na regra (nunca monta URL com texto qualquer). */
export function urlDaCabeca(nome: unknown, tamanho: number): string | null {
  if (!nomeValido(nome)) return null
  const px = Math.min(256, Math.max(8, Math.round(tamanho)))
  return `https://mc-heads.net/avatar/${encodeURIComponent(nome)}/${px}`
}

/** Primeira letra ou número do nome, em maiúscula; "?" se não houver. */
export function inicial(nome: unknown): string {
  if (typeof nome !== 'string') return '?'
  const letra = nome.match(/[\p{L}\p{N}]/u)
  return letra ? letra[0].toLocaleUpperCase('pt-BR') : '?'
}
