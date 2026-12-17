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

function montar(dados: Partial<DadosJogadores> = {}) {
  const props = {
    aoAbrirAcao: vi.fn(),
    aoAlternarWhitelist: vi.fn(),
    aoAdicionar: vi.fn(),
    aoRemover: vi.fn(),
  }
  render(<TelaJogadores dados={{ ...dadosExemplo, ...dados }} {...props} />)
  return props
}

const lista = (nome: string) => screen.getByRole('list', { name: nome })
const cartao = (nome: string) => screen.getByRole('region', { name: nome })
const paginas = (nome: string) => screen.getByRole('navigation', { name: `Páginas de ${nome}` })

function renderizarPagina() {
  render(
    <ProvedorToasts>
      <Pagina />
    </ProvedorToasts>,
  )
}

describe('tela Jogadores', () => {
  it('mostra online, whitelist, histórico, OPs e banidos na mesma tela', () => {
    montar()
    expect(cartao('Online agora')).toHaveTextContent('3 jogadores')
    expect(screen.getByRole('table', { name: 'Jogadores online' })).toBeInTheDocument()
    expect(within(lista('Whitelist')).getByText('Visitante')).toBeInTheDocument()
    const historico = lista('Histórico')
    expect(historico).toHaveTextContent('14 h 20 min')
    expect(within(historico).getAllByRole('progressbar')[0]).toHaveAttribute('aria-valuenow', '100')
    expect(within(historico).getAllByRole('button', { name: 'Sessões' })[0]).toBeDisabled()
    expect(cartao('OPs')).toHaveTextContent('0')
    expect(cartao('Banidos')).toHaveTextContent('Nenhum jogador banido.')
  })

  it('whitelist e histórico mostram 5 por página e trocam com os botões e as setas', async () => {
    const usuario = userEvent.setup()
    const whitelist = Array.from({ length: 12 }, (_, i) => ({ nome: `Jogador${i + 1}`, uuid: '' }))
    const historico = Array.from({ length: 7 }, (_, i) => ({
      nome: `Jogador${i + 1}`,
      minutosSemana: 30 + i,
    }))
    montar({ listas: { ...dadosExemplo.listas, whitelist }, historico })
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

    // Cada cartão tem a sua página.
    expect(paginas('Histórico')).toHaveTextContent('1–5 de 7')
    expect(lista('Histórico')).toHaveTextContent('34 min')
  })

  it('a tabela online pagina de 5 em 5; OPs e banidos de 3 em 3', () => {
    const online = Array.from({ length: 7 }, (_, i) => ({
      ...dadosExemplo.online[0],
      nome: `Online${i + 1}`,
    }))
    const ops = Array.from({ length: 4 }, (_, i) => ({ nome: `Op${i + 1}`, uuid: '' }))
    montar({ online, listas: { ...dadosExemplo.listas, ops } })
    expect(paginas('Jogadores online')).toHaveTextContent('1–5 de 7')
    expect(screen.queryByText('Online6')).toBeNull()
    expect(cartao('Online agora')).toHaveTextContent('7 jogadores')
    expect(paginas('OPs')).toHaveTextContent('1–3 de 4')
    expect(screen.queryByText('Op4')).toBeNull()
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
    expect(screen.getByText(/Nenhum OP/)).toBeInTheDocument()
    expect(screen.getByText('Nenhum jogador banido.')).toBeInTheDocument()
    expect(screen.getByText('Nenhuma sessão registrada ainda.')).toBeInTheDocument()
    expect(screen.queryByRole('navigation', { name: 'Páginas de Whitelist' })).toBeNull()
  })

  it('um jogador online aparece no singular', () => {
    montar({ online: [dadosExemplo.online[0]] })
    expect(cartao('Online agora')).toHaveTextContent('1 jogador')
    expect(cartao('Online agora')).not.toHaveTextContent('1 jogadores')
  })

  it('cada ação da linha abre o modal certo', async () => {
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
    const banidos = lista('Banidos')
    expect(within(banidos).getByText('Visitante')).toBeInTheDocument()
    expect(within(banidos).getByText('grief')).toBeInTheDocument()
  })

  it('interruptor da whitelist avisa a mudança e mostra o estado', async () => {
    const usuario = userEvent.setup()
    const { aoAlternarWhitelist } = montar()
    expect(cartao('Whitelist')).toHaveTextContent('Ligada')
    await usuario.click(screen.getByRole('switch', { name: 'Whitelist' }))
    expect(aoAlternarWhitelist).toHaveBeenCalledWith(false)
  })

  it('adiciona com nome válido e recusa nome inválido', async () => {
    const usuario = userEvent.setup()
    const { aoAdicionar, aoAbrirAcao } = montar()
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

    // OPs e Banidos mostram o campo só depois do botão do cartão.
    expect(screen.queryByLabelText('Nome para OP')).toBeNull()
    const abrirOp = within(cartao('OPs')).getByRole('button', { name: 'Adicionar' })
    expect(abrirOp).toHaveAttribute('aria-expanded', 'false')
    await usuario.click(abrirOp)
    await usuario.type(screen.getByLabelText('Nome para OP'), 'Novo_Op{Enter}')
    expect(aoAdicionar).toHaveBeenCalledWith('ops', 'Novo_Op')
    await usuario.click(within(cartao('OPs')).getByRole('button', { name: 'Fechar' }))
    expect(screen.queryByLabelText('Nome para OP')).toBeNull()

    await usuario.click(within(cartao('Banidos')).getByRole('button', { name: 'Banir' }))
    await usuario.type(screen.getByLabelText('Nome para banir'), 'Intruso{Enter}')
    expect(aoAbrirAcao).toHaveBeenCalledWith('ban', 'Intruso')
    expect(nomeValido('x'.repeat(17))).toBe(false)
  })

  it('remover da whitelist e tirar OP pedem confirmação; desbanir não', async () => {
    const usuario = userEvent.setup()
    const { aoRemover } = montar({
      listas: {
        whitelist: [{ nome: 'Fulano1', uuid: '' }],
        ops: [{ nome: 'Fulano1', uuid: '' }],
        banidos: [{ nome: 'Intruso', motivo: 'griefing', desde: null }],
      },
    })
    await usuario.click(screen.getByRole('button', { name: 'Remover' }))
    expect(aoRemover).not.toHaveBeenCalled()
    let modal = screen.getByRole('dialog')
    await usuario.click(within(modal).getByRole('button', { name: 'Cancelar' }))
    expect(aoRemover).not.toHaveBeenCalled()
    await usuario.click(screen.getByRole('button', { name: 'Remover' }))
    modal = screen.getByRole('dialog')
    await usuario.click(within(modal).getByRole('button', { name: 'Remover' }))
    expect(aoRemover).toHaveBeenCalledWith('whitelist', 'Fulano1')
    await usuario.click(screen.getByRole('button', { name: 'Tirar OP' }))
    modal = screen.getByRole('dialog')
    expect(modal).toHaveTextContent('Tirar o OP de Fulano1?')
    await usuario.click(within(modal).getByRole('button', { name: 'Tirar OP' }))
    expect(aoRemover).toHaveBeenCalledWith('ops', 'Fulano1')
    expect(within(lista('Banidos')).getByText('griefing')).toBeInTheDocument()
    await usuario.click(screen.getByRole('button', { name: 'Desbanir' }))
    expect(aoRemover).toHaveBeenCalledWith('banidos', 'Intruso')
  })

  it('a página muda as listas na memória', async () => {
    const usuario = userEvent.setup()
    renderizarPagina()
    await usuario.type(screen.getByLabelText('Nome para a whitelist'), 'Novo_1{Enter}')
    expect(within(lista('Whitelist')).getByText('Novo_1')).toBeInTheDocument()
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
          ...dadosExemplo,
          online: nomes.map((nome) => ({ ...dadosExemplo.online[0], nome })),
          listas: {
            whitelist: nomes.map((nome) => ({ nome, uuid: '' })),
            ops: [],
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
