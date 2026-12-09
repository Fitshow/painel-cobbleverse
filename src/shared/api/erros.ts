/** Tamanho máximo da mensagem mostrada na tela. */
export const TAMANHO_MAXIMO_MENSAGEM = 300

export type CodigoErro = 'backend' | 'fora_do_app' | 'desconhecido'

/** Erro único devolvido por toda chamada ao backend. */
export class ErroApi extends Error {
  readonly codigo: CodigoErro

  constructor(codigo: CodigoErro, mensagem: string) {
    super(limitarMensagem(mensagem))
    this.name = 'ErroApi'
    this.codigo = codigo
  }
}

function semControles(texto: string) {
  return [...texto]
    .filter((c) => {
      const codigo = c.codePointAt(0) ?? 0
      return codigo === 0x0a || (codigo >= 0x20 && codigo !== 0x7f)
    })
    .join('')
}

/** Tira caracteres de controle e corta no tamanho máximo da tela. */
export function limitarMensagem(texto: string) {
  const limpo = semControles(texto).trim()
  return limpo.length > TAMANHO_MAXIMO_MENSAGEM
    ? `${limpo.slice(0, TAMANHO_MAXIMO_MENSAGEM - 1)}…`
    : limpo
}

/**
 * Converte qualquer falha numa `ErroApi`. Os comandos Tauri devolvem o erro como texto;
 * nada de pilha ou detalhes internos chega à tela.
 */
export function normalizarErro(erro: unknown): ErroApi {
  if (erro instanceof ErroApi) return erro
  if (typeof erro === 'string' && erro.trim()) return new ErroApi('backend', erro)
  if (erro instanceof Error && erro.message.trim()) return new ErroApi('desconhecido', erro.message)
  if (
    erro &&
    typeof erro === 'object' &&
    'message' in erro &&
    typeof erro.message === 'string' &&
    erro.message.trim()
  ) {
    return new ErroApi('backend', erro.message)
  }
  return new ErroApi('desconhecido', 'Algo deu errado. Tente de novo.')
}
