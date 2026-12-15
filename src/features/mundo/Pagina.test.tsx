import { act, render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'

import { obterBackend } from '@/shared/api'
import { criarBackendSimulado, type BackendSimulado } from '@/shared/api/simulado'
import { ProvedorToasts } from '@/shared/ui'

import { Pagina } from './Pagina'

vi.mock('@/shared/api', async (original) => ({
  ...(await original<typeof import('@/shared/api')>()),
  obterBackend: vi.fn(),
}))

let backend: BackendSimulado

beforeEach(() => {
  backend = criarBackendSimulado()
  vi.mocked(obterBackend).mockResolvedValue(backend)
})

function montar() {
  render(
    <ProvedorToasts>
      <Pagina />
    </ProvedorToasts>,
  )
}

describe('Página Mundo', () => {
  it('com o servidor desligado: reseta pelo nome do mundo', async () => {
    const usuario = userEvent.setup()
    const resetar = vi.spyOn(backend, 'resetarMundo')
    montar()
    const botao = screen.getByRole('button', { name: 'Resetar mundo…' })
    await waitFor(() => expect(botao).toBeEnabled())
    expect(await screen.findByText('Fora do ar')).toBeInTheDocument()
    await usuario.click(botao)
    const modal = screen.getByRole('dialog')
    await usuario.type(within(modal).getByLabelText(/para confirmar/), 'world')
    await usuario.click(within(modal).getByRole('button', { name: 'Resetar mundo' }))
    expect(resetar).toHaveBeenCalledWith('world', { tipo: 'manter' })
    expect(
      await screen.findByText(
        /Mundo resetado\. O antigo ficou em backups\/mundos-antigos\/resetados\/world_antigo_/,
      ),
    ).toBeInTheDocument()
  })

  it('usa o level-name e o mundo padrão quando não dá para ler', async () => {
    vi.spyOn(backend, 'lerPropriedades').mockResolvedValue({ 'level-name': 'Mundo1' })
    montar()
    expect(await screen.findByText('Mundo1')).toBeInTheDocument()
  })

  it('cai no mundo padrão se o server.properties falhar', async () => {
    vi.spyOn(backend, 'lerPropriedades').mockRejectedValue(new Error('x'))
    vi.spyOn(backend, 'statusBlueMap').mockRejectedValue(new Error('x'))
    montar()
    expect(await screen.findByText('Não foi possível consultar o BlueMap.')).toBeInTheDocument()
    expect(screen.getByText('world')).toBeInTheDocument()
  })

  it('ligado: jogadores entram nas opções, o Chunky gera e o reset trava', async () => {
    const usuario = userEvent.setup()
    montar()
    await act(async () => {
      await backend.iniciarServidor()
    })
    act(() =>
      backend.emitir('jogadores://mudou', [
        { nome: 'Fulano1', sessaoMin: 1, dimensao: null, bioma: null, time: null, pingMs: null },
      ]),
    )
    await waitFor(() =>
      expect(screen.getByRole('button', { name: 'Resetar mundo…' })).toBeDisabled(),
    )
    const chunky = screen.getByRole('region', { name: 'Pré-gerar mapa (Chunky)' })
    expect(within(chunky).getByRole('option', { name: 'Fulano1' })).toBeInTheDocument()
    await usuario.click(within(chunky).getByRole('button', { name: 'Iniciar pré-geração' }))
    expect(await within(chunky).findByText('Gerando')).toBeInTheDocument()
    await usuario.click(within(chunky).getByRole('button', { name: 'Pausar' }))
    expect(await within(chunky).findByText('Pausado')).toBeInTheDocument()
  })

  it('lê o progresso do Chunky enquanto gera', async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true })
    try {
      const estado = vi.spyOn(backend, 'estadoChunky')
      await backend.iniciarServidor()
      await backend.chunkyIniciar({ tipo: 'spawn' }, 100)
      montar()
      expect(await screen.findByRole('button', { name: 'Pausar' })).toBeInTheDocument()
      const antes = estado.mock.calls.length
      await act(async () => {
        await vi.advanceTimersByTimeAsync(61_000)
      })
      await waitFor(() => expect(estado.mock.calls.length).toBeGreaterThan(antes))
      expect(await screen.findByText('Pré-geração concluída.')).toBeInTheDocument()
    } finally {
      vi.useRealTimers()
    }
  })

  it('abre o BlueMap pelo backend', async () => {
    const usuario = userEvent.setup()
    const abrir = vi.spyOn(backend, 'abrirBlueMap')
    await backend.iniciarServidor()
    montar()
    const botao = await screen.findByRole('button', { name: 'Abrir mapa' })
    await waitFor(() => expect(botao).toBeEnabled())
    await usuario.click(botao)
    expect(abrir).toHaveBeenCalled()
  })

  it('sem backend, a tela ainda aparece', async () => {
    vi.mocked(obterBackend).mockRejectedValue(new Error('sem backend'))
    montar()
    expect(await screen.findByText('Não foi possível consultar o BlueMap.')).toBeInTheDocument()
  })
})
