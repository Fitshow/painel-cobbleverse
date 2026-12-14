import { render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'

import { obterBackend, type Backend } from '@/shared/api'
import { criarBackendSimulado } from '@/shared/api/simulado'
import { configExemplo } from '@/shared/api/simulado/dados'

import { ConfiguracaoServidor } from './ConfiguracaoServidor'

vi.mock('@/shared/api', async (original) => ({
  ...(await original<typeof import('@/shared/api')>()),
  obterBackend: vi.fn(),
}))

function usar(backend: Partial<Backend>) {
  vi.mocked(obterBackend).mockResolvedValue({ ...criarBackendSimulado(), ...backend })
}

/** Abre a tela e espera a pasta da configuração aparecer. */
async function abrir() {
  const tela = render(<ConfiguracaoServidor />)
  await screen.findByDisplayValue(configExemplo.pastaServidor)
  return tela
}

describe('ConfiguracaoServidor', () => {
  beforeEach(() => vi.clearAllMocks())

  it('lê da pasta que está na configuração do app', async () => {
    const lerPropriedades = vi.fn().mockResolvedValue({ motd: 'Oi' })
    usar({ lerPropriedades })
    await abrir()
    await userEvent.click(screen.getByRole('button', { name: 'Ler server.properties' }))
    expect(lerPropriedades).toHaveBeenCalledWith(configExemplo.pastaServidor)
  })

  it('avisa quando não há pasta do servidor ao lado do app', async () => {
    usar({ obterConfig: vi.fn().mockResolvedValue({ ...configExemplo, pastaServidor: '' }) })
    render(<ConfiguracaoServidor />)
    expect(await screen.findByRole('alert')).toHaveTextContent('Não achei a pasta "servidor"')
    expect(screen.getByRole('button', { name: 'Ler server.properties' })).toBeDisabled()
  })

  it.each([[new Error('Sem configuração')], ['Sem configuração']])(
    'mostra o erro ao ler a configuração',
    async (erro) => {
      usar({ obterConfig: vi.fn().mockRejectedValue(erro) })
      render(<ConfiguracaoServidor />)
      expect(await screen.findByRole('alert')).toHaveTextContent('Sem configuração')
    },
  )

  it('mostra as propriedades lidas pelo backend', async () => {
    usar({})
    await abrir()
    await userEvent.click(screen.getByRole('button', { name: 'Ler server.properties' }))
    expect(await screen.findByText('COBBLEVERSE dos amigos')).toBeInTheDocument()
  })

  it('usa a pasta digitada e mostra — nas chaves ausentes', async () => {
    const lerPropriedades = vi.fn().mockResolvedValue({ motd: 'Oi' })
    usar({ lerPropriedades })
    await abrir()
    const campo = screen.getByLabelText('Pasta do servidor')
    await userEvent.clear(campo)
    await userEvent.type(campo, 'E:/Outro')
    await userEvent.click(screen.getByRole('button', { name: 'Ler server.properties' }))
    expect(lerPropriedades).toHaveBeenCalledWith('E:/Outro')
    expect((await screen.findAllByText('—')).length).toBeGreaterThan(0)
  })

  it('mostra o erro do backend', async () => {
    usar({ lerPropriedades: vi.fn().mockRejectedValue(new Error('Pasta não encontrada')) })
    await abrir()
    await userEvent.click(screen.getByRole('button', { name: 'Ler server.properties' }))
    expect(await screen.findByRole('alert')).toHaveTextContent('Pasta não encontrada')
  })

  it('mostra erros que não são Error', async () => {
    usar({ lerPropriedades: vi.fn().mockRejectedValue('falhou') })
    await abrir()
    await userEvent.click(screen.getByRole('button', { name: 'Ler server.properties' }))
    expect(await screen.findByRole('alert')).toHaveTextContent('falhou')
  })

  it('exibe HTML vindo do servidor como texto', async () => {
    usar({ lerPropriedades: vi.fn().mockResolvedValue({ motd: '<img src=x onerror=alert(1)>' }) })
    const { container } = await abrir()
    await userEvent.click(screen.getByRole('button', { name: 'Ler server.properties' }))
    expect(await screen.findByText('<img src=x onerror=alert(1)>')).toBeInTheDocument()
    expect(container.querySelector('img')).toBeNull()
  })

  it('desabilita a leitura com a pasta vazia e explica o motivo', async () => {
    usar({})
    await abrir()
    await userEvent.clear(screen.getByLabelText('Pasta do servidor'))
    const botao = screen.getByRole('button', { name: 'Ler server.properties' })
    expect(botao).toBeDisabled()
    expect(botao).toHaveAccessibleDescription('Informe a pasta do servidor.')
  })
})
