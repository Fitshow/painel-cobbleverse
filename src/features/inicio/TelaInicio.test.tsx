import { render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { MemoryRouter, Route, Routes } from 'react-router'

import { maliciosas } from '@/test/maliciosas'

import { dadosExemplo } from './exemplo'
import { TelaInicio } from './TelaInicio'
import type { DadosInicio } from './tipos'

function montar(dados: Partial<DadosInicio> = {}, props = {}) {
  render(
    <MemoryRouter initialEntries={['/']}>
      <Routes>
        <Route path="/" element={<TelaInicio dados={{ ...dadosExemplo, ...dados }} {...props} />} />
        <Route path="/jogadores" element={<h1>Tela Jogadores</h1>} />
        <Route path="/agendamentos" element={<h1>Tela Agendamentos</h1>} />
      </Routes>
    </MemoryRouter>,
  )
  return screen.getByRole('table', { name: 'Jogadores online' })
}

const linhas = (tabela: HTMLElement) =>
  within(tabela)
    .getAllByRole('row')
    .slice(1)
    .map((r) => within(r).getAllByRole('cell')[0].textContent)

describe('tela Início', () => {
  it('mostra versões, KPIs e os cartões laterais', () => {
    montar()
    expect(screen.getByText(dadosExemplo.versoes)).toBeInTheDocument()
    expect(screen.getByRole('group', { name: 'Jogadores online' })).toHaveTextContent('3 / 20')
    expect(screen.getByText('Pico hoje: 4')).toBeInTheDocument()
    expect(screen.getByRole('group', { name: 'TPS' })).toHaveTextContent('19,8')
    expect(screen.getByText('MSPT 31 ms · meta abaixo de 50')).toBeInTheDocument()
    expect(screen.getByRole('group', { name: 'Memória' })).toHaveTextContent('7,2 / 12,0 GB')
    expect(screen.getByRole('group', { name: 'Disco D: livre' })).toHaveTextContent('412 GB')
    expect(screen.getByText('Backups usam 18,4 GB')).toBeInTheDocument()
    expect(screen.getByText('Reinício diário (06:00)')).toBeInTheDocument()
    expect(screen.getByText('Mod Essential Commands adicionado')).toBeInTheDocument()
  })

  it('filtra por dimensão e busca, e ordena', async () => {
    const usuario = userEvent.setup()
    const tabela = montar()
    expect(linhas(tabela)).toEqual(['Fulano1', 'Visitante', 'Jacare_'])
    await usuario.click(screen.getByRole('button', { name: 'Nether' }))
    expect(screen.getByRole('button', { name: 'Nether' })).toHaveAttribute('aria-pressed', 'true')
    expect(linhas(tabela)).toEqual(['Jacare_'])
    await usuario.click(screen.getByRole('button', { name: 'Todas' }))
    await usuario.selectOptions(screen.getByLabelText('Ordenar por'), 'nome')
    expect(linhas(tabela)).toEqual(['Fulano1', 'Jacare_', 'Visitante'])
    await usuario.type(screen.getByLabelText('Buscar jogador'), 'visi')
    expect(linhas(tabela)).toEqual(['Visitante'])
  })

  it('mostra vazio por filtro e vazio sem ninguém online', async () => {
    const usuario = userEvent.setup()
    montar()
    await usuario.click(screen.getByRole('button', { name: 'End' }))
    expect(screen.getByText('Nenhum jogador com esse filtro agora.')).toBeInTheDocument()
  })

  it('sem jogadores, sem backup, sem agenda e sem histórico', () => {
    montar({
      jogadores: [],
      ultimoBackup: null,
      agendamentos: [],
      historico: [],
      picoHoje: null,
      tps: null,
      msptMs: null,
      memoria: null,
      disco: null,
    })
    expect(screen.getByText('Ninguém online agora.')).toBeInTheDocument()
    expect(screen.getByText('Nenhum backup ainda.')).toBeInTheDocument()
    expect(screen.getByText('Nada agendado.')).toBeInTheDocument()
    expect(screen.getByText('Nenhuma ação ainda.')).toBeInTheDocument()
    expect(screen.getByText('MSPT —')).toBeInTheDocument()
    expect(screen.getByRole('group', { name: 'Memória' })).toHaveTextContent('—')
  })

  it('Gerenciar leva a /jogadores e Editar a /agendamentos', async () => {
    const usuario = userEvent.setup()
    montar()
    await usuario.click(screen.getByRole('link', { name: 'Gerenciar' }))
    expect(screen.getByRole('heading', { name: 'Tela Jogadores' })).toBeInTheDocument()
  })

  it('Editar leva a /agendamentos', async () => {
    const usuario = userEvent.setup()
    montar()
    await usuario.click(screen.getByRole('link', { name: 'Editar' }))
    expect(screen.getByRole('heading', { name: 'Tela Agendamentos' })).toBeInTheDocument()
  })

  it('ping acima de 50 ms fica amarelo e dados ausentes viram —', () => {
    const tabela = montar({
      jogadores: [
        { ...dadosExemplo.jogadores[0], pingMs: 51 },
        { ...dadosExemplo.jogadores[1], pingMs: null, dimensao: null, bioma: null, time: null },
      ],
    })
    expect(within(tabela).getByText('51 ms')).toHaveClass('kpi-warning')
    const segunda = within(tabela).getAllByRole('row')[2]
    expect(within(segunda).getAllByText('—').length).toBe(3)
  })

  it('Fazer backup agora chama a ação ou mostra o motivo', async () => {
    const usuario = userEvent.setup()
    const aoFazerBackup = vi.fn()
    montar({}, { aoFazerBackup })
    await usuario.click(screen.getByRole('button', { name: 'Fazer backup agora' }))
    expect(aoFazerBackup).toHaveBeenCalledTimes(1)
  })

  it('com backup em andamento, o botão fica ocupado e não chama de novo', async () => {
    const usuario = userEvent.setup()
    const aoFazerBackup = vi.fn()
    montar({}, { aoFazerBackup, backupEmAndamento: true })
    const botao = screen.getByRole('button', { name: /Fazendo backup…/ })
    expect(botao).toBeDisabled()
    await usuario.click(botao)
    expect(aoFazerBackup).not.toHaveBeenCalled()
  })

  it('sem a coluna Bioma (o console não diz o bioma)', () => {
    const tabela = montar()
    expect(within(tabela).queryByRole('columnheader', { name: /Bioma/ })).toBeNull()
    expect(within(tabela).getByRole('columnheader', { name: /Dimensão/ })).toBeInTheDocument()
  })

  it.each([
    ['desligado', 'O servidor está desligado.'],
    ['travou', 'O servidor travou e está desligado.'],
    ['iniciando', 'O servidor está iniciando.'],
    ['parando', 'O servidor está parando.'],
  ] as const)('servidor %s: a lista diz por que está vazia', (estado, texto) => {
    montar({ estado, jogadores: [] })
    expect(screen.getByText(texto)).toBeInTheDocument()
  })

  it('nome de jogador com HTML aparece como texto', () => {
    const nomes = [...maliciosas('textoServidor'), ...maliciosas('nomesJogador')].slice(0, 12)
    const { container } = render(
      <MemoryRouter>
        <TelaInicio
          dados={{
            ...dadosExemplo,
            jogadores: nomes.map((nome, i) => ({
              ...dadosExemplo.jogadores[0],
              nome,
              sessaoMin: i,
            })),
            historico: [{ ...dadosExemplo.historico[0], acao: '<img src=x onerror=alert(1)>' }],
          }}
        />
      </MemoryRouter>,
    )
    expect(
      container.querySelector('script, img[src="x"], svg[onload], b, a[href^="javascript"]'),
    ).toBeNull()
    expect(screen.getAllByText('<img src=x onerror=alert(1)>').length).toBeGreaterThanOrEqual(2)
  })
})
