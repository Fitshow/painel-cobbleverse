import { act, fireEvent, render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { useState } from 'react'

import { Autocomplete, Field, restoDoNome, sugerir, type FonteSugestoes } from '.'
import { inicioDaJanela, parecidos } from './sugestoes'

const ESTRUTURAS = [
  'minecraft:ancient_city',
  'minecraft:mansion',
  'minecraft:pillager_outpost',
  'minecraft:village_desert',
  'minecraft:village_plains',
  'minecraft:village_savanna',
  'minecraft:village_snowy',
  'minecraft:village_taiga',
  'cobbleverse:zen_garden',
]

describe('sugerir', () => {
  it('casa no início do id, com namespace', () => {
    expect(sugerir(ESTRUTURAS, 'minecraft:vil').map((s) => s.id)).toHaveLength(5)
    expect(sugerir(ESTRUTURAS, 'minecraft:vil')[0]).toEqual({
      id: 'minecraft:village_desert',
      inicio: 0,
      tamanho: 13,
    })
  })

  it('casa no início do nome sem namespace', () => {
    expect(sugerir(ESTRUTURAS, 'zen')).toEqual([
      { id: 'cobbleverse:zen_garden', inicio: 12, tamanho: 3 },
    ])
  })

  it('casa depois de _', () => {
    expect(sugerir(ESTRUTURAS, 'plains')).toEqual([
      { id: 'minecraft:village_plains', inicio: 18, tamanho: 6 },
    ])
    expect(sugerir(ESTRUTURAS, 'outpost').map((s) => s.id)).toEqual(['minecraft:pillager_outpost'])
  })

  it('não casa no meio de palavras e devolve vazio sem resultado', () => {
    expect(sugerir(ESTRUTURAS, 'llage')).toEqual([])
    expect(sugerir(ESTRUTURAS, 'xyz')).toEqual([])
  })

  it('ignora maiúsculas e espaços nas pontas, mantendo o id original', () => {
    expect(sugerir(['Mod:Big_Tree'], '  BIG ')).toEqual([
      { id: 'Mod:Big_Tree', inicio: 4, tamanho: 3 },
    ])
    expect(sugerir(['Mod:Big_Tree'], 'tree')[0].inicio).toBe(8)
  })

  it('texto vazio devolve tudo sem trecho marcado; ids sem namespace funcionam', () => {
    expect(sugerir(['a', 'b_c'], '')).toEqual([
      { id: 'a', inicio: 1, tamanho: 0 },
      { id: 'b_c', inicio: 3, tamanho: 0 },
    ])
    expect(sugerir(['b_c'], 'c')[0].inicio).toBe(2)
  })

  it('parecidos acha o nome com letra errada, do mais parecido ao menos', () => {
    const itens = ['minecraft:shears', 'minecraft:sheep_spawn_egg', 'minecraft:stone', 'mod:shears']
    expect(parecidos(itens, 'minecraft:sheers').map((s) => s.id)).toEqual([
      'minecraft:shears',
      'mod:shears',
    ])
    expect(parecidos(itens, 'shers')[0]).toEqual({
      id: 'minecraft:shears',
      inicio: 16,
      tamanho: 0,
    })
    // Curto demais ou diferente demais: nada.
    expect(parecidos(itens, 'sh')).toEqual([])
    expect(parecidos(itens, 'xyzxyz')).toEqual([])
    expect(parecidos(itens, 'stonee', 1)).toEqual([
      { id: 'minecraft:stone', inicio: 15, tamanho: 0 },
    ])
  })

  it('restoDoNome completa pelo id ou pelo nome sem namespace', () => {
    expect(restoDoNome('minecraft:village_plains', 'village_p')).toBe('lains')
    expect(restoDoNome('minecraft:village_plains', 'MINE')).toBe('craft:village_plains')
    expect(restoDoNome('minecraft:village_plains', 'plains')).toBe('')
    expect(restoDoNome('', 'x')).toBe('')
    expect(restoDoNome('a', '')).toBe('')
  })

  it('janela de 8 mantém 3 acima da atual', () => {
    expect(inicioDaJanela(0, 20)).toBe(0)
    expect(inicioDaJanela(10, 20)).toBe(7)
    expect(inicioDaJanela(19, 20)).toBe(12)
    expect(inicioDaJanela(2, 5)).toBe(0)
  })

  it('segurança: 10 mil itens respondem em menos de 50 ms', () => {
    const grande = Array.from({ length: 10_000 }, (_, i) => `mod${i % 50}:item_numero_${i}`)
    sugerir(grande, 'item')
    const comeco = performance.now()
    const r = sugerir(grande, 'numero_99')
    // Nos testes de mutação (#74) o código roda instrumentado e mais lento: lá o tempo não diz nada.
    const limite = import.meta.env.STRYKER_MUTATOR_WORKER === undefined ? 50 : Infinity
    expect(performance.now() - comeco).toBeLessThan(limite)
    expect(r.length).toBeGreaterThan(0)
  })
})

function Controlado({
  opcoes = ESTRUTURAS as FonteSugestoes,
  aoEnviar,
}: {
  opcoes?: FonteSugestoes
  aoEnviar?: (t: string) => void
}) {
  const [valor, setValor] = useState('')
  return (
    <Field rotulo="Nome">
      <Autocomplete
        valor={valor}
        aoMudar={setValor}
        opcoes={opcoes}
        aoEnviar={aoEnviar}
        placeholder="ex.: village_plains"
      />
    </Field>
  )
}

function opcoes() {
  return within(screen.getByRole('listbox')).getAllByRole('option')
}

describe('Autocomplete', () => {
  it('abre no foco com o padrão combobox e liga ao rótulo', async () => {
    render(<Controlado />)
    const campo = screen.getByRole('combobox', { name: 'Nome' })
    expect(campo).toHaveAttribute('aria-expanded', 'false')
    await userEvent.click(campo)
    expect(campo).toHaveAttribute('aria-expanded', 'true')
    expect(campo).toHaveAttribute('aria-controls', screen.getByRole('listbox').id)
    expect(opcoes()).toHaveLength(8)
    expect(screen.getByText('▼ mais 1')).toBeInTheDocument()
    expect(campo).toHaveAttribute('aria-activedescendant', opcoes()[0].id)
    expect(opcoes()[0]).toHaveAttribute('aria-selected', 'true')
  })

  it('filtra, marca o trecho e mostra o resto em cinza', async () => {
    const { container } = render(<Controlado />)
    await userEvent.type(screen.getByRole('combobox'), 'village_p')
    expect(opcoes()).toHaveLength(1)
    expect(opcoes()[0].querySelector('.ac-trecho')).toHaveTextContent('village_p')
    expect(container.querySelector('.ac-resto')).toHaveTextContent('lains')
    expect(screen.getByText('1 sugestão')).toBeInTheDocument()
  })

  it('↑↓ navegam (circular) e Tab completa', async () => {
    render(<Controlado />)
    const campo = screen.getByRole('combobox')
    await userEvent.type(campo, 'village')
    expect(screen.getByText('5 sugestões')).toBeInTheDocument()
    await userEvent.keyboard('{ArrowDown}{ArrowDown}')
    expect(opcoes()[2]).toHaveAttribute('aria-selected', 'true')
    expect(campo).toHaveAttribute('aria-activedescendant', opcoes()[2].id)
    await userEvent.keyboard('{ArrowUp}{ArrowUp}{ArrowUp}')
    expect(opcoes()[4]).toHaveAttribute('aria-selected', 'true')
    await userEvent.keyboard('{Tab}')
    expect(campo).toHaveValue('minecraft:village_taiga')
    expect(campo).toHaveFocus()
    expect(screen.queryByRole('listbox')).toBeNull()
  })

  it('Enter completa; com a lista fechada envia', async () => {
    const aoEnviar = vi.fn()
    render(<Controlado aoEnviar={aoEnviar} />)
    const campo = screen.getByRole('combobox')
    await userEvent.type(campo, 'zen{Enter}')
    expect(campo).toHaveValue('cobbleverse:zen_garden')
    expect(aoEnviar).not.toHaveBeenCalled()
    await userEvent.keyboard('{Enter}')
    expect(aoEnviar).toHaveBeenCalledWith('cobbleverse:zen_garden')
  })

  it('Esc fecha e ↓ reabre; nome exato não mostra a lista', async () => {
    render(<Controlado />)
    const campo = screen.getByRole('combobox')
    await userEvent.type(campo, 'mans')
    await userEvent.keyboard('{Escape}')
    expect(screen.queryByRole('listbox')).toBeNull()
    expect(campo).toHaveAttribute('aria-expanded', 'false')
    await userEvent.keyboard('{ArrowDown}')
    expect(screen.getByRole('listbox')).toBeInTheDocument()
    await userEvent.clear(campo)
    await userEvent.type(campo, 'minecraft:mansion')
    expect(screen.queryByRole('listbox')).toBeNull()
  })

  it('clique completa sem perder o foco e o hover seleciona', async () => {
    render(<Controlado />)
    const campo = screen.getByRole('combobox')
    await userEvent.type(campo, 'village')
    fireEvent.mouseEnter(opcoes()[3])
    expect(opcoes()[3]).toHaveAttribute('aria-selected', 'true')
    fireEvent.mouseDown(opcoes()[1])
    expect(campo).toHaveValue('minecraft:village_plains')
    expect(campo).toHaveFocus()
  })

  it('janela de 8 rola com a seleção e mostra "mais N" em cima e embaixo', async () => {
    const muitas = Array.from({ length: 20 }, (_, i) => `m:item_${String(i).padStart(2, '0')}`)
    render(<Controlado opcoes={muitas} />)
    await userEvent.click(screen.getByRole('combobox'))
    await userEvent.keyboard('{ArrowDown>10/}')
    expect(screen.getByText('▲ mais 7')).toBeInTheDocument()
    expect(screen.getByText('▼ mais 5')).toBeInTheDocument()
    expect(opcoes()[3]).toHaveTextContent('m:item_10')
    expect(opcoes()[3]).toHaveAttribute('aria-selected', 'true')
  })

  it('sem resultado avisa, e o blur fecha', async () => {
    render(<Controlado />)
    const campo = screen.getByRole('combobox')
    await userEvent.type(campo, 'xyz')
    expect(screen.getByText('Nenhum resultado para “xyz”')).toBeInTheDocument()
    expect(campo).not.toHaveAttribute('aria-activedescendant')
    await userEvent.keyboard('{Tab}')
    expect(screen.queryByText(/Nenhum resultado/)).toBeNull()
  })

  it('com letra errada sugere o parecido, e Tab completa', async () => {
    render(<Controlado />)
    const campo = screen.getByRole('combobox')
    await userEvent.type(campo, 'minecraft:manshon')
    expect(screen.getByText(/Você quis dizer:/)).toHaveTextContent(
      'Nenhum resultado para “minecraft:manshon”. Você quis dizer:',
    )
    expect(screen.getAllByRole('option').map((o) => o.textContent)).toEqual(['minecraft:mansion'])
    await userEvent.keyboard('{Tab}')
    expect(campo).toHaveValue('minecraft:mansion')
  })

  it('lista assíncrona: carrega no primeiro foco, uma vez só', async () => {
    let resolver!: (l: string[]) => void
    const buscar = vi.fn(
      () =>
        new Promise<string[]>((ok) => {
          resolver = ok
        }),
    )
    render(<Controlado opcoes={buscar} />)
    const campo = screen.getByRole('combobox')
    await userEvent.click(campo)
    expect(screen.getByText('Carregando…')).toBeInTheDocument()
    await act(async () => resolver(['terralith:skylands', 'minecraft:plains']))
    expect(opcoes()).toHaveLength(2)
    await userEvent.type(campo, 's')
    expect(buscar).toHaveBeenCalledTimes(1)
  })

  it('lista assíncrona com erro avisa; trocar a função busca de novo', async () => {
    const falha = vi.fn(() => Promise.reject(new Error('x')))
    const { rerender } = render(<Controlado opcoes={falha} />)
    await userEvent.click(screen.getByRole('combobox'))
    expect(await screen.findByText('Não foi possível carregar a lista.')).toBeInTheDocument()
    const outra = vi.fn(() => Promise.resolve(['minecraft:desert']))
    rerender(<Controlado opcoes={outra} />)
    await userEvent.type(screen.getByRole('combobox'), 'd')
    expect(await screen.findByRole('option', { name: 'minecraft:desert' })).toBeInTheDocument()
  })

  it('resposta antiga não sobrescreve a lista nova', async () => {
    let lenta!: (l: string[]) => void
    const antiga = () =>
      new Promise<string[]>((ok) => {
        lenta = ok
      })
    const { rerender } = render(<Controlado opcoes={antiga} />)
    await userEvent.click(screen.getByRole('combobox'))
    const nova = () => Promise.resolve(['nova:a'])
    rerender(<Controlado opcoes={nova} />)
    await userEvent.type(screen.getByRole('combobox'), 'a')
    await act(async () => lenta(['velha:a']))
    expect(screen.getByRole('option')).toHaveTextContent('nova:a')
  })

  it('desabilitado pelo Field e funciona com rótulo próprio', () => {
    const { rerender } = render(
      <Field rotulo="Bioma" motivoDesabilitado="Ligue o servidor.">
        <Autocomplete valor="" aoMudar={vi.fn()} opcoes={ESTRUTURAS} />
      </Field>,
    )
    expect(screen.getByRole('combobox', { name: 'Bioma' })).toBeDisabled()
    rerender(
      <Autocomplete valor="" aoMudar={vi.fn()} opcoes={ESTRUTURAS} rotulo="Busca" desabilitado />,
    )
    expect(screen.getByRole('combobox', { name: 'Busca' })).toBeDisabled()
  })

  it('segurança: sugestões com HTML aparecem como texto', async () => {
    render(<Controlado opcoes={['<img src=x onerror=alert(1)>:x', 'mod:<b>negrito</b>']} />)
    await userEvent.click(screen.getByRole('combobox'))
    const lista = screen.getByRole('listbox')
    expect(lista.querySelector('img, b')).toBeNull()
    expect(opcoes()[0]).toHaveTextContent('<img src=x onerror=alert(1)>:x')
  })
})
