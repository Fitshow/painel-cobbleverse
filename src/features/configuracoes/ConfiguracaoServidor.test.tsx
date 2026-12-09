import { render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'

import { obterBackend, type Backend } from '@/shared/api'
import { criarBackendSimulado } from '@/shared/api/simulado'

import { ConfiguracaoServidor } from './ConfiguracaoServidor'

vi.mock('@/shared/api', async (original) => ({
  ...(await original<typeof import('@/shared/api')>()),
  obterBackend: vi.fn(),
}))

function usar(backend: Partial<Backend>) {
  vi.mocked(obterBackend).mockResolvedValue({ ...criarBackendSimulado(), ...backend })
}

describe('ConfiguracaoServidor', () => {
  beforeEach(() => vi.clearAllMocks())

  it('mostra as propriedades lidas pelo backend', async () => {
    usar({})
    render(<ConfiguracaoServidor />)
    await userEvent.click(screen.getByRole('button', { name: 'Ler server.properties' }))
    expect(await screen.findByText('COBBLEVERSE dos amigos')).toBeInTheDocument()
  })

  it('usa a pasta digitada e mostra — nas chaves ausentes', async () => {
    const lerPropriedades = vi.fn().mockResolvedValue({ motd: 'Oi' })
    usar({ lerPropriedades })
    render(<ConfiguracaoServidor />)
    const campo = screen.getByLabelText('Pasta do servidor')
    await userEvent.clear(campo)
    await userEvent.type(campo, 'E:/Outro')
    await userEvent.click(screen.getByRole('button', { name: 'Ler server.properties' }))
    expect(lerPropriedades).toHaveBeenCalledWith('E:/Outro')
    expect((await screen.findAllByText('—')).length).toBeGreaterThan(0)
  })

  it('mostra o erro do backend', async () => {
    usar({ lerPropriedades: vi.fn().mockRejectedValue(new Error('Pasta não encontrada')) })
    render(<ConfiguracaoServidor />)
    await userEvent.click(screen.getByRole('button', { name: 'Ler server.properties' }))
    expect(await screen.findByRole('alert')).toHaveTextContent('Pasta não encontrada')
  })

  it('mostra erros que não são Error', async () => {
    usar({ lerPropriedades: vi.fn().mockRejectedValue('falhou') })
    render(<ConfiguracaoServidor />)
    await userEvent.click(screen.getByRole('button', { name: 'Ler server.properties' }))
    expect(await screen.findByRole('alert')).toHaveTextContent('falhou')
  })

  it('exibe HTML vindo do servidor como texto', async () => {
    usar({ lerPropriedades: vi.fn().mockResolvedValue({ motd: '<img src=x onerror=alert(1)>' }) })
    const { container } = render(<ConfiguracaoServidor />)
    await userEvent.click(screen.getByRole('button', { name: 'Ler server.properties' }))
    expect(await screen.findByText('<img src=x onerror=alert(1)>')).toBeInTheDocument()
    expect(container.querySelector('img')).toBeNull()
  })

  it('desabilita a leitura com a pasta vazia e explica o motivo', async () => {
    usar({})
    render(<ConfiguracaoServidor />)
    await userEvent.clear(screen.getByLabelText('Pasta do servidor'))
    const botao = screen.getByRole('button', { name: 'Ler server.properties' })
    expect(botao).toBeDisabled()
    expect(botao).toHaveAccessibleDescription('Informe a pasta do servidor.')
  })
})
