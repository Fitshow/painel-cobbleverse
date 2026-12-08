import { ErroApi, normalizarErro, TAMANHO_MAXIMO_MENSAGEM } from './erros'

describe('normalizarErro', () => {
  it('mantém uma ErroApi como está', () => {
    const erro = new ErroApi('fora_do_app', 'Abra pelo app')
    expect(normalizarErro(erro)).toBe(erro)
  })

  it('converte o texto devolvido por um comando Tauri', () => {
    const erro = normalizarErro('Pasta não encontrada: D:\\X')
    expect(erro).toBeInstanceOf(ErroApi)
    expect(erro.codigo).toBe('backend')
    expect(erro.message).toBe('Pasta não encontrada: D:\\X')
  })

  it('aproveita a mensagem de um Error sem levar a pilha', () => {
    const erro = normalizarErro(new TypeError('falha de rede'))
    expect(erro.codigo).toBe('desconhecido')
    expect(erro.message).toBe('falha de rede')
  })

  it('aceita objetos com message', () => {
    expect(normalizarErro({ message: 'sem permissão' }).message).toBe('sem permissão')
  })

  it.each([undefined, null, 42, '', '   ', {}, { message: 3 }, new Error('')])(
    'usa mensagem genérica para %p',
    (valor) => {
      const erro = normalizarErro(valor)
      expect(erro.codigo).toBe('desconhecido')
      expect(erro.message).toBe('Algo deu errado. Tente de novo.')
    },
  )

  it('corta mensagens gigantes', () => {
    const erro = normalizarErro('x'.repeat(5000))
    expect(erro.message.length).toBe(TAMANHO_MAXIMO_MENSAGEM)
    expect(erro.message.endsWith('…')).toBe(true)
  })

  it('remove caracteres de controle da mensagem', () => {
    expect(normalizarErro('erro\u0000\u001b[31m vermelho\u007f').message).toBe('erro[31m vermelho')
  })
})
