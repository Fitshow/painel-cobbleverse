import { act, render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'

import { ErroApi, obterBackend } from '@/shared/api'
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

const cartao = (nome: string) => screen.getByRole('region', { name: nome })
const lista = (nome: string) => screen.getByRole('list', { name: nome })
const permissoes = (nome: string) => screen.getByRole('group', { name: `Permissões de ${nome}` })
const pronta = () => screen.findByRole('region', { name: 'Operadores' })

async function procurarNoHistorico(usuario: ReturnType<typeof userEvent.setup>, nome: string) {
  const busca = screen.getByRole('searchbox', { name: 'Pesquisar no histórico' })
  await usuario.clear(busca)
  await usuario.type(busca, nome)
}

async function confirmar(usuario: ReturnType<typeof userEvent.setup>, botao: string) {
  await usuario.click(within(screen.getByRole('dialog')).getByRole('button', { name: botao }))
  await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull())
}

describe('página Jogadores', () => {
  it('carrega as listas, a semana e o servidor desligado', async () => {
    montar()
    expect(screen.getByText('Carregando os jogadores')).toBeInTheDocument()
    await pronta()
    expect(cartao('Operadores')).toHaveTextContent('6')
    expect(cartao('Blacklist')).toHaveTextContent('6')
    expect(screen.getByText('O servidor está desligado.')).toBeInTheDocument()
    expect(cartao('Whitelist')).toHaveTextContent('Ligada')
  })

  it('ao ligar, a tabela online chega pelo backend', async () => {
    montar()
    await pronta()
    await act(async () => backend.iniciarServidor())
    expect(await screen.findByRole('group', { name: 'Ações para Jacare_' })).toBeInTheDocument()
    expect(cartao('Online agora')).toHaveTextContent('3 jogadores')
  })

  it('os botões de modo de jogo mandam o gamemode e avisam', async () => {
    const usuario = userEvent.setup()
    const modo = vi.spyOn(backend, 'definirModoJogo')
    montar()
    await pronta()
    await act(async () => backend.iniciarServidor())
    await usuario.click(await screen.findByRole('button', { name: 'Modo Criativo para Jacare_' }))
    expect(modo).toHaveBeenCalledWith('Jacare_', 'criativo')
    expect(await screen.findByText('Jacare_ agora está no modo Criativo.')).toBeInTheDocument()
  })

  it('erro ao mudar o modo de jogo vira aviso', async () => {
    const usuario = userEvent.setup()
    vi.spyOn(backend, 'definirModoJogo').mockRejectedValueOnce(
      new ErroApi('backend', 'O servidor não respondeu.'),
    )
    montar()
    await pronta()
    await act(async () => backend.iniciarServidor())
    await usuario.click(await screen.findByRole('button', { name: 'Modo Espectador para Fulano1' }))
    expect(
      await screen.findByText(/Não foi possível mudar o modo de jogo: O servidor não respondeu\./),
    ).toBeInTheDocument()
  })

  it('erro ao carregar e Tentar de novo', async () => {
    const usuario = userEvent.setup()
    const listas = vi
      .spyOn(backend, 'listasJogadores')
      .mockRejectedValueOnce(new ErroApi('backend', 'Não foi possível ler o ops.json.'))
    montar()
    expect(await screen.findByText('Não foi possível ler os jogadores')).toBeInTheDocument()
    expect(screen.getByText(/ops\.json/)).toBeInTheDocument()
    await usuario.click(screen.getByRole('button', { name: /Tentar de novo/ }))
    await pronta()
    expect(listas).toHaveBeenCalledTimes(2)
  })

  it('Promote e Demote chamam o backend, com toast, e relêem as listas', async () => {
    const usuario = userEvent.setup()
    const acao = vi.spyOn(backend, 'acaoJogador')
    montar()
    await pronta()
    await procurarNoHistorico(usuario, 'Fulano1')
    await usuario.click(within(permissoes('Fulano1')).getByRole('button', { name: 'Promote' }))
    expect(acao).not.toHaveBeenCalled()
    await confirmar(usuario, 'Promover')
    expect(acao).toHaveBeenCalledWith('op', 'Fulano1')
    expect(await screen.findByText('Fulano1 agora é operador.')).toBeInTheDocument()
    await waitFor(() => expect(cartao('Operadores')).toHaveTextContent('7'))
    await usuario.click(within(permissoes('Fulano1')).getByRole('button', { name: 'Demote' }))
    await confirmar(usuario, 'Rebaixar')
    expect(acao).toHaveBeenLastCalledWith('deop', 'Fulano1')
    await waitFor(() => expect(cartao('Operadores')).toHaveTextContent('6'))
  })

  it('adicionar à whitelist chama o backend e o novo nome entra no histórico com 0 min', async () => {
    const usuario = userEvent.setup()
    const acao = vi.spyOn(backend, 'acaoJogador')
    montar()
    await pronta()
    await usuario.type(screen.getByLabelText('Nome para a whitelist'), 'Novato_1{Enter}')
    expect(acao).toHaveBeenCalledWith('whitelist_adicionar', 'Novato_1')
    expect(await screen.findByText('Novato_1 entrou na whitelist.')).toBeInTheDocument()
    await procurarNoHistorico(usuario, 'Novato_1')
    await waitFor(() => expect(within(lista('Histórico')).getByText('0 min')).toBeInTheDocument())
  })

  it('remover da whitelist e Unban chamam o backend; o Unban devolve à whitelist', async () => {
    const usuario = userEvent.setup()
    const acao = vi.spyOn(backend, 'acaoJogador')
    montar()
    await pronta()
    const remover = within(within(lista('Whitelist')).getByText('Fulano1').closest('li')!)
    await usuario.click(remover.getByRole('button', { name: 'Remover' }))
    await confirmar(usuario, 'Remover')
    expect(acao).toHaveBeenCalledWith('whitelist_remover', 'Fulano1')
    await waitFor(() => expect(within(lista('Whitelist')).queryByText('Fulano1')).toBeNull())

    const banido = within(within(lista('Blacklist')).getByText('Cacto99').closest('li')!)
    await usuario.click(banido.getByRole('button', { name: 'Unban' }))
    await confirmar(usuario, 'Unban')
    expect(acao).toHaveBeenLastCalledWith('pardon', 'Cacto99')
    expect(
      await screen.findByText('Cacto99 foi desbanido e voltou para a whitelist.'),
    ).toBeVisible()
    // Volta no fim da whitelist (34 de novo, depois de tirar o Fulano1).
    await waitFor(() =>
      expect(screen.getByRole('navigation', { name: 'Páginas de Whitelist' })).toHaveTextContent(
        'de 34',
      ),
    )
    expect(within(lista('Blacklist')).queryByText('Cacto99')).toBeNull()
  })

  it('banir um operador pelo histórico tira o operador e a whitelist', async () => {
    const usuario = userEvent.setup()
    montar()
    await pronta()
    await procurarNoHistorico(usuario, 'Raio_Azul')
    await usuario.click(within(permissoes('Raio_Azul')).getByRole('button', { name: 'Ban' }))
    await usuario.type(screen.getByLabelText(/Digite CONFIRMAR/), 'CONFIRMAR')
    await confirmar(usuario, 'Banir Raio_Azul')
    await waitFor(() => expect(cartao('Operadores')).toHaveTextContent('5'))
    expect(within(lista('Operadores')).queryByText('Raio_Azul')).toBeNull()
    expect(within(lista('Whitelist')).queryByText('Raio_Azul')).toBeNull()
    expect(within(lista('Blacklist')).getByText('Raio_Azul')).toBeInTheDocument()
  })

  it('kick com o servidor ligado tira da lista online', async () => {
    const usuario = userEvent.setup()
    await backend.iniciarServidor()
    montar()
    const linha = await screen.findByRole('group', { name: 'Ações para Jacare_' })
    await usuario.click(within(linha).getByRole('button', { name: 'Kick' }))
    await confirmar(usuario, 'Expulsar Jacare_')
    await waitFor(() =>
      expect(screen.queryByRole('group', { name: 'Ações para Jacare_' })).toBeNull(),
    )
  })

  it('o interruptor da whitelist grava pelo backend e mostra o resultado', async () => {
    const usuario = userEvent.setup()
    const definir = vi.spyOn(backend, 'definirWhitelist')
    montar()
    await pronta()
    await usuario.click(screen.getByRole('switch', { name: 'Whitelist' }))
    expect(definir).toHaveBeenCalledWith(false)
    expect(await screen.findByText('Whitelist desligada (simulado)')).toBeInTheDocument()
    await waitFor(() => expect(cartao('Whitelist')).toHaveTextContent('Desligada'))
  })

  it('erros do backend viram toast e a lista não muda', async () => {
    const usuario = userEvent.setup()
    vi.spyOn(backend, 'acaoJogador').mockRejectedValueOnce(
      new ErroApi('backend', 'Não foi possível achar o UUID desse jogador.'),
    )
    vi.spyOn(backend, 'definirWhitelist').mockRejectedValueOnce(
      new ErroApi('backend', 'Não foi possível gravar o server.properties.'),
    )
    montar()
    await pronta()
    await usuario.type(screen.getByLabelText('Nome para a whitelist'), 'Novato_2{Enter}')
    expect(
      await screen.findByText(
        'Não foi possível mudar a lista: Não foi possível achar o UUID desse jogador.',
      ),
    ).toBeInTheDocument()
    await usuario.click(screen.getByRole('switch', { name: 'Whitelist' }))
    expect(
      await screen.findByText(
        'Não foi possível mudar a whitelist: Não foi possível gravar o server.properties.',
      ),
    ).toBeInTheDocument()
    expect(cartao('Whitelist')).toHaveTextContent('Ligada')
  })

  it('o nome no histórico abre as sessões da semana por dia', async () => {
    const usuario = userEvent.setup()
    const sessoes = vi.spyOn(backend, 'sessoesJogador')
    montar()
    await pronta()
    // Raio_Azul tem mais de 2 h na semana: duas sessões, em dois dias.
    await procurarNoHistorico(usuario, 'Raio_Azul')
    await usuario.click(screen.getByRole('button', { name: 'Ver sessões de Raio_Azul' }))
    const modal = screen.getByRole('dialog')
    expect(within(modal).getByText('Sessões de Raio_Azul nesta semana')).toBeInTheDocument()
    expect(await within(modal).findByRole('list', { name: 'Sessões de Raio_Azul' })).toBeVisible()
    expect(sessoes).toHaveBeenCalledWith('Raio_Azul')
    expect(within(modal).getByText('19:00 – 21:00')).toBeInTheDocument()
    expect(within(modal).getAllByText(/^(Seg|Ter|Qua|Qui|Sex|Sáb|Dom), \d{2}\/\d{2}$/).length).toBe(
      2,
    )
    await usuario.click(within(modal).getByRole('button', { name: 'Fechar' }))
    expect(screen.queryByRole('dialog')).toBeNull()
  })

  it('sessões: erro com Tentar de novo e semana vazia', async () => {
    const usuario = userEvent.setup()
    vi.spyOn(backend, 'sessoesJogador')
      .mockRejectedValueOnce(new ErroApi('backend', 'O histórico de sessões está ilegível.'))
      .mockResolvedValueOnce([])
    montar()
    await pronta()
    await procurarNoHistorico(usuario, 'Fulano1')
    await usuario.click(screen.getByRole('button', { name: 'Ver sessões de Fulano1' }))
    expect(await screen.findByText('Não foi possível ler as sessões')).toBeInTheDocument()
    await usuario.click(screen.getByRole('button', { name: /Tentar de novo/ }))
    expect(await screen.findByText('Nenhuma sessão nesta semana.')).toBeInTheDocument()
  })
})
