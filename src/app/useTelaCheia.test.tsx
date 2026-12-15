import { fireEvent, render } from '@testing-library/react'

import { useTelaCheia } from './useTelaCheia'

function Alvo() {
  useTelaCheia()
  return null
}

const entrar = vi.fn()
const sair = vi.fn()
let emTelaCheia: Element | null

beforeEach(() => {
  emTelaCheia = null
  entrar.mockReset().mockResolvedValue(undefined)
  sair.mockReset().mockResolvedValue(undefined)
  Object.defineProperty(document, 'fullscreenElement', {
    configurable: true,
    get: () => emTelaCheia,
  })
  document.documentElement.requestFullscreen = entrar
  document.exitFullscreen = sair
})

describe('tela cheia com F11', () => {
  it('entra, sai e não deixa o navegador tratar a tecla', () => {
    render(<Alvo />)
    // fireEvent devolve false quando o padrão foi impedido.
    expect(fireEvent.keyDown(window, { key: 'F11' })).toBe(false)
    expect(entrar).toHaveBeenCalledTimes(1)
    emTelaCheia = document.documentElement
    fireEvent.keyDown(window, { key: 'F11' })
    expect(sair).toHaveBeenCalledTimes(1)
    expect(entrar).toHaveBeenCalledTimes(1)
  })

  it('ignora tecla segurada, atalhos com modificador e outras teclas', () => {
    render(<Alvo />)
    fireEvent.keyDown(window, { key: 'F11', repeat: true })
    fireEvent.keyDown(window, { key: 'F11', ctrlKey: true })
    fireEvent.keyDown(window, { key: 'F10' })
    expect(entrar).not.toHaveBeenCalled()
  })

  it('pedido recusado não quebra, e a tecla é solta ao desmontar', async () => {
    entrar.mockRejectedValue(new Error('negado'))
    const { unmount } = render(<Alvo />)
    fireEvent.keyDown(window, { key: 'F11' })
    await Promise.resolve()
    unmount()
    fireEvent.keyDown(window, { key: 'F11' })
    expect(entrar).toHaveBeenCalledTimes(1)
  })
})
