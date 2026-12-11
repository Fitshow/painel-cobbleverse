import { render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'

import { ProvedorToasts } from '@/shared/ui'
import { maliciosas } from '@/test/maliciosas'

import { dadosExemplo } from './exemplo'
import { Pagina } from './Pagina'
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

const aba = (nome: string | RegExp) => screen.getByRole('tab', { name: nome })

describe('tela Jogadores', () => {
  it('troca de abas', async () => {
    const usuario = userEvent.setup()
    montar()
    expect(aba('Online (3)')).toHaveAttribute('aria-selected', 'true')
    expect(screen.getByRole('table', { name: 'Jogadores online' })).toBeInTheDocument()
    await usuario.click(aba('Whitelist'))
    expect(aba('Whitelist')).toHaveAttribute('aria-selected', 'true')
    expect(screen.getByText('ViviEluxy')).toBeInTheDocument()
    await usuario.click(aba('Histórico'))
    expect(screen.getByText('14 h 20 min esta semana')).toBeInTheDocument()
    expect(screen.getAllByRole('button', { name: 'Ver sessões' })[0]).toBeDisabled()
    expect(screen.queryByLabelText('Nome do jogador')).toBeNull()
  })

  it('mostra os estados vazios de cada aba', async () => {
    const usuario = userEvent.setup()
    montar({
      online: [],
      listas: { whitelist: [], ops: [], banidos: [] },
      historico: [],
    })
    expect(screen.getByText('Ninguém online agora.')).toBeInTheDocument()
    for (const [nome, texto] of [
      ['Whitelist', 'Ninguém na whitelist.'],
      ['OPs', /Nenhum OP/],
      ['Banidos', 'Nenhum jogador banido.'],
      ['Histórico', 'Nenhuma sessão registrada ainda.'],
    ] as const) {
      await usuario.click(aba(nome))
      expect(screen.getByText(texto)).toBeInTheDocument()
    }
  })

  it('cada ação da linha abre o modal certo', async () => {
    const usuario = userEvent.setup()
    const { aoAbrirAcao } = montar()
    const linha = screen.getByRole('group', { name: 'Ações para ViviEluxy' })
    for (const [botao, acao] of [
      ['Teleportar', 'teleportar'],
      ['Dar item', 'dar_item'],
      ['Kick', 'kick'],
      ['Ban', 'ban'],
    ] as const) {
      await usuario.click(within(linha).getByRole('button', { name: botao }))
      expect(aoAbrirAcao).toHaveBeenLastCalledWith(acao, 'ViviEluxy')
    }
    expect(tituloDaAcao('kick', 'Fitshow')).toBe('Expulsar Fitshow?')
  })

  it('na página, cada ação abre o modal com o título certo', async () => {
    const usuario = userEvent.setup()
    render(
      <ProvedorToasts>
        <Pagina />
      </ProvedorToasts>,
    )
    const linha = screen.getByRole('group', { name: 'Ações para Jhanos_' })
    for (const [botao, titulo] of [
      ['Teleportar', 'Teleportar Jhanos_'],
      ['Dar item', 'Dar item a Jhanos_'],
      ['Kick', 'Expulsar Jhanos_?'],
      ['Ban', 'Banir Jhanos_?'],
    ] as const) {
      await usuario.click(within(linha).getByRole('button', { name: botao }))
      const modal = screen.getByRole('dialog')
      expect(within(modal).getByRole('heading', { name: titulo })).toBeInTheDocument()
      await usuario.click(within(modal).getByRole('button', { name: 'Fechar' }))
    }
  })

  it('na página, Kick tira da lista online e Ban leva para Banidos com o motivo', async () => {
    const usuario = userEvent.setup()
    render(
      <ProvedorToasts>
        <Pagina />
      </ProvedorToasts>,
    )
    await usuario.click(
      within(screen.getByRole('group', { name: 'Ações para Jhanos_' })).getByRole('button', {
        name: 'Kick',
      }),
    )
    await usuario.click(screen.getByRole('button', { name: 'Expulsar Jhanos_' }))
    await waitFor(() =>
      expect(screen.queryByRole('group', { name: 'Ações para Jhanos_' })).toBeNull(),
    )

    await usuario.click(
      within(screen.getByRole('group', { name: 'Ações para ViviEluxy' })).getByRole('button', {
        name: 'Ban',
      }),
    )
    await usuario.type(screen.getByLabelText('Motivo'), 'grief')
    await usuario.type(screen.getByLabelText(/Digite CONFIRMAR/), 'CONFIRMAR')
    await usuario.click(screen.getByRole('button', { name: 'Banir ViviEluxy' }))
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull())
    await usuario.click(screen.getByRole('tab', { name: 'Banidos' }))
    expect(screen.getByText('ViviEluxy')).toBeInTheDocument()
    expect(screen.getByText('grief')).toBeInTheDocument()
  })

  it('interruptor da whitelist avisa a mudança', async () => {
    const usuario = userEvent.setup()
    const { aoAlternarWhitelist } = montar()
    await usuario.click(screen.getByRole('switch', { name: 'Whitelist' }))
    expect(aoAlternarWhitelist).toHaveBeenCalledWith(false)
  })

  it('adiciona com nome válido e recusa nome inválido', async () => {
    const usuario = userEvent.setup()
    const { aoAdicionar, aoAbrirAcao } = montar()
    await usuario.click(aba('Whitelist'))
    const campo = screen.getByLabelText('Nome do jogador')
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
    await usuario.click(aba('Banidos'))
    await usuario.type(screen.getByLabelText('Nome do jogador'), 'Intruso{Enter}')
    expect(aoAbrirAcao).toHaveBeenCalledWith('ban', 'Intruso')
  })

  it('remover da whitelist e tirar OP pedem confirmação; desbanir não', async () => {
    const usuario = userEvent.setup()
    const { aoRemover } = montar({
      listas: {
        whitelist: [{ nome: 'Fitshow', uuid: '' }],
        ops: [{ nome: 'Fitshow', uuid: '' }],
        banidos: [{ nome: 'Intruso', motivo: 'griefing', desde: null }],
      },
    })
    await usuario.click(aba('Whitelist'))
    await usuario.click(screen.getByRole('button', { name: 'Remover' }))
    expect(aoRemover).not.toHaveBeenCalled()
    let modal = screen.getByRole('dialog')
    await usuario.click(within(modal).getByRole('button', { name: 'Cancelar' }))
    expect(aoRemover).not.toHaveBeenCalled()
    await usuario.click(screen.getByRole('button', { name: 'Remover' }))
    modal = screen.getByRole('dialog')
    await usuario.click(within(modal).getByRole('button', { name: 'Remover' }))
    expect(aoRemover).toHaveBeenCalledWith('whitelist', 'Fitshow')
    await usuario.click(aba('OPs'))
    await usuario.click(screen.getByRole('button', { name: 'Tirar OP' }))
    modal = screen.getByRole('dialog')
    expect(modal).toHaveTextContent('Tirar o OP de Fitshow?')
    await usuario.click(within(modal).getByRole('button', { name: 'Tirar OP' }))
    expect(aoRemover).toHaveBeenCalledWith('ops', 'Fitshow')
    await usuario.click(aba('Banidos'))
    expect(screen.getByText('griefing')).toBeInTheDocument()
    await usuario.click(screen.getByRole('button', { name: 'Desbanir' }))
    expect(aoRemover).toHaveBeenCalledWith('banidos', 'Intruso')
  })

  it('a página muda as listas na memória', async () => {
    const usuario = userEvent.setup()
    render(
      <ProvedorToasts>
        <Pagina />
      </ProvedorToasts>,
    )
    await usuario.click(aba('Whitelist'))
    await usuario.type(screen.getByLabelText('Nome do jogador'), 'Novo_1{Enter}')
    expect(screen.getByText('Novo_1')).toBeInTheDocument()
    await usuario.click(aba('Banidos'))
    await usuario.click(screen.getByRole('switch', { name: 'Whitelist' }))
    expect(screen.getByRole('switch', { name: 'Whitelist' })).toHaveAttribute(
      'aria-checked',
      'false',
    )
  })

  it('nomes sempre como texto', async () => {
    const usuario = userEvent.setup()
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
        }}
        aoAbrirAcao={vi.fn()}
        aoAlternarWhitelist={vi.fn()}
        aoAdicionar={vi.fn()}
        aoRemover={vi.fn()}
      />,
    )
    const perigoso = 'script, img[src="x"], svg[onload], b, a[href^="javascript"]'
    expect(container.querySelector(perigoso)).toBeNull()
    await usuario.click(aba('Whitelist'))
    expect(container.querySelector(perigoso)).toBeNull()
    await usuario.click(aba('Banidos'))
    expect(screen.getByText('<img src=x onerror=alert(1)>')).toBeInTheDocument()
    expect(container.querySelector(perigoso)).toBeNull()
  })
})
