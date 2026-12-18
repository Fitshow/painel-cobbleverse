import { act, render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { MemoryRouter } from 'react-router'

import { ErroApi, obterBackend } from '@/shared/api'
import { criarBackendSimulado, type BackendSimulado } from '@/shared/api/simulado'
import { ProvedorToasts } from '@/shared/ui'

import { MOTIVO_BACKUP_DESLIGADO, Pagina } from './Pagina'
import { INTERVALO_BACKUP_INICIO, INTERVALO_INICIO } from './useInicio'

vi.mock('@/shared/api', async (original) => ({
  ...(await original<typeof import('@/shared/api')>()),
  obterBackend: vi.fn(),
}))

let backend: BackendSimulado

beforeEach(() => {
  backend = criarBackendSimulado()
  vi.mocked(obterBackend).mockResolvedValue(backend)
})

afterEach(() => vi.useRealTimers())

function montar() {
  render(
    <ProvedorToasts>
      <MemoryRouter>
        <Pagina />
      </MemoryRouter>
    </ProvedorToasts>,
  )
}

const tabela = () => screen.findByRole('table', { name: 'Jogadores online' })

describe('página Início', () => {
  it('carregando e depois o servidor desligado, com o backup bloqueado', async () => {
    montar()
    expect(screen.getByText('Carregando o Início')).toBeInTheDocument()
    await tabela()
    expect(screen.getByText('O servidor está desligado.')).toBeInTheDocument()
    expect(
      screen.getByText(/Servidor COBBLEVERSE 1\.6\.2 · Minecraft 1\.21\.1/),
    ).toBeInTheDocument()
    const botao = screen.getByRole('button', { name: /Fazer backup agora/ })
    expect(botao).toBeDisabled()
    expect(botao).toHaveAccessibleDescription(MOTIVO_BACKUP_DESLIGADO)
    expect(screen.getByRole('group', { name: 'TPS' })).toHaveTextContent('—')
  })

  it('ao ligar, mostra os jogadores e as métricas pelo evento', async () => {
    montar()
    await tabela()
    await act(async () => backend.iniciarServidor())
    const t = await tabela()
    await waitFor(() => expect(within(t).getAllByRole('row').length).toBeGreaterThan(1))
    expect(screen.getByRole('button', { name: /Fazer backup agora/ })).toBeEnabled()
    expect(screen.getByRole('group', { name: 'TPS' })).not.toHaveTextContent('—')
  })

  it('relê a cada 5 s', async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true })
    montar()
    await tabela()
    const espiao = vi.spyOn(backend, 'jogadoresOnline')
    await act(async () => vi.advanceTimersByTimeAsync(INTERVALO_INICIO))
    expect(espiao).toHaveBeenCalledTimes(1)
  })

  it('erro ao carregar mostra o erro e tenta de novo', async () => {
    const usuario = userEvent.setup()
    const resumo = vi
      .spyOn(backend, 'resumoInicio')
      .mockRejectedValueOnce(new ErroApi('backend', 'Pasta do servidor não encontrada.'))
    montar()
    expect(await screen.findByText('Não foi possível ler o servidor')).toBeInTheDocument()
    await usuario.click(screen.getByRole('button', { name: /Tentar de novo/ }))
    await tabela()
    expect(resumo).toHaveBeenCalledTimes(2)
  })

  it('Fazer backup agora inicia uma vez, mesmo com cliques seguidos, e avisa no fim', async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true })
    const usuario = userEvent.setup({ advanceTimers: vi.advanceTimersByTime })
    await backend.iniciarServidor()
    const fazer = vi.spyOn(backend, 'fazerBackup')
    montar()
    await tabela()
    const botao = screen.getByRole('button', { name: /Fazer backup agora/ })
    await waitFor(() => expect(botao).toBeEnabled())
    await usuario.dblClick(botao)
    expect(fazer).toHaveBeenCalledTimes(1)
    expect(fazer).toHaveBeenCalledWith()
    expect(await screen.findByText('Backup iniciado.')).toBeInTheDocument()
    expect(screen.getByRole('button', { name: /Fazendo backup…/ })).toBeDisabled()
    for (let i = 0; i < 10 && !screen.queryByText('Backup concluído.'); i++) {
      await act(async () => vi.advanceTimersByTimeAsync(INTERVALO_BACKUP_INICIO))
    }
    expect(screen.getByText('Backup concluído.')).toBeInTheDocument()
  })

  it('erro do backup vira toast em português', async () => {
    const usuario = userEvent.setup()
    await backend.iniciarServidor()
    vi.spyOn(backend, 'fazerBackup').mockRejectedValueOnce(
      new ErroApi('backend', 'O Textile Backup não respondeu.'),
    )
    montar()
    await tabela()
    const botao = screen.getByRole('button', { name: /Fazer backup agora/ })
    await waitFor(() => expect(botao).toBeEnabled())
    await usuario.click(botao)
    expect(
      await screen.findByText('Não foi possível fazer o backup: O Textile Backup não respondeu.'),
    ).toBeInTheDocument()
  })
})
