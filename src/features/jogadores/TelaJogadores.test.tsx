import { act, render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'

import type { Jogador } from '@/shared/api'
import { maliciosas } from '@/test/maliciosas'

import { nomeValido } from './regras'
import { TelaJogadores } from './TelaJogadores'
import type { DadosJogadores } from './tipos'
import { tituloDaAcao } from './titulos'

const jogadorOnline: Jogador = {
  nome: 'Fulano1',
  sessaoMin: 59,
  dimensao: 'Overworld',
  bioma: null,
  time: null,
  pingMs: 15,
}

/** Três jogadores: Fulano1 é operador e Intruso está banido. */
const base: DadosJogadores = {
  estado: 'online',
  online: [
    { ...jogadorOnline, nome: 'Fulano1' },
    { ...jogadorOnline, nome: 'Visitante' },
    { ...jogadorOnline, nome: 'Jacare_' },
  ],
  listas: {
    whitelist: ['Fulano1', 'Visitante', 'Jacare_'].map((nome) => ({ nome, uuid: '' })),
    ops: [{ nome: 'Fulano1', uuid: '' }],
    banidos: [{ nome: 'Intruso', motivo: 'griefing', desde: null }],
  },
  whitelistLigada: true,
  historico: [
    { nome: 'Visitante', minutosSemana: 665 },
    { nome: 'Fulano1', minutosSemana: 860 },
    { nome: 'Intruso', minutosSemana: 40 },
  ],
}

function montar(dados: Partial<DadosJogadores> = {}) {
  const props = {
    aoAbrirAcao: vi.fn(),
    aoAlternarWhitelist: vi.fn(),
    aoAdicionar: vi.fn(),
    aoConfirmarMudanca: vi.fn(),
    aoVerSessoes: vi.fn(),
    aoMudarModo: vi.fn(),
  }
  render(<TelaJogadores dados={{ ...base, ...dados }} {...props} />)
  return props
}

const lista = (nome: string) => screen.getByRole('list', { name: nome })
const cartao = (nome: string) => screen.getByRole('region', { name: nome })
const paginas = (nome: string) => screen.getByRole('navigation', { name: `Páginas de ${nome}` })
const permissoes = (nome: string) => screen.getByRole('group', { name: `Permissões de ${nome}` })

/**
 * Simula o navegador medindo os cartões: área de `altura` x `largura` e linhas de 36 px. Devolve
 * como avisar que a janela mudou.
 */
function simularMedida(medida: { altura: number; largura: number }) {
  const avisos: (() => void)[] = []
  class Observador {
    private avisar: () => void
    constructor(avisar: () => void) {
      this.avisar = avisar
    }
    observe() {
      avisos.push(this.avisar)
      this.avisar()
    }
    disconnect() {}
  }
  vi.stubGlobal('ResizeObserver', Observador)
  vi.spyOn(HTMLElement.prototype, 'clientHeight', 'get').mockImplementation(() => medida.altura)
  vi.spyOn(HTMLElement.prototype, 'clientWidth', 'get').mockImplementation(() => medida.largura)
  vi.spyOn(Element.prototype, 'getBoundingClientRect').mockReturnValue({ height: 36 } as DOMRect)
  return () => act(() => avisos.forEach((avisar) => avisar()))
}

describe('tela Jogadores', () => {
  // Por padrão, cada cartão tem área para 5 linhas de 36 px.
  const medida = { altura: 180, largura: 300 }
  let avisar: () => void
  beforeEach(() => {
    medida.altura = 180
    medida.largura = 300
    avisar = simularMedida(medida)
  })
  afterEach(() => {
    vi.restoreAllMocks()
    vi.unstubAllGlobals()
  })

  it('mostra online, whitelist, blacklist, histórico e operadores na mesma tela', () => {
    montar()
    expect(cartao('Online agora')).toHaveTextContent('3 jogadores')
    expect(screen.getByRole('table', { name: 'Jogadores online' })).toBeInTheDocument()
    expect(within(lista('Whitelist')).getByText('Visitante')).toBeInTheDocument()
    // Quem jogou mais vem primeiro, com o tempo da semana embaixo do nome.
    const nomes = within(lista('Histórico'))
      .getAllByRole('listitem')
      .map((li) => li.textContent)
    expect(nomes[0]).toMatch(/^Fulano114 h 20 min/)
    expect(nomes[1]).toMatch(/^Visitante11 h 05 min/)
    expect(cartao('Operadores')).toHaveTextContent('1')
    // Banido fica só na blacklist, que não tem interruptor: vale sempre.
    expect(nomes).toHaveLength(2)
    expect(within(lista('Blacklist')).getByText('griefing')).toBeInTheDocument()
    expect(within(cartao('Blacklist')).queryByRole('switch')).toBeNull()
  })

  it('operadores é só para ver; a blacklist só tem Unban, em laranja', () => {
    montar()
    expect(within(lista('Operadores')).queryAllByRole('button')).toHaveLength(0)
    expect(within(cartao('Operadores')).queryByRole('textbox')).toBeNull()
    const botoes = within(lista('Blacklist')).getAllByRole('button')
    expect(botoes.map((b) => b.textContent)).toEqual(['Unban'])
    expect(botoes[0]).toHaveClass('kpi-warning')
    expect(within(permissoes('Visitante')).getByRole('button', { name: 'Promote' })).toHaveClass(
      'kpi-success',
    )
  })

  it('no histórico, Ban, Promote e Demote só valem quando fazem sentido', () => {
    montar()
    const operador = within(permissoes('Fulano1'))
    expect(operador.getByRole('button', { name: 'Ban' })).toBeEnabled()
    expect(operador.getByRole('button', { name: 'Promote' })).toBeDisabled()
    expect(operador.getByRole('button', { name: 'Demote' })).toBeEnabled()
    const comum = within(permissoes('Visitante'))
    expect(comum.getByRole('button', { name: 'Promote' })).toBeEnabled()
    expect(comum.getByRole('button', { name: 'Demote' })).toBeDisabled()
  })

  it('Ban abre o modal; Promote e Demote pedem confirmação', async () => {
    const usuario = userEvent.setup()
    const { aoAbrirAcao, aoConfirmarMudanca } = montar()
    await usuario.click(within(permissoes('Visitante')).getByRole('button', { name: 'Ban' }))
    expect(aoAbrirAcao).toHaveBeenCalledWith('ban', 'Visitante')

    await usuario.click(within(permissoes('Visitante')).getByRole('button', { name: 'Promote' }))
    let modal = screen.getByRole('dialog')
    expect(modal).toHaveTextContent('Tornar Visitante operador?')
    await usuario.click(within(modal).getByRole('button', { name: 'Cancelar' }))
    expect(aoConfirmarMudanca).not.toHaveBeenCalled()
    await usuario.click(within(permissoes('Visitante')).getByRole('button', { name: 'Promote' }))
    modal = screen.getByRole('dialog')
    // Promover dá permissão: o botão do modal é verde.
    expect(within(modal).getByRole('button', { name: 'Promover' })).toHaveClass('btn-success')
    await usuario.click(within(modal).getByRole('button', { name: 'Promover' }))
    expect(aoConfirmarMudanca).toHaveBeenCalledWith('ops', 'Visitante', true)

    await usuario.click(within(permissoes('Fulano1')).getByRole('button', { name: 'Demote' }))
    modal = screen.getByRole('dialog')
    expect(modal).toHaveTextContent('Tirar o operador de Fulano1?')
    await usuario.click(within(modal).getByRole('button', { name: 'Rebaixar' }))
    expect(aoConfirmarMudanca).toHaveBeenCalledWith('ops', 'Fulano1', false)
  })

  it('a busca do histórico filtra pelo nome e volta para a primeira página', async () => {
    const usuario = userEvent.setup()
    const historico = Array.from({ length: 12 }, (_, i) => ({
      nome: `Jogador${i + 1}`,
      minutosSemana: 100 - i,
    }))
    montar({ historico, listas: { ...base.listas, banidos: [] } })
    await usuario.click(
      within(paginas('Histórico')).getByRole('button', { name: 'Próxima página' }),
    )
    expect(paginas('Histórico')).toHaveTextContent('6–10 de 12')
    const busca = screen.getByRole('searchbox', { name: 'Pesquisar no histórico' })
    await usuario.type(busca, 'jogador1')
    // Jogador1, Jogador10, Jogador11 e Jogador12; sem diferença de maiúsculas.
    expect(paginas('Histórico')).toHaveTextContent('1–4 de 4')
    await usuario.clear(busca)
    await usuario.type(busca, 'ninguem')
    expect(screen.getByText('Nenhum jogador com esse nome.')).toBeInTheDocument()
    expect(screen.queryByRole('navigation', { name: 'Páginas de Histórico' })).toBeNull()
  })

  it('whitelist mostra 5 por página e troca com os botões e as setas', async () => {
    const usuario = userEvent.setup()
    const whitelist = Array.from({ length: 12 }, (_, i) => ({ nome: `Jogador${i + 1}`, uuid: '' }))
    montar({ listas: { ...base.listas, whitelist } })
    const nav = paginas('Whitelist')
    expect(nav).toHaveTextContent('1–5 de 12')
    expect(within(lista('Whitelist')).getByText('Jogador5')).toBeInTheDocument()
    expect(within(lista('Whitelist')).queryByText('Jogador6')).toBeNull()

    await usuario.click(within(nav).getByRole('button', { name: 'Próxima página' }))
    expect(within(lista('Whitelist')).getByText('Jogador6')).toBeInTheDocument()
    await usuario.keyboard('{ArrowRight}')
    expect(nav).toHaveTextContent('11–12 de 12')
    await usuario.keyboard('{ArrowRight}')
    expect(nav).toHaveTextContent('11–12 de 12')
    await usuario.keyboard('{ArrowLeft}')
    expect(nav).toHaveTextContent('6–10 de 12')
  })

  it('a tabela online pagina de 8 em 8; as listas, no que cabe', () => {
    const online = Array.from({ length: 9 }, (_, i) => ({
      ...jogadorOnline,
      nome: `Online${i + 1}`,
    }))
    const ops = Array.from({ length: 7 }, (_, i) => ({ nome: `Op${i + 1}`, uuid: '' }))
    montar({ online, listas: { ...base.listas, ops } })
    expect(paginas('Jogadores online')).toHaveTextContent('1–8 de 9')
    expect(screen.queryByText('Online9')).toBeNull()
    expect(cartao('Online agora')).toHaveTextContent('9 jogadores')
    expect(paginas('Operadores')).toHaveTextContent('1–5 de 7')
    expect(screen.queryByText('Op6')).toBeNull()
  })

  it('em janela alta, a tabela online mostra 8; e muda junto com a janela', () => {
    let alta = true
    const avisos: (() => void)[] = []
    vi.spyOn(window, 'matchMedia').mockImplementation(
      () =>
        ({
          get matches() {
            return alta
          },
          addEventListener: (_: string, aviso: () => void) => avisos.push(aviso),
          removeEventListener: vi.fn(),
        }) as unknown as MediaQueryList,
    )
    const online = Array.from({ length: 10 }, (_, i) => ({
      ...jogadorOnline,
      nome: `Online${i + 1}`,
    }))
    montar({ online })
    expect(paginas('Jogadores online')).toHaveTextContent('1–8 de 10')
    expect(cartao('Online agora')).toHaveClass('jogadores-online-8')
    alta = false
    act(() => avisos.forEach((aviso) => aviso()))
    expect(paginas('Jogadores online')).toHaveTextContent('1–5 de 10')
    expect(cartao('Online agora')).toHaveClass('jogadores-online-5')
  })

  it('cada cartão mostra as linhas que cabem na altura e as estica até o fim', () => {
    // Janela baixa e cartões estreitos: 120 px dão 3 linhas de 36 px; só 3 números de página.
    medida.altura = 120
    medida.largura = 150
    const whitelist = Array.from({ length: 30 }, (_, i) => ({
      nome: `Jogador${i + 1}`,
      uuid: '',
    }))
    const ops = Array.from({ length: 30 }, (_, i) => ({ nome: `Op${i + 1}`, uuid: '' }))
    montar({ listas: { ...base.listas, whitelist, ops } })
    avisar()
    expect(paginas('Whitelist')).toHaveTextContent('1–3 de 30')
    expect(
      within(paginas('Whitelist')).getAllByRole('button', { name: /^Página \d/ }),
    ).toHaveLength(3)
    // A janela cresce: 400 px dão 11 linhas, esticadas para não sobrar espaço embaixo.
    medida.altura = 400
    medida.largura = 300
    avisar()
    expect(paginas('Whitelist')).toHaveTextContent('1–11 de 30')
    expect(paginas('Operadores')).toHaveTextContent('1–11 de 30')
    expect(lista('Whitelist').style.getPropertyValue('--jogadores-linha-altura')).toBe('36.3px')
    expect(
      within(paginas('Whitelist')).getByRole('button', { name: 'Página 3' }),
    ).toBeInTheDocument()
  })

  it('a blacklist tem pesquisa como a whitelist', async () => {
    const usuario = userEvent.setup()
    const banidos = ['Intruso', 'Pirata_1', 'Pirata_2'].map((nome) => ({
      nome,
      motivo: null,
      desde: null,
    }))
    montar({ listas: { ...base.listas, banidos } })
    expect(cartao('Blacklist')).not.toHaveTextContent('Sempre ativa')
    await usuario.type(screen.getByRole('searchbox', { name: 'Pesquisar na blacklist' }), 'pirata')
    expect(within(lista('Blacklist')).getAllByRole('listitem')).toHaveLength(2)
  })

  it('mostra os estados vazios de cada cartão', () => {
    montar({
      online: [],
      listas: { whitelist: [], ops: [], banidos: [] },
      historico: [],
    })
    expect(screen.getByText('Ninguém online agora.')).toBeInTheDocument()
    expect(cartao('Online agora')).toHaveTextContent('0 jogadores')
    expect(screen.getByText('Ninguém na whitelist.')).toBeInTheDocument()
    expect(within(cartao('Operadores')).getByText('Nenhum operador.')).toBeInTheDocument()
    expect(screen.getByText('Nenhuma sessão registrada ainda.')).toBeInTheDocument()
    expect(screen.queryByRole('navigation', { name: 'Páginas de Whitelist' })).toBeNull()
  })

  it('um jogador online aparece no singular', () => {
    montar({ online: [jogadorOnline] })
    expect(cartao('Online agora')).toHaveTextContent('1 jogador')
    expect(cartao('Online agora')).not.toHaveTextContent('1 jogadores')
  })

  it('cada ação da linha online abre o modal certo', async () => {
    const usuario = userEvent.setup()
    const { aoAbrirAcao } = montar()
    const linha = screen.getByRole('group', { name: 'Ações para Visitante' })
    for (const [botao, acao] of [
      ['Teleportar', 'teleportar'],
      ['Dar item', 'dar_item'],
      ['Kick', 'kick'],
      ['Ban', 'ban'],
    ] as const) {
      await usuario.click(within(linha).getByRole('button', { name: botao }))
      expect(aoAbrirAcao).toHaveBeenLastCalledWith(acao, 'Visitante')
    }
    expect(tituloDaAcao('kick', 'Fulano1')).toBe('Expulsar Fulano1?')
  })

  it('os botões de modo de jogo ficam entre o ping e o Teleportar, na ordem A, C, S e E', async () => {
    const usuario = userEvent.setup()
    const { aoMudarModo } = montar()
    const cabecalhos = screen.getAllByRole('columnheader').map((c) => c.textContent ?? '')
    const ping = cabecalhos.findIndex((t) => t.startsWith('Ping'))
    expect(cabecalhos[ping + 1]).toBe('Modo')
    expect(cabecalhos[ping + 2]).toBe('Ações')
    const botoes = within(
      screen.getByRole('group', { name: 'Modo de jogo de Visitante' }),
    ).getAllByRole('button')
    expect(botoes.map((b) => b.textContent)).toEqual(['A', 'C', 'S', 'E'])
    expect(botoes.map((b) => b.title)).toEqual([
      'Aventura',
      'Criativo',
      'Sobrevivência',
      'Espectador',
    ])
    // Mesma classe de tamanho em todos e uma cor diferente em cada.
    expect(botoes.every((b) => b.classList.contains('jogadores-modo'))).toBe(true)
    const cores = botoes.map((b) => [...b.classList].find((c) => c.startsWith('jogadores-modo-')))
    expect(new Set(cores).size).toBe(4)
    for (const [nome, modo] of [
      ['Aventura', 'aventura'],
      ['Criativo', 'criativo'],
      ['Sobrevivência', 'sobrevivencia'],
      ['Espectador', 'espectador'],
    ] as const) {
      await usuario.click(screen.getByRole('button', { name: `Modo ${nome} para Visitante` }))
      expect(aoMudarModo).toHaveBeenLastCalledWith('Visitante', modo)
    }
    expect(aoMudarModo).toHaveBeenCalledTimes(4)
  })

  it('enquanto um modo é enviado, os quatro botões ficam desabilitados', async () => {
    const usuario = userEvent.setup()
    const aoMudarModo = vi.fn()
    render(
      <TelaJogadores
        dados={base}
        aoAbrirAcao={vi.fn()}
        aoAlternarWhitelist={vi.fn()}
        aoAdicionar={vi.fn()}
        aoConfirmarMudanca={vi.fn()}
        aoMudarModo={aoMudarModo}
        mudandoModo
      />,
    )
    const botoes = within(
      screen.getByRole('group', { name: 'Modo de jogo de Fulano1' }),
    ).getAllByRole('button')
    expect(botoes).toHaveLength(4)
    for (const botao of botoes) {
      expect(botao).toBeDisabled()
      await usuario.click(botao)
    }
    expect(aoMudarModo).not.toHaveBeenCalled()
  })

  it('sem quem mude o modo, a coluna Modo não aparece', () => {
    render(
      <TelaJogadores
        dados={base}
        aoAbrirAcao={vi.fn()}
        aoAlternarWhitelist={vi.fn()}
        aoAdicionar={vi.fn()}
        aoConfirmarMudanca={vi.fn()}
      />,
    )
    expect(screen.queryByRole('columnheader', { name: 'Modo' })).toBeNull()
    expect(screen.queryByRole('group', { name: 'Modo de jogo de Fulano1' })).toBeNull()
  })

  it('nome com HTML nos botões de modo fica como texto', () => {
    const nome = '<img src=x onerror=alert(1)>'
    montar({ online: [{ ...jogadorOnline, nome }] })
    expect(screen.getByRole('button', { name: `Modo Criativo para ${nome}` })).toBeInTheDocument()
    expect(document.querySelector('img[src="x"]')).toBeNull()
  })

  it('interruptor da whitelist avisa a mudança e apaga a lista desligada', async () => {
    const usuario = userEvent.setup()
    const { aoAlternarWhitelist } = montar()
    expect(cartao('Whitelist')).toHaveTextContent('Ligada')
    expect(cartao('Whitelist')).not.toHaveClass('jogadores-inativo')
    await usuario.click(screen.getByRole('switch', { name: 'Whitelist' }))
    expect(aoAlternarWhitelist).toHaveBeenCalledWith(false)
  })

  it('whitelist desligada fica acinzentada e não deixa adicionar nem remover', () => {
    montar({ whitelistLigada: false })
    expect(cartao('Whitelist')).toHaveClass('jogadores-inativo')
    expect(cartao('Whitelist')).toHaveTextContent('Desligada')
    for (const b of within(lista('Whitelist')).getAllByRole('button', { name: 'Remover' })) {
      expect(b).toBeDisabled()
    }
    expect(screen.getByLabelText('Nome para a whitelist')).toBeDisabled()
    expect(within(cartao('Whitelist')).getByRole('button', { name: 'Adicionar' })).toBeDisabled()
    expect(screen.getByRole('switch', { name: 'Whitelist' })).toBeEnabled()
  })

  it('adiciona com nome válido e recusa nome inválido', async () => {
    const usuario = userEvent.setup()
    const { aoAdicionar } = montar()
    const campo = screen.getByLabelText('Nome para a whitelist')
    for (const ruim of ['ab', 'Fit show', '@a']) {
      await usuario.clear(campo)
      await usuario.type(campo, `${ruim}{Enter}`)
      expect(screen.getByRole('alert')).toHaveTextContent('de 3 a 16 letras')
    }
    expect(aoAdicionar).not.toHaveBeenCalled()
    await usuario.clear(campo)
    await usuario.type(campo, 'Novo_Jogador{Enter}')
    expect(aoAdicionar).toHaveBeenCalledWith('whitelist', 'Novo_Jogador')
    expect(screen.queryByRole('alert')).toBeNull()
    expect(nomeValido('x'.repeat(17))).toBe(false)
  })

  it('remover da whitelist e Unban pedem confirmação', async () => {
    const usuario = userEvent.setup()
    const { aoConfirmarMudanca } = montar({
      listas: { ...base.listas, whitelist: [{ nome: 'Fulano1', uuid: '' }] },
    })
    await usuario.click(screen.getByRole('button', { name: 'Remover' }))
    expect(aoConfirmarMudanca).not.toHaveBeenCalled()
    let modal = screen.getByRole('dialog')
    expect(modal).toHaveTextContent('Tirar Fulano1 da whitelist?')
    await usuario.click(within(modal).getByRole('button', { name: 'Cancelar' }))
    expect(aoConfirmarMudanca).not.toHaveBeenCalled()
    await usuario.click(screen.getByRole('button', { name: 'Remover' }))
    modal = screen.getByRole('dialog')
    await usuario.click(within(modal).getByRole('button', { name: 'Remover' }))
    expect(aoConfirmarMudanca).toHaveBeenCalledWith('whitelist', 'Fulano1', false)
    await usuario.click(screen.getByRole('button', { name: 'Unban' }))
    expect(aoConfirmarMudanca).not.toHaveBeenCalledWith('banidos', 'Intruso', false)
    modal = screen.getByRole('dialog')
    expect(modal).toHaveTextContent('Desbanir Intruso?')
    // Laranja, como o botão Unban.
    const confirmar = within(modal).getByRole('button', { name: 'Unban' })
    expect(confirmar).toHaveClass('btn-warning')
    await usuario.click(confirmar)
    expect(aoConfirmarMudanca).toHaveBeenCalledWith('banidos', 'Intruso', false)
  })

  it('a confirmação espera o backend e mostra o erro sem fechar', async () => {
    const usuario = userEvent.setup()
    const { aoConfirmarMudanca } = montar()
    aoConfirmarMudanca.mockRejectedValueOnce(new Error('O servidor recusou o deop.'))
    await usuario.click(within(permissoes('Fulano1')).getByRole('button', { name: 'Demote' }))
    await usuario.click(screen.getByRole('button', { name: 'Rebaixar' }))
    const modal = await screen.findByRole('dialog')
    expect(await within(modal).findByText(/O servidor recusou o deop/)).toBeInTheDocument()
  })

  it.each([
    ['desligado', 'O servidor está desligado.'],
    ['travou', 'O servidor travou e está desligado.'],
    ['iniciando', 'O servidor está iniciando.'],
    ['parando', 'O servidor está parando.'],
  ] as const)('servidor %s: a tabela online diz por quê', (estado, texto) => {
    montar({ estado, online: [] })
    expect(screen.getByText(texto)).toBeInTheDocument()
  })

  it('o nome no histórico abre as sessões', async () => {
    const usuario = userEvent.setup()
    const { aoVerSessoes } = montar()
    await usuario.click(screen.getByRole('button', { name: 'Ver sessões de Visitante' }))
    expect(aoVerSessoes).toHaveBeenCalledWith('Visitante')
  })

  it('nomes sempre como texto', () => {
    const nomes = [...maliciosas('textoServidor'), ...maliciosas('nomesJogador')].slice(0, 10)
    const { container } = render(
      <TelaJogadores
        dados={{
          ...base,
          online: nomes.map((nome) => ({ ...jogadorOnline, nome })),
          listas: {
            whitelist: nomes.map((nome) => ({ nome, uuid: '' })),
            ops: nomes.map((nome) => ({ nome, uuid: '' })),
            banidos: [{ nome: '<b>x</b>', motivo: '<img src=x onerror=alert(1)>', desde: null }],
          },
          historico: nomes.map((nome) => ({ nome, minutosSemana: 10 })),
        }}
        aoAbrirAcao={vi.fn()}
        aoAlternarWhitelist={vi.fn()}
        aoAdicionar={vi.fn()}
        aoConfirmarMudanca={vi.fn()}
      />,
    )
    const perigoso = 'script, img[src="x"], svg[onload], b, a[href^="javascript"]'
    expect(container.querySelector(perigoso)).toBeNull()
    expect(within(lista('Blacklist')).getByText('<img src=x onerror=alert(1)>')).toBeInTheDocument()
  })
})
