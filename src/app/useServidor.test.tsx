import { act, render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { MemoryRouter } from 'react-router'

import { ErroApi, obterBackend } from '@/shared/api'
import { criarBackendSimulado, type BackendSimulado } from '@/shared/api/simulado'
import { reiniciarTemaParaTestes } from '@/shared/tema/tema'
import { ProvedorToasts } from '@/shared/ui'
import { jogadoresExemplo } from '@/test/fixtures'

import { Sidebar } from './Sidebar'
import { Topbar } from './Topbar'
import { INTERVALO_TPS, useServidor } from './useServidor'

vi.mock('@/shared/api', async (original) => ({
  ...(await original<typeof import('@/shared/api')>()),
  obterBackend: vi.fn(),
}))

let backend: BackendSimulado

beforeEach(() => {
  localStorage.clear()
  reiniciarTemaParaTestes()
  backend = criarBackendSimulado()
  vi.mocked(obterBackend).mockResolvedValue(backend)
})

function Tela() {
  const s = useServidor()
  return (
    <>
      <Sidebar enderecoRadmin={s.enderecoRadmin} />
      <Topbar
        estado={s.estado}
        tempoLigado={s.tempoLigado}
        jogadores={s.jogadores}
        tps={s.tps}
        aoIniciar={s.iniciar}
        aoReiniciar={s.reiniciar}
        aoParar={s.parar}
      />
      <button type="button" onClick={s.recarregarPropriedades}>
        Recarregar propriedades
      </button>
    </>
  )
}

async function montar() {
  render(
    <ProvedorToasts>
      <MemoryRouter>
        <Tela />
      </MemoryRouter>
    </ProvedorToasts>,
  )
  const topbar = screen.getByRole('banner')
  await screen.findByText('26.12.34.56:25565')
  return within(topbar)
}

describe('Topbar e Sidebar ligadas ao backend', () => {
  it('mostra o IP da Radmin vindo do backend', async () => {
    await montar()
    expect(screen.getByText('26.12.34.56:25565')).toBeInTheDocument()
  })

  it('sem Radmin mostra que o IP está indisponível', async () => {
    vi.spyOn(backend, 'enderecosRede').mockResolvedValue({ radmin: null, local: '192.168.1.42' })
    render(
      <ProvedorToasts>
        <MemoryRouter>
          <Tela />
        </MemoryRouter>
      </ProvedorToasts>,
    )
    expect(await screen.findByText('IP do Radmin indisponível')).toBeInTheDocument()
  })

  it('reage aos eventos de estado e de jogadores', async () => {
    const topbar = await montar()
    expect(topbar.getByText('Desligado')).toBeInTheDocument()
    act(() => backend.emitir('servidor://estado', 'iniciando'))
    expect(topbar.getByText('Iniciando…')).toBeInTheDocument()
    act(() => backend.emitir('servidor://estado', 'online'))
    expect(topbar.getByText('Online')).toBeInTheDocument()
    expect(topbar.getByText('menos de 1 min')).toBeInTheDocument()
    act(() => backend.emitir('jogadores://mudou', jogadoresExemplo.slice(0, 2)))
    expect(topbar.getByText('2/20')).toBeInTheDocument()
    act(() => backend.emitir('servidor://estado', 'travou'))
    expect(topbar.getByText('Travou')).toBeInTheDocument()
    expect(topbar.queryByText('2/20')).toBeNull()
  })

  it('mostra o TPS real na Topbar enquanto o servidor está online', async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true })
    const ponto = { instante: 1, tps: 18.4, mspt: 40, memoriaBytes: null, cpu: null }
    const metricas = vi.spyOn(backend, 'metricasAtuais').mockResolvedValue(ponto)
    const topbar = await montar()
    expect(metricas).not.toHaveBeenCalled()
    act(() => backend.emitir('servidor://estado', 'online'))
    expect(await topbar.findByText('18,4')).toHaveClass('kpi-warning')
    metricas.mockResolvedValue({ ...ponto, tps: 19.9 })
    await act(async () => {
      vi.advanceTimersByTime(INTERVALO_TPS)
    })
    expect(await topbar.findByText('19,9')).toHaveClass('kpi-success')
    act(() => backend.emitir('servidor://estado', 'desligado'))
    expect(topbar.queryByText('19,9')).toBeNull()
    const chamadas = metricas.mock.calls.length
    await act(async () => {
      vi.advanceTimersByTime(INTERVALO_TPS * 2)
    })
    expect(metricas).toHaveBeenCalledTimes(chamadas)
    vi.useRealTimers()
  })

  it('mostra o tempo ligado que o backend informa e o atualiza', async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true })
    vi.spyOn(backend, 'estadoServidor').mockResolvedValue({
      estado: 'online',
      segundosLigado: 3600,
    })
    const topbar = await montar()
    expect(await topbar.findByText('1 h 0 min')).toBeInTheDocument()
    await act(async () => {
      vi.advanceTimersByTime(31 * 60 * 1000)
    })
    expect(topbar.getByText('1 h 31 min')).toBeInTheDocument()
    vi.useRealTimers()
  })

  it('liga e desliga o servidor de ponta a ponta', async () => {
    const usuario = userEvent.setup()
    const topbar = await montar()
    await usuario.click(topbar.getByRole('button', { name: 'Iniciar' }))
    expect(await topbar.findByText('Online')).toBeInTheDocument()
    await usuario.click(topbar.getByRole('button', { name: 'Parar' }))
    await usuario.click(
      within(await screen.findByRole('dialog')).getByRole('button', { name: 'Parar' }),
    )
    expect(await topbar.findByText('Desligado')).toBeInTheDocument()
  })

  it('Parar e Reiniciar só chamam o backend depois da confirmação', async () => {
    const usuario = userEvent.setup()
    await backend.iniciarServidor()
    const parar = vi.spyOn(backend, 'pararServidor')
    const iniciar = vi.spyOn(backend, 'iniciarServidor')
    const topbar = await montar()
    await topbar.findByText('Online')

    await usuario.click(topbar.getByRole('button', { name: 'Parar' }))
    const modal = await screen.findByRole('dialog')
    expect(parar).not.toHaveBeenCalled()
    await usuario.click(within(modal).getByRole('button', { name: 'Cancelar' }))
    expect(parar).not.toHaveBeenCalled()

    await usuario.click(topbar.getByRole('button', { name: 'Reiniciar' }))
    expect(parar).not.toHaveBeenCalled()
    const confirmar = await screen.findByRole('dialog')
    await usuario.click(within(confirmar).getByRole('button', { name: 'Reiniciar' }))
    await vi.waitFor(() => expect(iniciar).toHaveBeenCalledTimes(1))
    expect(parar).toHaveBeenCalledTimes(1)
    expect(await topbar.findByText('Online')).toBeInTheDocument()
  })

  it('erro do backend vira toast', async () => {
    const usuario = userEvent.setup()
    vi.spyOn(backend, 'iniciarServidor').mockRejectedValue(
      new ErroApi('backend', 'Não foi possível iniciar o Java.'),
    )
    const topbar = await montar()
    await usuario.click(topbar.getByRole('button', { name: 'Iniciar' }))
    expect(await screen.findByText('Não foi possível iniciar o Java.')).toBeInTheDocument()
    expect(topbar.getByText('Desligado')).toBeInTheDocument()
  })

  it('erro inesperado vira toast genérico, sem mostrar detalhes', async () => {
    const usuario = userEvent.setup()
    vi.spyOn(backend, 'iniciarServidor').mockRejectedValue(new Error('<b>stack interno</b>'))
    const topbar = await montar()
    await usuario.click(topbar.getByRole('button', { name: 'Iniciar' }))
    expect(await screen.findByText('Algo deu errado ao falar com o servidor.')).toBeInTheDocument()
    expect(document.body.textContent).not.toContain('stack interno')
  })

  it('servidor que não para em 60 s avisa e não reinicia', async () => {
    const usuario = userEvent.setup()
    await backend.iniciarServidor()
    vi.spyOn(backend, 'pararServidor').mockResolvedValue(false)
    const iniciar = vi.spyOn(backend, 'iniciarServidor')
    const topbar = await montar()
    await topbar.findByText('Online')
    await usuario.click(topbar.getByRole('button', { name: 'Reiniciar' }))
    await usuario.click(
      within(await screen.findByRole('dialog')).getByRole('button', { name: 'Reiniciar' }),
    )
    expect(await screen.findByText(/não parou em 60 s/)).toBeInTheDocument()
    expect(iniciar).not.toHaveBeenCalled()
  })

  it('erro ao parar vira toast', async () => {
    const usuario = userEvent.setup()
    await backend.iniciarServidor()
    vi.spyOn(backend, 'pararServidor').mockRejectedValue(
      new ErroApi('backend', 'Não foi possível enviar o stop ao servidor.'),
    )
    const topbar = await montar()
    await topbar.findByText('Online')
    await usuario.click(topbar.getByRole('button', { name: 'Parar' }))
    await usuario.click(
      within(await screen.findByRole('dialog')).getByRole('button', { name: 'Parar' }),
    )
    expect(
      await screen.findByText('Não foi possível enviar o stop ao servidor.'),
    ).toBeInTheDocument()
  })

  it('usa o max-players do server.properties', async () => {
    vi.spyOn(backend, 'lerPropriedades').mockResolvedValue({ 'max-players': '8' })
    await backend.iniciarServidor()
    const topbar = await montar()
    await topbar.findByText('Online')
    act(() => backend.emitir('jogadores://mudou', jogadoresExemplo.slice(0, 1)))
    expect(await topbar.findByText('1/8')).toBeInTheDocument()
  })

  it('lê o server.properties de novo ao trocar de estado e ao recarregar', async () => {
    const usuario = userEvent.setup()
    const ler = vi
      .spyOn(backend, 'lerPropriedades')
      .mockResolvedValue({ 'max-players': '20', 'server-port': '25565' })
    const topbar = await montar()
    // Salvo em Configurações; vale quando o servidor inicia de novo.
    ler.mockResolvedValue({ 'max-players': '5', 'server-port': '25566' })
    act(() => backend.emitir('servidor://estado', 'iniciando'))
    expect(await topbar.findByText('0/5')).toBeInTheDocument()
    expect(await screen.findByText('26.12.34.56:25566')).toBeInTheDocument()
    // Salvo com o servidor desligado: a tela de Configurações pede para ler de novo.
    act(() => backend.emitir('servidor://estado', 'desligado'))
    ler.mockResolvedValue({ 'max-players': '8', 'server-port': '25570' })
    await usuario.click(screen.getByRole('button', { name: 'Recarregar propriedades' }))
    expect(await screen.findByText('26.12.34.56:25570')).toBeInTheDocument()
    act(() => backend.emitir('servidor://estado', 'online'))
    expect(await topbar.findByText('0/8')).toBeInTheDocument()
  })

  it('valores estranhos no server.properties voltam ao padrão do Minecraft', async () => {
    vi.spyOn(backend, 'lerPropriedades').mockResolvedValue({
      'max-players': '-3',
      'server-port': '70000',
    })
    await backend.iniciarServidor()
    const topbar = await montar()
    expect(await topbar.findByText('0/20')).toBeInTheDocument()
    expect(screen.getByText('26.12.34.56:25565')).toBeInTheDocument()
  })

  it('backend fora do ar não quebra a tela', async () => {
    vi.mocked(obterBackend).mockRejectedValue(new Error('sem backend'))
    render(
      <ProvedorToasts>
        <MemoryRouter>
          <Tela />
        </MemoryRouter>
      </ProvedorToasts>,
    )
    expect(screen.getByText('Desligado')).toBeInTheDocument()
    await userEvent.click(screen.getByRole('button', { name: 'Iniciar' }))
    expect(screen.getByText('Desligado')).toBeInTheDocument()
  })
})
