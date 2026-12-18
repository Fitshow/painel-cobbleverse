import { ErroApi } from '../erros'

/** Mesmos caracteres de `servidor::validacao::formatacao_invisivel` no Rust. */
function invisivel(c: number): boolean {
  return (
    c === 0xad ||
    c === 0x61c ||
    c === 0x180e ||
    (c >= 0x200b && c <= 0x200f) ||
    (c >= 0x2028 && c <= 0x202e) ||
    (c >= 0x2060 && c <= 0x2064) ||
    (c >= 0x2066 && c <= 0x206f) ||
    c === 0xfeff ||
    (c >= 0xfff9 && c <= 0xfffb)
  )
}

/** Caractere de controle, menos a quebra de linha (`char::is_control` no Rust). */
function controle(c: number): boolean {
  return (c <= 0x1f && c !== 0x0a) || (c >= 0x7f && c <= 0x9f)
}

/** Mesma regra de `TextoVariasLinhas` no Rust: devolve o texto limpo ou lança o erro. */
export function validarVariasLinhas(texto: string, maximo: number, linhas: number): string {
  const limpo = texto
    .replace(/\r\n/g, '\n')
    .trim()
    .split('\n')
    .map((l) => l.trimEnd())
    .join('\n')
  if (!limpo) throw new ErroApi('backend', 'Escreva o texto.')
  if ([...limpo].length > maximo) {
    throw new ErroApi('backend', `O texto passa de ${maximo} caracteres.`)
  }
  if (limpo.split('\n').length > linhas) {
    throw new ErroApi('backend', `O texto passa de ${linhas} linhas.`)
  }
  const codigos = [...limpo].map((c) => c.codePointAt(0) ?? 0)
  if (codigos.some((c) => controle(c) || invisivel(c)) || limpo.includes('§')) {
    throw new ErroApi(
      'backend',
      'O texto não pode ter códigos de cor (§), caracteres de controle nem invisíveis.',
    )
  }
  return limpo
}
