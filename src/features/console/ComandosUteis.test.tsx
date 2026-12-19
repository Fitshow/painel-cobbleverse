import { act, render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'

import { ComandosUteis, TEMPO_COPIADO } from './ComandosUteis'

const linhas = () => within(screen.getByRole('table')).getAllByRole('row').slice(1)

describe('tabela Comandos úteis', () => {
  it('mostra a legenda e filtra por categoria', async () => {
    const usuario = userEvent.setup()
    render(<ComandosUteis />)
    expect(screen.getByText('<obrigatório>')).toBeInTheDocument()
    expect(screen.getByText('[opcional]')).toBeInTheDocument()
    expect(linhas()).toHaveLength(40)
    await usuario.click(screen.getByRole('button', { name: 'Mundo' }))
    expect(screen.getByRole('button', { name: 'Mundo' })).toHaveAttribute('aria-pressed', 'true')
    expect(linhas()).toHaveLength(5)
    await usuario.click(screen.getByRole('button', { name: 'Mensagens' }))
    expect(linhas()).toHaveLength(10)
    expect(screen.getByRole('button', { name: 'say §c§lAviso:§r <mensagem>' })).toBeInTheDocument()
    await usuario.click(screen.getByRole('button', { name: 'Todos' }))
    expect(linhas()).toHaveLength(40)
  })

  it('clique copia exatamente o texto da tabela, mostra Copiado e não executa nada', async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true })
    const usuario = userEvent.setup({ advanceTimers: vi.advanceTimersByTime })
    const copiar = vi.fn().mockResolvedValue(undefined)
    const fetchEspiao = vi.spyOn(globalThis, 'fetch')
    render(<ComandosUteis copiar={copiar} />)
    await usuario.click(screen.getByRole('button', { name: 'give <jogador> <item> [quantidade]' }))
    expect(copiar).toHaveBeenCalledWith('give <jogador> <item> [quantidade]')
    const linha = screen
      .getByRole('button', { name: 'give <jogador> <item> [quantidade]' })
      .closest('tr')!
    expect(within(linha).getByText('Copiado')).toBeInTheDocument()
    expect(fetchEspiao).not.toHaveBeenCalled()
    await act(async () => {
      vi.advanceTimersByTime(TEMPO_COPIADO + 10)
    })
    expect(within(linha).queryByText('Copiado')).toBeNull()
    vi.useRealTimers()
    fetchEspiao.mockRestore()
  })

  it('cópia que falha avisa e não mostra Copiado', async () => {
    const usuario = userEvent.setup()
    render(<ComandosUteis copiar={vi.fn().mockRejectedValue(new Error('negado'))} />)
    await usuario.click(screen.getByRole('button', { name: 'list' }))
    expect(screen.queryByText('Copiado')).toBeNull()
    expect(screen.getByText('Não foi possível copiar')).toBeInTheDocument()
  })

  it('copia o tellraw com aspas e § exatamente como está', async () => {
    const usuario = userEvent.setup()
    const copiar = vi.fn().mockResolvedValue(undefined)
    render(<ComandosUteis copiar={copiar} />)
    await usuario.click(screen.getByRole('button', { name: 'Mensagens' }))
    const tellraw = 'tellraw @a {"text":"<mensagem>","color":"gold","bold":true}'
    await usuario.click(screen.getByRole('button', { name: tellraw }))
    expect(copiar).toHaveBeenCalledWith(tellraw)
    // Pode quebrar linha depois de cada vírgula, sem mudar o texto.
    const botao = screen.getByRole('button', { name: tellraw })
    expect(botao.textContent).toBe(tellraw)
    expect(botao.querySelectorAll('wbr')).toHaveLength(2)
    await usuario.click(screen.getByRole('button', { name: 'say §6<mensagem>' }))
    expect(copiar).toHaveBeenLastCalledWith('say §6<mensagem>')
  })

  it('usa a área de transferência por padrão', async () => {
    const usuario = userEvent.setup()
    render(<ComandosUteis />)
    await usuario.click(screen.getByRole('button', { name: 'spark tps' }))
    expect(await navigator.clipboard.readText()).toBe('spark tps')
  })
})
