import { render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'

import { ErroApi, obterBackend } from '@/shared/api'
import { criarBackendSimulado, type BackendSimulado } from '@/shared/api/simulado'
import { ProvedorToasts } from '@/shared/ui'
import { maliciosas } from '@/test/maliciosas'

import { Pagina } from './Pagina'

vi.mock('@/shared/api', async (original) => ({
  ...(await original<typeof import('@/shared/api')>()),
  obterBackend: vi.fn(),
}))

/** URL falsa, no formato que o Discord dá: nunca a de verdade. */
const URL_FALSA = 'https://discord.com/api/webhooks/123456789012345678/TokenFalso_de-Teste'

let backend: BackendSimulado

beforeEach(() => {
  backend = criarBackendSimulado()
  vi.mocked(obterBackend).mockResolvedValue(backend)
})

afterEach(() => {
  vi.restoreAllMocks()
})

function montar() {
  render(
    <ProvedorToasts>
      <Pagina />
    </ProvedorToasts>,
  )
}

const cartao = (nome: string) => screen.getByRole('region', { name: nome })
const campoWebhook = () => screen.getByLabelText('Webhook do Discord')

describe('tela Rede e Acesso', () => {
  it('mostra os três endereços e copia cada um', async () => {
    const usuario = userEvent.setup()
    montar()
    const radmin = await screen.findByRole('region', { name: 'IP do Radmin (amigos)' })
    expect(radmin).toHaveTextContent('26.10.20.30:25565')
    expect(cartao('IP local (mesma casa)')).toHaveTextContent('192.168.0.10:25565')
    expect(cartao('Mapa BlueMap')).toHaveTextContent('http://26.10.20.30:8100')
    await usuario.click(within(radmin).getByRole('button', { name: /Copiar IP do Radmin/ }))
    expect(await navigator.clipboard.readText()).toBe('26.10.20.30:25565')
    await usuario.click(
      within(cartao('Mapa BlueMap')).getByRole('button', { name: /Copiar Mapa BlueMap/ }),
    )
    expect(await navigator.clipboard.readText()).toBe('http://26.10.20.30:8100')
  })

  it('testa as portas de novo e mostra quando e por qual rede', async () => {
    const usuario = userEvent.setup()
    const acesso = vi.spyOn(backend, 'acessoAmigos')
    montar()
    const portas = await screen.findByRole('list', { name: 'Portas' })
    // Desligado, as duas portas estão fechadas.
    expect(within(portas).getAllByText('Fechada')).toHaveLength(2)
    expect(portas).toHaveTextContent('25565 · Minecraft')
    expect(portas).toHaveTextContent('8100 · BlueMap')
    expect(cartao('Testar portas')).toHaveTextContent(
      /Último teste: hoje às \d{2}:\d{2}, pela rede Radmin \(26\.10\.20\.30\)\./,
    )
    await backend.iniciarServidor()
    await usuario.click(screen.getByRole('button', { name: 'Testar agora' }))
    await waitFor(() => expect(within(portas).getAllByText('Aberta')).toHaveLength(2))
    expect(acesso).toHaveBeenCalledTimes(2)
  })

  it('usa a porta do jogo do server.properties nos endereços e no teste', async () => {
    const original = backend.acessoAmigos.bind(backend)
    vi.spyOn(backend, 'acessoAmigos').mockImplementation(async () => {
      const a = await original()
      return {
        ...a,
        portaJogo: 25566,
        portas: a.portas.map((p) => (p.porta === 25565 ? { ...p, porta: 25566 } : p)),
      }
    })
    montar()
    const portas = await screen.findByRole('list', { name: 'Portas' })
    expect(portas).toHaveTextContent('25566 · Minecraft')
    expect(portas).toHaveTextContent('8100 · BlueMap')
    expect(cartao('IP do Radmin (amigos)')).toHaveTextContent('26.10.20.30:25566')
    expect(cartao('IP local (mesma casa)')).toHaveTextContent('192.168.0.10:25566')
  })

  it('copia a mensagem pronta para os amigos', async () => {
    const usuario = userEvent.setup()
    montar()
    await screen.findByText('Servidor COBBLEVERSE dos amigos')
    await usuario.click(
      within(cartao('Mensagem pronta para os amigos')).getByRole('button', {
        name: /Copiar a mensagem/,
      }),
    )
    const copiada = await navigator.clipboard.readText()
    expect(copiada).toBe(cartao('Mensagem pronta para os amigos').querySelector('pre')?.textContent)
    expect(copiada.split('\n')[0]).toBe('Servidor COBBLEVERSE dos amigos')
    expect(copiada).toContain('- Chunk Loaders 1.2.9')
  })

  it('edita o título e o recado; o meio continua o do servidor', async () => {
    const usuario = userEvent.setup()
    const salvar = vi.spyOn(backend, 'salvarMensagemAmigos')
    montar()
    await screen.findByText('Servidor COBBLEVERSE dos amigos')
    await usuario.click(screen.getByRole('button', { name: 'Editar a mensagem para os amigos' }))
    const modal = screen.getByRole('dialog')
    const titulo = within(modal).getByLabelText('Título')
    await usuario.clear(titulo)
    // Título vazio: não salva.
    expect(within(modal).getByRole('button', { name: 'Salvar' })).toBeDisabled()
    expect(within(modal).getByRole('alert')).toHaveTextContent('Escreva o título.')
    await usuario.type(titulo, 'Servidor da galera')
    await usuario.type(within(modal).getByLabelText(/Recado no fim/), 'Jogamos às 20h')
    const previa = within(modal).getByLabelText('Prévia da mensagem')
    expect(previa).toHaveTextContent(/^Servidor da galera/)
    expect(previa).toHaveTextContent('Endereço (Radmin VPN): 26.10.20.30:25565')
    expect(previa).toHaveTextContent(/Jogamos às 20h$/)
    await usuario.click(within(modal).getByRole('button', { name: 'Salvar' }))
    expect(salvar).toHaveBeenCalledWith('Servidor da galera', 'Jogamos às 20h')
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull())
    expect(screen.getByText('Mensagem para os amigos salva.')).toBeInTheDocument()
    await usuario.click(screen.getByRole('button', { name: /Copiar a mensagem/ }))
    const copiada = await navigator.clipboard.readText()
    expect(copiada.split('\n')[0]).toBe('Servidor da galera')
    expect(copiada.endsWith('\n\nJogamos às 20h')).toBe(true)
  })

  it('recado com linhas demais não salva; erro do backend vira toast', async () => {
    const usuario = userEvent.setup()
    vi.spyOn(backend, 'salvarMensagemAmigos').mockRejectedValueOnce(
      new ErroApi('backend', 'Disco cheio.'),
    )
    montar()
    await screen.findByText('Servidor COBBLEVERSE dos amigos')
    await usuario.click(screen.getByRole('button', { name: 'Editar a mensagem para os amigos' }))
    const modal = screen.getByRole('dialog')
    const recado = within(modal).getByLabelText(/Recado no fim/)
    await usuario.type(recado, 'a{Enter}'.repeat(9))
    expect(within(modal).getByRole('button', { name: 'Salvar' })).toBeDisabled()
    await usuario.clear(recado)
    // Texto do servidor como HTML nunca vira elemento.
    await usuario.type(recado, '<img src=x onerror=alert(1)>')
    expect(modal.querySelector('img')).toBeNull()
    await usuario.click(within(modal).getByRole('button', { name: 'Salvar' }))
    expect(
      await screen.findByText(/Não foi possível salvar a mensagem: Disco cheio./),
    ).toBeInTheDocument()
    expect(screen.getByRole('dialog')).toBeInTheDocument()
    await usuario.click(
      within(screen.getByRole('dialog')).getByRole('button', { name: 'Cancelar' }),
    )
    expect(screen.queryByRole('dialog')).toBeNull()
  })

  it('sem a Radmin, explica e não deixa copiar o que não existe', async () => {
    vi.spyOn(backend, 'acessoAmigos').mockResolvedValue({
      enderecos: { radmin: null, local: null },
      portas: [],
      portaJogo: 25565,
      detalhes: 'Endereço: ligue a Radmin VPN no PC do servidor para ver o IP.',
      textos: { titulo: 'Servidor da galera', recado: '' },
    })
    montar()
    const radmin = await screen.findByRole('region', { name: 'IP do Radmin (amigos)' })
    expect(radmin).toHaveTextContent('Ligue a Radmin VPN neste PC.')
    expect(within(radmin).getByRole('button', { name: 'Copiar' })).toBeDisabled()
    expect(cartao('IP local (mesma casa)')).toHaveTextContent('Não foi possível achar o IP')
    expect(cartao('Testar portas')).toHaveTextContent('As portas são testadas por ela.')
    expect(screen.queryByText(/Último teste/)).toBeNull()
  })

  it('erro ao ler a rede: mostra o erro e tenta de novo', async () => {
    const usuario = userEvent.setup()
    const acesso = vi
      .spyOn(backend, 'acessoAmigos')
      .mockRejectedValueOnce(new ErroApi('backend', 'Sem permissão para ler a rede.'))
    montar()
    expect(await screen.findByText('Sem permissão para ler a rede.')).toBeInTheDocument()
    await usuario.click(screen.getByRole('button', { name: /Tentar de novo/ }))
    expect(await screen.findByRole('heading', { name: 'Testar portas' })).toBeInTheDocument()
    expect(acesso).toHaveBeenCalledTimes(2)
  })

  it('falha no Testar agora vira toast e mantém o último resultado', async () => {
    const usuario = userEvent.setup()
    montar()
    await screen.findByRole('list', { name: 'Portas' })
    vi.spyOn(backend, 'acessoAmigos').mockRejectedValueOnce(
      new ErroApi('backend', 'A Radmin caiu.'),
    )
    await usuario.click(screen.getByRole('button', { name: 'Testar agora' }))
    expect(
      await screen.findByText(/Não foi possível testar as portas: A Radmin caiu\./),
    ).toBeInTheDocument()
    expect(screen.getByRole('list', { name: 'Portas' })).toBeInTheDocument()
  })
})

