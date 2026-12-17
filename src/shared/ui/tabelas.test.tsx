import { act, fireEvent, render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { useState } from 'react'

import { comparar, DataTable, LIMITE_VIRTUALIZAR, ordenar, Tabs, type Coluna } from '.'
import { faixaVisivel, paginasVisiveis } from './tabela'

const ABAS = [
  { id: 'online', rotulo: 'Online' },
  { id: 'whitelist', rotulo: 'Whitelist' },
  { id: 'banidos', rotulo: 'Banidos' },
]

function AbasControladas() {
  const [ativa, setAtiva] = useState('online')
  return (
    <Tabs abas={ABAS} ativa={ativa} aoMudar={setAtiva} rotulo="Jogadores">
      <p>Conteúdo {ativa}</p>
    </Tabs>
  )
}

describe('Tabs', () => {
  it('marca a aba ativa e liga o painel', () => {
    render(<AbasControladas />)
    expect(screen.getByRole('tablist', { name: 'Jogadores' })).toBeInTheDocument()
    const online = screen.getByRole('tab', { name: 'Online' })
    expect(online).toHaveAttribute('aria-selected', 'true')
    expect(online).toHaveAttribute('tabindex', '0')
    expect(screen.getByRole('tab', { name: 'Banidos' })).toHaveAttribute('tabindex', '-1')
    expect(screen.getByRole('tabpanel', { name: 'Online' })).toHaveTextContent('Conteúdo online')
  })

  it('troca por clique', async () => {
    render(<AbasControladas />)
    await userEvent.click(screen.getByRole('tab', { name: 'Whitelist' }))
    expect(screen.getByRole('tab', { name: 'Whitelist' })).toHaveAttribute('aria-selected', 'true')
    expect(screen.getByRole('tabpanel')).toHaveTextContent('Conteúdo whitelist')
  })

  it('troca e foca com setas (circular), Home e End', async () => {
    render(<AbasControladas />)
    screen.getByRole('tab', { name: 'Online' }).focus()
    await userEvent.keyboard('{ArrowRight}')
    expect(screen.getByRole('tab', { name: 'Whitelist' })).toHaveFocus()
    expect(screen.getByRole('tabpanel')).toHaveTextContent('Conteúdo whitelist')
    await userEvent.keyboard('{End}')
    expect(screen.getByRole('tab', { name: 'Banidos' })).toHaveFocus()
    await userEvent.keyboard('{ArrowRight}')
    expect(screen.getByRole('tab', { name: 'Online' })).toHaveFocus()
    await userEvent.keyboard('{ArrowLeft}')
    expect(screen.getByRole('tab', { name: 'Banidos' })).toHaveAttribute('aria-selected', 'true')
    await userEvent.keyboard('{Home}')
    expect(screen.getByRole('tab', { name: 'Online' })).toHaveAttribute('aria-selected', 'true')
    await userEvent.keyboard('a')
    expect(screen.getByRole('tab', { name: 'Online' })).toHaveFocus()
  })

  it('cai na primeira aba se a ativa não existir', () => {
    render(<Tabs abas={ABAS} ativa="sumiu" aoMudar={vi.fn()} rotulo="X" className="extra" />)
    expect(screen.getByRole('tab', { name: 'Online' })).toHaveAttribute('aria-selected', 'true')
  })
})

interface Jogador {
  nome: string
  nivel: number
}

const COLUNAS: Coluna<Jogador>[] = [
  { id: 'nome', titulo: 'Jogador', valor: (j) => j.nome, ordenavel: true, largura: '60%' },
  { id: 'nivel', titulo: 'Nível', valor: (j) => j.nivel, ordenavel: true, alinhar: 'fim' },
  {
    id: 'acao',
    titulo: 'Ação',
    valor: () => '',
    celula: (j) => <button type="button">Expulsar {j.nome}</button>,
  },
]

const JOGADORES: Jogador[] = [
  { nome: 'Fulano1', nivel: 30 },
  { nome: 'Visitante', nivel: 5 },
  { nome: 'ash', nivel: 12 },
]

function nomes() {
  return within(screen.getByRole('table'))
    .getAllByRole('row')
    .slice(1)
    .map((r) => within(r).getAllByRole('cell')[0].textContent)
}

describe('DataTable', () => {
  it('mostra colunas e linhas', () => {
    render(
      <DataTable
        rotulo="Jogadores online"
        colunas={COLUNAS}
        linhas={JOGADORES}
        chave={(j) => j.nome}
      />,
    )
    expect(screen.getByRole('table', { name: 'Jogadores online' })).toBeInTheDocument()
    expect(screen.getAllByRole('columnheader')).toHaveLength(3)
    expect(nomes()).toEqual(['Fulano1', 'Visitante', 'ash'])
    expect(screen.getByRole('button', { name: 'Expulsar ash' })).toBeInTheDocument()
    expect(screen.getAllByRole('cell', { name: '30' })[0]).toHaveClass('fim')
  })

  it('ordena nas colunas que permitem, alternando a direção', async () => {
    render(<DataTable rotulo="J" colunas={COLUNAS} linhas={JOGADORES} chave={(j) => j.nome} />)
    const nome = screen.getByRole('columnheader', { name: 'Jogador' })
    expect(nome).toHaveAttribute('aria-sort', 'none')
    expect(screen.getByRole('columnheader', { name: 'Ação' })).not.toHaveAttribute('aria-sort')
    expect(
      within(screen.getByRole('columnheader', { name: 'Ação' })).queryByRole('button'),
    ).toBeNull()

    await userEvent.click(within(nome).getByRole('button'))
    expect(nome).toHaveAttribute('aria-sort', 'ascending')
    expect(nomes()).toEqual(['ash', 'Fulano1', 'Visitante'])
    await userEvent.click(within(nome).getByRole('button'))
    expect(nome).toHaveAttribute('aria-sort', 'descending')
    expect(nomes()).toEqual(['Visitante', 'Fulano1', 'ash'])

    await userEvent.click(
      within(screen.getByRole('columnheader', { name: 'Nível' })).getByRole('button'),
    )
    expect(nome).toHaveAttribute('aria-sort', 'none')
    expect(nomes()).toEqual(['Visitante', 'ash', 'Fulano1'])
  })

  it('aceita ordem inicial e ignora coluna não ordenável', () => {
    const { rerender } = render(
      <DataTable
        rotulo="J"
        colunas={COLUNAS}
        linhas={JOGADORES}
        chave={(j) => j.nome}
        ordemInicial={{ coluna: 'nivel', direcao: 'desc' }}
      />,
    )
    expect(nomes()).toEqual(['Fulano1', 'ash', 'Visitante'])
    rerender(
      <DataTable
        rotulo="J"
        colunas={COLUNAS}
        linhas={JOGADORES}
        chave={(j) => j.nome}
        ordemInicial={{ coluna: 'acao', direcao: 'asc' }}
      />,
    )
    expect(nomes()).toEqual(['Fulano1', 'ash', 'Visitante'])
  })

  it('mostra o estado vazio sem linhas', () => {
    render(
      <DataTable
        rotulo="Banidos"
        colunas={COLUNAS}
        linhas={[]}
        chave={(j) => j.nome}
        vazio="Ninguém banido."
      />,
    )
    expect(screen.getByRole('cell', { name: 'Ninguém banido.' })).toHaveAttribute('colspan', '3')
  })

  it('mostra carregando e erro', () => {
    const { rerender } = render(
      <DataTable
        rotulo="J"
        colunas={COLUNAS}
        linhas={JOGADORES}
        chave={(j) => j.nome}
        carregando
      />,
    )
    expect(screen.getByRole('cell', { name: 'Carregando…' })).toBeInTheDocument()
    expect(document.querySelector('.tabela')).toHaveAttribute('aria-busy', 'true')
    rerender(
      <DataTable
        rotulo="J"
        colunas={COLUNAS}
        linhas={[]}
        chave={(j) => j.nome}
        erro="Servidor parado."
      />,
    )
    expect(screen.getByRole('alert')).toHaveTextContent('Servidor parado.')
  })

  it('segurança: HTML no nome do jogador aparece como texto', () => {
    const malicioso = '<img src=x onerror="alert(1)"><b>admin</b>'
    render(
      <DataTable
        rotulo="J"
        colunas={COLUNAS}
        linhas={[{ nome: malicioso, nivel: 1 }]}
        chave={(j) => j.nome}
      />,
    )
    const tabela = screen.getByRole('table')
    expect(screen.getAllByRole('cell')[0]).toHaveTextContent(malicioso)
    expect(tabela.querySelector('img')).toBeNull()
    expect(tabela.querySelector('b')).toBeNull()
  })

  it(`acima de ${LIMITE_VIRTUALIZAR} linhas desenha só as visíveis e acompanha a rolagem`, () => {
    const muitas = Array.from({ length: 5000 }, (_, i) => ({ nome: `Linha ${i}`, nivel: i }))
    render(<DataTable rotulo="Log" colunas={COLUNAS} linhas={muitas} chave={(j) => j.nome} />)
    const tabela = screen.getByRole('table')
    expect(tabela).toHaveAttribute('aria-rowcount', '5001')
    const desenhadas = () => tabela.querySelectorAll('tbody tr:not([aria-hidden])')
    expect(desenhadas().length).toBeLessThan(60)
    expect(desenhadas()[0]).toHaveAttribute('aria-rowindex', '2')

    const caixa = document.querySelector('.tabela') as HTMLElement
    fireEvent.scroll(caixa, { target: { scrollTop: 44 * 1000 } })
    expect(screen.getByText('Linha 1000')).toBeInTheDocument()
    expect(screen.queryByText('Linha 0')).toBeNull()
    expect(tabela.querySelectorAll('tr.tbl-espaco')).toHaveLength(2)
  })

  it('remede a área visível quando a tabela muda de tamanho', () => {
    const desconectar = vi.fn()
    let avisar = () => {}
    vi.stubGlobal(
      'ResizeObserver',
      class {
        constructor(cb: () => void) {
          avisar = cb
        }
        observe() {}
        disconnect = desconectar
      },
    )
    const muitas = Array.from({ length: 1000 }, (_, i) => ({ nome: `Linha ${i}`, nivel: i }))
    const { unmount } = render(
      <DataTable rotulo="Log" colunas={COLUNAS} linhas={muitas} chave={(j) => j.nome} />,
    )
    const caixa = document.querySelector('.tabela') as HTMLElement
    Object.defineProperty(caixa, 'clientHeight', { value: 44 * 80, configurable: true })
    act(() => avisar())
    expect(screen.getByText('Linha 85')).toBeInTheDocument()
    unmount()
    expect(desconectar).toHaveBeenCalled()
    vi.unstubAllGlobals()
  })

  it('paginada, as linhas crescem até a página encher a caixa', () => {
    let avisar = () => {}
    vi.stubGlobal(
      'ResizeObserver',
      class {
        constructor(cb: () => void) {
          avisar = cb
        }
        observe() {}
        disconnect() {}
      },
    )
    render(
      <DataTable
        rotulo="B"
        colunas={COLUNAS}
        linhas={JOGADORES}
        chave={(j) => j.nome}
        porPagina={6}
      />,
    )
    const caixa = document.querySelector('.tabela-paginada') as HTMLElement
    Object.defineProperty(caixa, 'clientHeight', { value: 640, configurable: true })
    act(() => avisar())
    // Sem cabeçalho medido no jsdom: 640 / 6.
    expect(caixa.style.getPropertyValue('--altura-pagina')).toBe('106.6px')
    vi.unstubAllGlobals()
  })

  it('até o limite desenha todas as linhas', () => {
    const poucas = Array.from({ length: LIMITE_VIRTUALIZAR }, (_, i) => ({
      nome: `L${i}`,
      nivel: i,
    }))
    render(
      <DataTable
        rotulo="J"
        colunas={COLUNAS}
        linhas={poucas}
        chave={(j) => j.nome}
        className="extra"
      />,
    )
    expect(screen.getByRole('table')).not.toHaveAttribute('aria-rowcount')
    expect(screen.getAllByRole('row')).toHaveLength(LIMITE_VIRTUALIZAR + 1)
  })

  it('com porPagina mostra uma página por vez e navega', async () => {
    const muitas = Array.from({ length: 30 }, (_, i) => ({ nome: `L${i + 1}`, nivel: i + 1 }))
    render(
      <DataTable
        rotulo="Backups"
        colunas={COLUNAS}
        linhas={muitas}
        chave={(j) => j.nome}
        porPagina={12}
      />,
    )
    const nav = screen.getByRole('navigation', { name: 'Páginas de Backups' })
    expect(nomes()).toHaveLength(12)
    expect(nomes()[0]).toBe('L1')
    expect(nav).toHaveTextContent('1–12 de 30')
    expect(screen.getByRole('button', { name: 'Página anterior' })).toHaveAttribute(
      'aria-disabled',
      'true',
    )
    expect(screen.getByRole('button', { name: 'Página 1' })).toHaveAttribute('aria-current', 'page')

    await userEvent.click(screen.getByRole('button', { name: 'Próxima página' }))
    expect(nomes()[0]).toBe('L13')
    await userEvent.click(screen.getByRole('button', { name: 'Página 3' }))
    expect(nomes()).toEqual(['L25', 'L26', 'L27', 'L28', 'L29', 'L30'])
    expect(nav).toHaveTextContent('25–30 de 30')
    expect(screen.getByRole('button', { name: 'Próxima página' })).toHaveAttribute(
      'aria-disabled',
      'true',
    )
    await userEvent.click(screen.getByRole('button', { name: 'Página anterior' }))
    expect(nomes()[0]).toBe('L13')

    // Ordenar volta para a primeira página.
    await userEvent.click(screen.getByRole('button', { name: 'Nível' }))
    expect(nomes()[0]).toBe('L1')
  })

  it('com porPagina e sem linhas mostra só o vazio', () => {
    render(
      <DataTable rotulo="B" colunas={COLUNAS} linhas={[]} chave={(j) => j.nome} porPagina={12} />,
    )
    expect(screen.queryByRole('navigation')).not.toBeInTheDocument()
  })
})

describe('ordenação e janela', () => {
  it('compara números e textos como uma pessoa espera', () => {
    expect(comparar(2, 10)).toBeLessThan(0)
    expect(comparar('Item 2', 'Item 10')).toBeLessThan(0)
    expect(comparar('ábaco', 'Abelha')).toBeLessThan(0)
    expect(ordenar([3, 1, 2], (n) => n, 'desc')).toEqual([3, 2, 1])
  })

  it('calcula a faixa com folga e sem passar dos limites', () => {
    expect(faixaVisivel(1000, 0, 440, 44)).toEqual({ inicio: 0, fim: 20 })
    expect(faixaVisivel(1000, 4400, 440, 44)).toEqual({ inicio: 90, fim: 120 })
    expect(faixaVisivel(100, 4400, 440, 44)).toEqual({ inicio: 90, fim: 100 })
  })

  it('mostra todas as páginas até 7 e pula as do meio acima disso', () => {
    expect(paginasVisiveis(1, 0)).toEqual([0])
    expect(paginasVisiveis(7, 3)).toEqual([0, 1, 2, 3, 4, 5, 6])
    expect(paginasVisiveis(10, 0)).toEqual([0, 1, 2, 3, null, 9])
    expect(paginasVisiveis(10, 5)).toEqual([0, null, 4, 5, 6, null, 9])
    expect(paginasVisiveis(10, 9)).toEqual([0, null, 6, 7, 8, 9])
    // Com menos vagas, para caber em cartões estreitos.
    expect(paginasVisiveis(5, 4, 5)).toEqual([0, 1, 2, 3, 4])
    expect(paginasVisiveis(10, 0, 5)).toEqual([0, 1, null, 9])
    expect(paginasVisiveis(10, 5, 5)).toEqual([0, null, 5, null, 9])
    expect(paginasVisiveis(10, 9, 5)).toEqual([0, null, 8, 9])
    expect(paginasVisiveis(10, 0, 3)).toEqual([0, 1, 2])
    expect(paginasVisiveis(10, 5, 3)).toEqual([4, 5, 6])
    expect(paginasVisiveis(10, 9, 3)).toEqual([7, 8, 9])
  })
})
