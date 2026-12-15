import { act, render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'

import { reiniciarTemaParaTestes } from '@/shared/tema/tema'

import {
  BOTOES_POR_ESTADO,
  estadoValido,
  formatarJogadores,
  formatarTempoLigado,
  type EstadoServidor,
} from './estadoServidor'
import { SEM_BACKEND, Topbar, type TopbarProps } from './Topbar'

const acoes = () => ({ aoIniciar: vi.fn(), aoReiniciar: vi.fn(), aoParar: vi.fn() })

function montar(props: Partial<TopbarProps> = {}) {
  const handlers = acoes()
  render(
    <Topbar
      estado="online"
      tempoLigado={13320}
      jogadores={{ online: 3, maximo: 20 }}
      tps={19.8}
      {...handlers}
      {...props}
    />,
  )
  return handlers
}

const botao = (nome: string) => screen.getByRole('button', { name: nome })

beforeEach(() => {
  localStorage.clear()
  reiniciarTemaParaTestes()
})

describe('Topbar', () => {
  it('online: badge, tempo, jogadores e TPS', () => {
    montar()
    expect(screen.getByText('Online')).toHaveClass('b-success')
    expect(screen.getByText('3 h 42 min')).toBeInTheDocument()
    expect(screen.getByText('3/20')).toBeInTheDocument()
    expect(screen.getByText('19,8')).toHaveClass('kpi-success')
  })

  it.each<[EstadoServidor, string, string, boolean, boolean, boolean]>([
    ['desligado', 'Desligado', 'b-neutral', true, false, false],
    ['iniciando', 'Iniciando…', 'b-warning', false, true, true],
    ['online', 'Online', 'b-success', false, true, true],
    ['parando', 'Parando…', 'b-warning', false, false, false],
    ['travou', 'Travou', 'b-danger', true, false, false],
  ])('%s mostra "%s" e os botões certos', (estado, rotulo, classe, iniciar, reiniciar, parar) => {
    montar({ estado })
    expect(screen.getByText(rotulo)).toHaveClass(classe)
    expect(botao('Iniciar')).toHaveProperty('disabled', !iniciar)
    expect(botao('Reiniciar')).toHaveProperty('disabled', !reiniciar)
    expect(botao('Parar')).toHaveProperty('disabled', !parar)
    const motivos = BOTOES_POR_ESTADO[estado]
    if (motivos.iniciar) expect(botao('Iniciar')).toHaveAccessibleDescription(motivos.iniciar)
    if (motivos.parar) expect(botao('Parar')).toHaveAccessibleDescription(motivos.parar)
  })

  it('desligado não mostra números', () => {
    montar({ estado: 'desligado' })
    expect(screen.queryByText('3/20')).toBeNull()
    expect(screen.queryByText('19,8')).toBeNull()
    expect(screen.getAllByText('—')).toHaveLength(3)
  })

  it.each([
    [20, 'kpi-success'],
    [19, 'kpi-success'],
    [18.99, 'kpi-warning'],
    [15, 'kpi-warning'],
    [14.99, 'kpi-danger'],
  ])('TPS %s fica %s', (tps, classe) => {
    const { container } = render(<Topbar estado="online" tps={tps} />)
    expect(container.querySelector('.topbar-tps')).toHaveClass(classe)
  })

  it('TPS inválido mostra — sem cor', () => {
    const { container } = render(<Topbar estado="online" tps="lag" />)
    expect(container.querySelector('.topbar-tps')).toHaveTextContent('—')
    expect(container.querySelector('.topbar-tps')).toHaveClass('kpi-neutro')
  })

  it('Iniciar chama a ação direto e trava enquanto roda', async () => {
    let terminar!: () => void
    const aoIniciar = vi.fn(
      () =>
        new Promise<void>((ok) => {
          terminar = ok
        }),
    )
    montar({ estado: 'desligado', aoIniciar })
    await userEvent.click(botao('Iniciar'))
    await userEvent.click(botao('Iniciar'))
    expect(aoIniciar).toHaveBeenCalledTimes(1)
    expect(botao('Iniciar')).toHaveAttribute('aria-busy', 'true')
    await act(async () => terminar())
    expect(botao('Iniciar')).toBeEnabled()
  })

  it('Iniciar destrava mesmo se a ação falhar', async () => {
    const aoIniciar = vi.fn(() => Promise.reject(new Error('x')))
    montar({ estado: 'desligado', aoIniciar })
    await userEvent.click(botao('Iniciar'))
    expect(botao('Iniciar')).toBeEnabled()
  })

  it('segurança: Parar só chama a ação depois da confirmação', async () => {
    const { aoParar } = montar()
    await userEvent.click(botao('Parar'))
    expect(aoParar).not.toHaveBeenCalled()
    const dialogo = screen.getByRole('dialog', { name: 'Parar o servidor?' })
    expect(dialogo).toHaveAccessibleDescription(/3 jogadores online serão desconectados/)
    await userEvent.click(within(dialogo).getByRole('button', { name: 'Cancelar' }))
    expect(aoParar).not.toHaveBeenCalled()
    await userEvent.click(botao('Parar'))
    await userEvent.keyboard('{Escape}')
    expect(aoParar).not.toHaveBeenCalled()
    await userEvent.click(botao('Parar'))
    await userEvent.click(within(screen.getByRole('dialog')).getByRole('button', { name: 'Parar' }))
    expect(aoParar).toHaveBeenCalledTimes(1)
    expect(screen.queryByRole('dialog')).toBeNull()
  })

  it('Parar da bandeja abre a mesma confirmação, sem parar sozinho', async () => {
    const handlers = acoes()
    const props = { estado: 'online' as const, ...handlers }
    const { rerender } = render(<Topbar {...props} pedidoParar={0} />)
    expect(screen.queryByRole('dialog')).toBeNull()
    rerender(<Topbar {...props} pedidoParar={1} />)
    const dialogo = screen.getByRole('dialog', { name: 'Parar o servidor?' })
    expect(handlers.aoParar).not.toHaveBeenCalled()
    await userEvent.click(within(dialogo).getByRole('button', { name: 'Parar' }))
    expect(handlers.aoParar).toHaveBeenCalledTimes(1)
  })

  it('Parar da bandeja é ignorado se o servidor não pode parar agora', () => {
    const handlers = acoes()
    const props = { estado: 'desligado' as const, ...handlers }
    const { rerender } = render(<Topbar {...props} pedidoParar={0} />)
    rerender(<Topbar {...props} pedidoParar={1} />)
    expect(screen.queryByRole('dialog')).toBeNull()
  })

  it('segurança: Reiniciar só chama a ação depois da confirmação', async () => {
    const { aoReiniciar } = montar({ jogadores: { online: 1, maximo: 20 } })
    await userEvent.click(botao('Reiniciar'))
    expect(aoReiniciar).not.toHaveBeenCalled()
    const dialogo = screen.getByRole('dialog', { name: 'Reiniciar o servidor?' })
    expect(dialogo).toHaveAccessibleDescription(/1 jogador online será desconectado\./)
    expect(within(dialogo).getByRole('button', { name: 'Reiniciar' })).toHaveClass('btn-primary')
    await userEvent.click(within(dialogo).getByRole('button', { name: 'Reiniciar' }))
    expect(aoReiniciar).toHaveBeenCalledTimes(1)
  })

  it('sem jogadores online o aviso não fala em desconectar', async () => {
    montar({ jogadores: { online: 0, maximo: 20 } })
    await userEvent.click(botao('Parar'))
    expect(screen.getByRole('dialog')).toHaveAccessibleDescription(
      'O mundo é salvo e o servidor desliga.',
    )
  })

  it('sem ações (antes do backend) os botões explicam o motivo', () => {
    render(<Topbar estado="desligado" />)
    expect(botao('Iniciar')).toBeDisabled()
    expect(botao('Iniciar')).toHaveAccessibleDescription(SEM_BACKEND)
    render(<Topbar estado="online" />)
    const reiniciar = screen.getAllByRole('button', { name: 'Reiniciar' })[1]
    expect(reiniciar).toHaveAccessibleDescription(SEM_BACKEND)
  })

  it('botão de tema alterna, troca o ícone e o rótulo, e a escolha fica salva', async () => {
    montar()
    const tema = botao('Mudar para o tema claro')
    expect(tema).toHaveAttribute('title', 'Mudar para o tema claro')
    const icone = tema.innerHTML
    await userEvent.click(tema)
    expect(document.documentElement.dataset.theme).toBe('light')
    expect(localStorage.getItem('painel-cobbleverse:tema')).toBe('light')
    const novo = botao('Mudar para o tema escuro')
    expect(novo.innerHTML).not.toBe(icone)
    await userEvent.click(novo)
    expect(document.documentElement.dataset.theme).toBe('dark')
  })

  it('segurança: estado desconhecido vira Desligado', () => {
    render(<Topbar estado={'<b>x</b>' as EstadoServidor} />)
    expect(screen.getByText('Desligado')).toBeInTheDocument()
  })
})

describe('formatação', () => {
  it.each([
    [0, 'menos de 1 min'],
    [59, 'menos de 1 min'],
    [60, '1 min'],
    [2520, '42 min'],
    [13320, '3 h 42 min'],
    [190800, '2 d 5 h'],
    [-1, '—'],
    [NaN, '—'],
    ['10', '—'],
  ])('tempo ligado %p = %s', (s, texto) => {
    expect(formatarTempoLigado(s)).toBe(texto)
  })

  it('jogadores', () => {
    expect(formatarJogadores({ online: 3, maximo: 20 })).toBe('3/20')
    expect(formatarJogadores({ online: -1, maximo: 20 })).toBe('—')
    expect(formatarJogadores({ online: 1.5, maximo: 20 })).toBe('—')
    expect(formatarJogadores(undefined)).toBe('—')
  })

  it('estadoValido', () => {
    expect(estadoValido('online')).toBe('online')
    expect(estadoValido('toString')).toBe('desligado')
    expect(estadoValido(1)).toBe('desligado')
  })
})