describe('Discord na tela Rede e Acesso', () => {
  it('salva o webhook, limpa o campo e nunca mostra a URL de volta', async () => {
    const usuario = userEvent.setup()
    const definir = vi.spyOn(backend, 'definirWebhookDiscord')
    montar()
    const campo = await waitFor(() => campoWebhook())
    // Campo de senha: a URL não aparece nem enquanto é digitada.
    expect(campo).toHaveAttribute('type', 'password')
    expect(screen.getByRole('button', { name: 'Testar' })).toBeDisabled()
    await usuario.type(campo, URL_FALSA)
    await usuario.click(screen.getByRole('button', { name: 'Salvar' }))
    expect(definir).toHaveBeenCalledWith(URL_FALSA)
    expect(await screen.findByText('Webhook salvo')).toBeInTheDocument()
    expect(screen.getByText('Webhook do Discord salvo.')).toBeInTheDocument()
    expect(screen.queryByLabelText('Webhook do Discord')).toBeNull()
    expect(document.body.innerHTML).not.toContain('TokenFalso')
    expect(document.body.innerHTML).not.toContain('123456789012345678')
    expect(screen.getByLabelText('Endereço do webhook, escondido')).toHaveTextContent('••••')
  })

  it('recusa URL que não é de webhook do Discord sem chamar o backend', async () => {
    const usuario = userEvent.setup()
    const definir = vi.spyOn(backend, 'definirWebhookDiscord')
    montar()
    const campo = await waitFor(() => campoWebhook())
    for (const ruim of [
      'http://discord.com/api/webhooks/1/abc',
      'https://discord.com.evil.com/api/webhooks/1/abc',
      'https://evil.com/https://discord.com/api/webhooks/1/abc',
      ...maliciosas('textoServidor').slice(0, 3),
    ]) {
      // Colar, como quem copia a URL: digitar tecla por tecla deixava o teste lento.
      await usuario.clear(campo)
      await usuario.click(campo)
      await usuario.paste(ruim.slice(0, 200))
      await usuario.click(screen.getByRole('button', { name: 'Salvar' }))
      expect(screen.getByRole('alert')).toHaveTextContent('Use a URL do webhook copiada do Discord')
    }
    expect(definir).not.toHaveBeenCalled()
  })

  it('erro do backend ao salvar vira toast e o webhook continua sem salvar', async () => {
    const usuario = userEvent.setup()
    vi.spyOn(backend, 'definirWebhookDiscord').mockRejectedValueOnce(
      new ErroApi('backend', 'O Gerenciador de Credenciais recusou.'),
    )
    montar()
    await usuario.type(await waitFor(() => campoWebhook()), URL_FALSA)
    await usuario.click(screen.getByRole('button', { name: 'Salvar' }))
    expect(
      await screen.findByText(
        /Não foi possível salvar o webhook: O Gerenciador de Credenciais recusou\./,
      ),
    ).toBeInTheDocument()
    expect(screen.queryByText('Webhook salvo')).toBeNull()
  })

  it('com o webhook salvo: testa, muda os avisos e remove com confirmação', async () => {
    const usuario = userEvent.setup()
    await backend.definirWebhookDiscord(URL_FALSA)
    const testar = vi.spyOn(backend, 'testarDiscord')
    const avisos = vi.spyOn(backend, 'salvarAvisosDiscord')
    const definir = vi.spyOn(backend, 'definirWebhookDiscord')
    montar()
    expect(await screen.findByText('Webhook salvo')).toBeInTheDocument()

    await usuario.click(screen.getByRole('button', { name: 'Testar' }))
    expect(testar).toHaveBeenCalledTimes(1)
    expect(await screen.findByText('Mensagem de teste enviada ao Discord.')).toBeInTheDocument()

    const travou = screen.getByRole('switch', { name: 'Servidor travou' })
    expect(travou).toHaveAttribute('aria-checked', 'true')
    await usuario.click(travou)
    expect(avisos).toHaveBeenCalledWith({
      ligou: true,
      desligou: true,
      travou: false,
      backupConcluido: true,
      backupFalhou: true,
    })
    await waitFor(() => expect(travou).toHaveAttribute('aria-checked', 'false'))

    await usuario.click(screen.getByRole('button', { name: 'Remover' }))
    const modal = screen.getByRole('dialog')
    expect(modal).toHaveTextContent('Remover o webhook do Discord?')
    await usuario.click(within(modal).getByRole('button', { name: 'Remover' }))
    expect(definir).toHaveBeenCalledWith(null)
    expect(await waitFor(() => campoWebhook())).toHaveValue('')
  })

  it('avisa de backup e edita a mensagem de cada aviso', async () => {
    const usuario = userEvent.setup()
    const salvar = vi.spyOn(backend, 'salvarTextoAvisoDiscord')
    montar()
    const lista = await screen.findByRole('list', { name: 'Quando avisar' })
    expect(within(lista).getAllByRole('switch')).toHaveLength(5)
    expect(within(lista).getByRole('switch', { name: 'Backup concluído' })).toBeInTheDocument()
    expect(within(lista).getByRole('switch', { name: 'Backup falhou' })).toBeInTheDocument()

    await usuario.click(
      screen.getByRole('button', { name: 'Editar a mensagem do aviso Backup concluído' }),
    )
    let modal = screen.getByRole('dialog')
    expect(modal).toHaveTextContent('Mensagem do aviso: Backup concluído')
    // Texto padrão: não há o que restaurar.
    expect(within(modal).queryByRole('button', { name: 'Voltar ao texto padrão' })).toBeNull()
    const campo = within(modal).getByLabelText('Mensagem')
    await usuario.clear(campo)
    expect(within(modal).getByRole('button', { name: 'Salvar' })).toBeDisabled()
    await usuario.type(campo, 'Backup feito, pode jogar!')
    await usuario.click(within(modal).getByRole('button', { name: 'Salvar' }))
    expect(salvar).toHaveBeenCalledWith('backupConcluido', 'Backup feito, pode jogar!')
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull())
    expect(within(lista).getByText('Backup feito, pode jogar!')).toBeInTheDocument()

    await usuario.click(
      screen.getByRole('button', { name: 'Editar a mensagem do aviso Backup concluído' }),
    )
    modal = screen.getByRole('dialog')
    await usuario.click(within(modal).getByRole('button', { name: 'Voltar ao texto padrão' }))
    expect(salvar).toHaveBeenLastCalledWith('backupConcluido', null)
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull())
    expect(within(lista).getByText(/Backup do mundo COBBLEVERSE concluído/)).toBeInTheDocument()
  })

  it('erro ao salvar a mensagem de um aviso vira toast e o modal fica aberto', async () => {
    const usuario = userEvent.setup()
    vi.spyOn(backend, 'salvarTextoAvisoDiscord').mockRejectedValueOnce(
      new ErroApi('backend', 'O texto passa de 5 linhas.'),
    )
    montar()
    await usuario.click(
      await screen.findByRole('button', { name: 'Editar a mensagem do aviso Servidor ligou' }),
    )
    await usuario.click(within(screen.getByRole('dialog')).getByRole('button', { name: 'Salvar' }))
    expect(
      await screen.findByText(/Não foi possível salvar a mensagem do aviso: O texto passa/),
    ).toBeInTheDocument()
    expect(screen.getByRole('dialog')).toBeInTheDocument()
  })

  it('erro ao ler o Discord aparece só no bloco dele', async () => {
    vi.spyOn(backend, 'statusDiscord').mockRejectedValue(new ErroApi('backend', 'Cofre fechado.'))
    montar()
    expect(await screen.findByText('Cofre fechado.')).toBeInTheDocument()
    expect(await screen.findByRole('heading', { name: 'Testar portas' })).toBeInTheDocument()
  })
})
