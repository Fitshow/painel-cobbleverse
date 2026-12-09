import { act, fireEvent, render, screen } from '@testing-library/react'

import { CopyButton, inicial, nomeValido, PlayerAvatar, TEMPO_COPIADO, urlDaCabeca } from '.'

describe('regras do nome', () => {
  it.each(['Fitshow', 'ViviEluxy', 'abc', 'a_b_c', 'Player_1234567890'.slice(0, 16)])(
    'aceita %s',
    (nome) => {
      expect(nomeValido(nome)).toBe(true)
    },
  )

  it.each([
    'ab',
    'a'.repeat(17),
    'nome com espaço',
    '../../x',
    'ação',
    'a/b?c',
    '<img>',
    '',
    null,
    42,
    undefined,
  ])('recusa %p', (nome) => {
    expect(nomeValido(nome)).toBe(false)
    expect(urlDaCabeca(nome, 32)).toBeNull()
  })

  it('monta a URL do mc-heads.net com tamanho limitado', () => {
    expect(urlDaCabeca('Fitshow', 64)).toBe('https://mc-heads.net/avatar/Fitshow/64')
    expect(urlDaCabeca('Fitshow', 2)).toBe('https://mc-heads.net/avatar/Fitshow/8')
    expect(urlDaCabeca('Fitshow', 9999)).toBe('https://mc-heads.net/avatar/Fitshow/256')
  })

  it('inicial pega a primeira letra ou número', () => {
    expect(inicial('fitshow')).toBe('F')
    expect(inicial('__9x')).toBe('9')
    expect(inicial('ção')).toBe('Ç')
    expect(inicial('___')).toBe('?')
    expect(inicial(undefined)).toBe('?')
  })
})

describe('PlayerAvatar', () => {
  it('mostra a cabeça da skin em dobro da resolução, decorativa por padrão', () => {
    const { container } = render(<PlayerAvatar nome="Fitshow" tamanho={28} />)
    const img = container.querySelector('img') as HTMLImageElement
    expect(img).toHaveAttribute('src', 'https://mc-heads.net/avatar/Fitshow/56')
    expect(img).toHaveAttribute('alt', '')
    expect(img).toHaveAttribute('width', '28')
    expect(img).toHaveAttribute('referrerpolicy', 'no-referrer')
  })

  it('com rótulo vira imagem acessível', () => {
    render(<PlayerAvatar nome="Fitshow" rotulo="Skin de Fitshow" />)
    expect(screen.getByRole('img', { name: 'Skin de Fitshow' })).toBeInTheDocument()
  })

  it('reserva: a imagem falha e aparece a inicial; outro jogador tenta de novo', () => {
    const { container, rerender } = render(<PlayerAvatar nome="ViviEluxy" />)
    fireEvent.error(container.querySelector('img') as HTMLImageElement)
    expect(container.querySelector('img')).toBeNull()
    expect(container.querySelector('.avatar-inicial')).toHaveTextContent('V')
    expect(container.querySelector('.avatar-inicial')).toHaveAttribute('aria-hidden', 'true')
    rerender(<PlayerAvatar nome="Fitshow" />)
    expect(container.querySelector('img')).toHaveAttribute(
      'src',
      'https://mc-heads.net/avatar/Fitshow/64',
    )
  })

  it('sem internet mostra a inicial sem tentar baixar', () => {
    const online = vi.spyOn(navigator, 'onLine', 'get').mockReturnValue(false)
    const { container } = render(<PlayerAvatar nome="Fitshow" rotulo="Fitshow" />)
    expect(container.querySelector('img')).toBeNull()
    expect(screen.getByRole('img', { name: 'Fitshow' })).toHaveTextContent('F')
    online.mockRestore()
  })

  it.each(['../../admin', 'a b', '<script>', 'x'.repeat(40)])(
    'segurança: nome fora da regra (%s) usa a inicial e nunca vira URL',
    (nome) => {
      const { container } = render(<PlayerAvatar nome={nome} className="extra" />)
      expect(container.querySelector('img')).toBeNull()
      expect(container.querySelector('.avatar-inicial')).toHaveClass('extra')
    },
  )
})

describe('CopyButton', () => {
  beforeEach(() => vi.useFakeTimers({ shouldAdvanceTime: true }))
  afterEach(() => vi.useRealTimers())

  function mockClipboard(writeText: (t: string) => Promise<void>) {
    Object.defineProperty(navigator, 'clipboard', { value: { writeText }, configurable: true })
  }

  it('copia, mostra Copiado por 2 s e volta ao rótulo', async () => {
    const writeText = vi.fn(() => Promise.resolve())
    mockClipboard(writeText)
    render(
      <CopyButton texto="26.123.45.67:25565" rotulo="Copiar IP" descricao="Copiar IP do Radmin" />,
    )
    const botao = screen.getByRole('button', { name: 'Copiar IP do Radmin' })
    await act(async () => fireEvent.click(botao))
    expect(writeText).toHaveBeenCalledWith('26.123.45.67:25565')
    expect(botao).toHaveTextContent('Copiado')
    expect(screen.getByText('Copiado para a área de transferência')).toBeInTheDocument()
    act(() => vi.advanceTimersByTime(TEMPO_COPIADO - 1))
    expect(botao).toHaveTextContent('Copiado')
    act(() => vi.advanceTimersByTime(1))
    expect(botao).toHaveTextContent('Copiar IP')
    expect(botao).toHaveAccessibleName('Copiar IP do Radmin')
  })

  it('clicar de novo reinicia os 2 s', async () => {
    mockClipboard(() => Promise.resolve())
    render(<CopyButton texto="x" />)
    const botao = screen.getByRole('button', { name: 'Copiar' })
    await act(async () => fireEvent.click(botao))
    act(() => vi.advanceTimersByTime(1500))
    await act(async () => fireEvent.click(botao))
    act(() => vi.advanceTimersByTime(1500))
    expect(botao).toHaveTextContent('Copiado')
  })

  it('avisa quando não consegue copiar', async () => {
    mockClipboard(() => Promise.reject(new Error('negado')))
    render(<CopyButton texto="x" />)
    await act(async () => fireEvent.click(screen.getByRole('button')))
    expect(screen.getByRole('button')).toHaveTextContent('Não copiou')
    expect(screen.getByText('Não foi possível copiar')).toBeInTheDocument()
  })

  it('sem API de área de transferência também avisa', async () => {
    Object.defineProperty(navigator, 'clipboard', { value: undefined, configurable: true })
    const { unmount } = render(<CopyButton texto="x" variante="secondary" tamanho="md" />)
    await act(async () => fireEvent.click(screen.getByRole('button')))
    expect(screen.getByRole('button')).toHaveTextContent('Não copiou')
    unmount()
  })
})
