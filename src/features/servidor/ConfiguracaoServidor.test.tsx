import { render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'

import { ConfiguracaoServidor } from './ConfiguracaoServidor'
import { lerPropriedades } from './servidorApi'

vi.mock('./servidorApi', () => ({ PASTA_PADRAO: 'D:/Server Mine', lerPropriedades: vi.fn() }))

describe('ConfiguracaoServidor', () => {
  beforeEach(() => vi.clearAllMocks())

  it('mostra as propriedades lidas', async () => {
    vi.mocked(lerPropriedades).mockResolvedValue({ motd: 'COBBLEVERSE dos amigos' })
    render(<ConfiguracaoServidor />)
    await userEvent.click(screen.getByRole('button', { name: 'Ler server.properties' }))
    expect(await screen.findByText('COBBLEVERSE dos amigos')).toBeInTheDocument()
    expect(screen.getAllByText('—').length).toBeGreaterThan(0)
  })

  it('usa a pasta digitada', async () => {
    vi.mocked(lerPropriedades).mockResolvedValue({})
    render(<ConfiguracaoServidor />)
    const campo = screen.getByLabelText('Pasta do servidor')
    await userEvent.clear(campo)
    await userEvent.type(campo, 'E:/Outro')
    await userEvent.click(screen.getByRole('button', { name: 'Ler server.properties' }))
    expect(lerPropriedades).toHaveBeenCalledWith('E:/Outro')
  })

  it('mostra o erro quando a leitura falha', async () => {
    vi.mocked(lerPropriedades).mockRejectedValue(new Error('Pasta não encontrada'))
    render(<ConfiguracaoServidor />)
    await userEvent.click(screen.getByRole('button', { name: 'Ler server.properties' }))
    expect(await screen.findByRole('alert')).toHaveTextContent('Pasta não encontrada')
  })

  it('mostra erros que não são Error', async () => {
    vi.mocked(lerPropriedades).mockRejectedValue('falhou')
    render(<ConfiguracaoServidor />)
    await userEvent.click(screen.getByRole('button', { name: 'Ler server.properties' }))
    expect(await screen.findByRole('alert')).toHaveTextContent('falhou')
  })
})
