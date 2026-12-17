import { render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'

import { ProvedorToasts } from '@/shared/ui'
import { maliciosas } from '@/test/maliciosas'

import { dadosExemplo } from './exemplo'
import { Pagina } from './Pagina'
import { nomeValido } from './regras'
import { TelaJogadores } from './TelaJogadores'
import type { DadosJogadores } from './tipos'
import { tituloDaAcao } from './titulos'

const jogadorOnline = dadosExemplo.online[0]

/** Três jogadores: Fulano1 é operador e Intruso está banido. */
const base: DadosJogadores = {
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
    aoRemover: vi.fn(),
  }
  render(<TelaJogadores dados={{ ...base, ...dados }} {...props} />)
  return props
}

const lista = (nome: string) => screen.getByRole('list', { name: nome })
const cartao = (nome: string) => screen.getByRole('region', { name: nome })
const paginas = (nome: string) => screen.getByRole('navigation', { name: `Páginas de ${nome}` })
const permissoes = (nome: string) => screen.getByRole('group', { name: `Permissões de ${nome}` })

function renderizarPagina() {
  render(
    <ProvedorToasts>
      <Pagina />
    </ProvedorToasts>,
  )
}

describe('tela Jogadores', () => {
  it('mostra online, whitelist, histórico, operadores e banidos na mesma tela', () => {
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
    expect(within(lista('Banidos')).getByText('griefing')).toBeInTheDocument()
  })

  it('operadores e banidos são só para ver; banidos têm Desbanir', () => {
    montar()
    expect(within(lista('Operadores')).queryAllByRole('button')).toHaveLength(0)
    expect(within(cartao('Operadores')).queryByRole('textbox')).toBeNull()
    expect(within(cartao('Banidos')).queryByRole('textbox')).toBeNull()
    expect(
      within(lista('Banidos'))
        .getAllByRole('button')
        .map((b) => b.textContent),
    ).toEqual(['Desbanir'])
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
    expect(within(permissoes('Intruso')).getByRole('button', { name: 'Ban' })).toBeDisabled()
  })

  it('Ban abre o modal; Promote e Demote pedem confirmação', async () => {
    const usuario = userEvent.setup()
    const { aoAbrirAcao, aoAdicionar, aoRemover } = montar()
    await usuario.click(within(permissoes('Visitante')).getByRole('button', { name: 'Ban' }))
    expect(aoAbrirAcao).toHaveBeenCalledWith('ban', 'Visitante')

    await usuario.click(within(permissoes('Visitante')).getByRole('button', { name: 'Promote' }))
    let modal = screen.getByRole('dialog')
    expect(modal).toHaveTextContent('Tornar Visitante operador?')
    await usuario.click(within(modal).getByRole('button', { name: 'Cancelar' }))
    expect(aoAdicionar).not.toHaveBeenCalled()
    await usuario.click(within(permissoes('Visitante')).getByRole('button', { name: 'Promote' }))
    modal = screen.getByRole('dialog')
    await usuario.click(within(modal).getByRole('button', { name: 'Promover' }))
    expect(aoAdicionar).toHaveBeenCalledWith('ops', 'Visitante')

    await usuario.click(within(permissoes('Fulano1')).getByRole('button', { name: 'Demote' }))
    modal = screen.getByRole('dialog')
    expect(modal).toHaveTextContent('Tirar o operador de Fulano1?')
    await usuario.click(within(modal).getByRole('button', { name: 'Rebaixar' }))
    expect(aoRemover).toHaveBeenCalledWith('ops', 'Fulano1')
  })

  it('a busca do histórico filtra pelo nome e volta para a primeira página', async () => {
    const usuario = userEvent.setup()
    const historico = Array.from({ length: 12 }, (_, i) => ({
      nome: `Jogador${i + 1}`,
      minutosSemana: 100 - i,
    }))
    montar({ historico })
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

  it('a tabela online pagina de 5 em 5; operadores e banidos de 3 em 3', () => {
    const online = Array.from({ length: 7 }, (_, i) => ({
      ...jogadorOnline,
      nome: `Online${i + 1}`,
    }))
    const ops = Array.from({ length: 4 }, (_, i) => ({ nome: `Op${i + 1}`, uuid: '' }))
    montar({ online, listas: { ...base.listas, ops } })
    expect(paginas('Jogadores online')).toHaveTextContent('1–5 de 7')
    expect(screen.queryByText('Online6')).toBeNull()
    expect(cartao('Online agora')).toHaveTextContent('7 jogadores')
    expect(paginas('Operadores')).toHaveTextContent('1–3 de 4')
    expect(screen.queryByText('Op4')).toBeNull()
  })

  it('o exemplo traz 15 jogadores para ver as páginas', () => {
    expect(dadosExemplo.listas.whitelist).toHaveLength(15)
    expect(dadosExemplo.historico).toHaveLength(15)
    expect(new Set(dadosExemplo.historico.map((h) => h.nome)).size).toBe(15)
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
    expect(screen.getByText('Nenhum jogador banido.')).toBeInTheDocument()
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

  it('na página, cada ação abre o modal com o título certo', async () => {
    const usuario = userEvent.setup()
    renderizarPagina()
    const linha = screen.getByRole('group', { name: 'Ações para Jacare_' })
    for (const [botao, titulo] of [
      ['Teleportar', 'Teleportar Jacare_'],
      ['Dar item', 'Dar item a Jacare_'],
      ['Kick', 'Expulsar Jacare_?'],
      ['Ban', 'Banir Jacare_?'],
    ] as const) {
      await usuario.click(within(linha).getByRole('button', { name: botao }))
      const modal = screen.getByRole('dialog')
      expect(within(modal).getByRole('heading', { name: titulo })).toBeInTheDocument()
      await usuario.click(within(modal).getByRole('button', { name: 'Fechar' }))
    }
  })

  it('na página, Kick tira da lista online e Ban leva para Banidos com o motivo', async () => {
    const usuario = userEvent.setup()
    renderizarPagina()
    await usuario.click(
      within(screen.getByRole('group', { name: 'Ações para Jacare_' })).getByRole('button', {
        name: 'Kick',
      }),
    )
    await usuario.click(screen.getByRole('button', { name: 'Expulsar Jacare_' }))
    await waitFor(() =>
      expect(screen.queryByRole('group', { name: 'Ações para Jacare_' })).toBeNull(),
    )

    await usuario.click(
      within(screen.getByRole('group', { name: 'Ações para Visitante' })).getByRole('button', {
        name: 'Ban',
      }),
    )
    await usuario.type(screen.getByLabelText('Motivo'), 'grief')
    await usuario.type(screen.getByLabelText(/Digite CONFIRMAR/), 'CONFIRMAR')
    await usuario.click(screen.getByRole('button', { name: 'Banir Visitante' }))
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull())
    // O exemplo já tem 4 banidos; o quinto fica na segunda página.
    await usuario.click(within(paginas('Banidos')).getByRole('button', { name: 'Próxima página' }))
    expect(within(lista('Banidos')).getByText('Visitante')).toBeInTheDocument()
    expect(within(lista('Banidos')).getByText('grief')).toBeInTheDocument()
    await usuario.type(screen.getByRole('searchbox'), 'Visitante')
    expect(within(permissoes('Visitante')).getByRole('button', { name: 'Ban' })).toBeDisabled()
  })

  it('na página, Promote e Demote mudam os operadores na memória', async () => {
    const usuario = userEvent.setup()
    renderizarPagina()
    await usuario.type(screen.getByRole('searchbox'), 'Fulano1')
    await usuario.click(within(permissoes('Fulano1')).getByRole('button', { name: 'Promote' }))
    await usuario.click(screen.getByRole('button', { name: 'Promover' }))
    expect(cartao('Operadores')).toHaveTextContent('5')
    expect(within(permissoes('Fulano1')).getByRole('button', { name: 'Promote' })).toBeDisabled()
    await usuario.click(within(permissoes('Fulano1')).getByRole('button', { name: 'Demote' }))
    await usuario.click(screen.getByRole('button', { name: 'Rebaixar' }))
    expect(cartao('Operadores')).toHaveTextContent('4')
  })

  it('interruptor da whitelist avisa a mudança e apaga a lista desligada', async () => {
    const usuario = userEvent.setup()
    const { aoAlternarWhitelist } = montar()
    expect(cartao('Whitelist')).toHaveTextContent('Ligada')
    expect(cartao('Whitelist')).not.toHaveClass('jogadores-inativo')
    await usuario.click(screen.getByRole('switch', { name: 'Whitelist' }))
    expect(aoAlternarWhitelist).toHaveBeenCalledWith(false)
  })

  it('whitelist desligada fica acinzentada, mas ainda deixa editar', () => {
    montar({ whitelistLigada: false })
    expect(cartao('Whitelist')).toHaveClass('jogadores-inativo')
    expect(cartao('Whitelist')).toHaveTextContent('Desligada')
    expect(within(lista('Whitelist')).getAllByRole('button', { name: 'Remover' })[0]).toBeEnabled()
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

  it('remover da whitelist pede confirmação; desbanir não', async () => {
    const usuario = userEvent.setup()
    const { aoRemover } = montar({
      listas: { ...base.listas, whitelist: [{ nome: 'Fulano1', uuid: '' }] },
    })
    await usuario.click(screen.getByRole('button', { name: 'Remover' }))
    expect(aoRemover).not.toHaveBeenCalled()
    let modal = screen.getByRole('dialog')
    expect(modal).toHaveTextContent('Tirar Fulano1 da whitelist?')
    await usuario.click(within(modal).getByRole('button', { name: 'Cancelar' }))
    expect(aoRemover).not.toHaveBeenCalled()
    await usuario.click(screen.getByRole('button', { name: 'Remover' }))
    modal = screen.getByRole('dialog')
    await usuario.click(within(modal).getByRole('button', { name: 'Remover' }))
    expect(aoRemover).toHaveBeenCalledWith('whitelist', 'Fulano1')
    await usuario.click(screen.getByRole('button', { name: 'Desbanir' }))
    expect(aoRemover).toHaveBeenCalledWith('banidos', 'Intruso')
  })

  it('a página muda as listas na memória', async () => {
    const usuario = userEvent.setup()
    renderizarPagina()
    await usuario.type(screen.getByLabelText('Nome para a whitelist'), 'Novo_1{Enter}')
    expect(paginas('Whitelist')).toHaveTextContent('1–5 de 16')
    await usuario.click(screen.getByRole('switch', { name: 'Whitelist' }))
    expect(screen.getByRole('switch', { name: 'Whitelist' })).toHaveAttribute(
      'aria-checked',
      'false',
    )
    expect(cartao('Whitelist')).toHaveTextContent('Desligada')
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
        aoRemover={vi.fn()}
      />,
    )
    const perigoso = 'script, img[src="x"], svg[onload], b, a[href^="javascript"]'
    expect(container.querySelector(perigoso)).toBeNull()
    expect(within(lista('Banidos')).getByText('<img src=x onerror=alert(1)>')).toBeInTheDocument()
  })
})
