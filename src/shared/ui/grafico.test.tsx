import { render, screen, within } from '@testing-library/react'

import { maliciosas } from '@/test/maliciosas'

import { faixasDosLimites, horaDoInstante, type PontoGrafico } from './grafico'
import { DicaGrafico, LineChart } from './LineChart'
import { FAIXAS_MSPT, FAIXAS_TPS } from './numeros'

const INICIO = 1_796_865_600 // 2026-12-10 01:20 UTC

const serie: PontoGrafico[] = Array.from({ length: 60 }, (_, i) => ({
  instante: INICIO + i * 60,
  valor: i === 30 ? null : 18 + Math.sin(i / 5),
}))

function montar(props: Partial<Parameters<typeof LineChart>[0]> = {}) {
  return render(
    <LineChart
      titulo="TPS da última hora"
      serie={serie}
      largura={800}
      altura={240}
      dominioY={[0, 20]}
      {...props}
    />,
  )
}

describe('faixas e hora do gráfico', () => {
  it('monta as faixas de TPS (maior é melhor) e de MSPT (menor é melhor)', () => {
    expect(faixasDosLimites(FAIXAS_TPS, [0, 20])).toEqual([
      { de: 19, ate: 20, tom: 'success' },
      { de: 15, ate: 19, tom: 'warning' },
      { de: 0, ate: 15, tom: 'danger' },
    ])
    expect(faixasDosLimites(FAIXAS_MSPT, [0, 150])).toEqual([
      { de: 0, ate: 50, tom: 'success' },
      { de: 50, ate: 100, tom: 'warning' },
      { de: 100, ate: 150, tom: 'danger' },
    ])
    // Faixa que fica fora do domínio some.
    expect(faixasDosLimites(FAIXAS_MSPT, [0, 40])).toEqual([{ de: 0, ate: 40, tom: 'success' }])
  })

  it('formata a hora do instante', () => {
    expect(horaDoInstante(INICIO)).toMatch(/^\d{2}:\d{2}$/)
    expect(horaDoInstante(Number.NaN)).toBe('—')
  })
})

describe('LineChart', () => {
  it('desenha a linha de uma série simulada com eixo de tempo', () => {
    const { container } = montar()
    expect(screen.getByRole('figure', { name: 'TPS da última hora' })).toBeInTheDocument()
    expect(container.querySelector('.grafico-linha path')).not.toBeNull()
    expect(container.querySelectorAll('.grafico-eixo').length).toBeGreaterThanOrEqual(2)
  })

  it('preencher: a altura vem do cartão, não do gráfico', () => {
    const { container } = montar({ preencher: true })
    expect(container.querySelector('.grafico')).toHaveClass('grafico-preencher')
    expect(container.querySelector('.grafico-area')).not.toHaveAttribute('style')
  })

  it('desenha as faixas ao fundo e os marcadores de eventos', () => {
    const { container } = montar({
      faixas: faixasDosLimites(FAIXAS_TPS, [0, 20]),
      marcadores: [
        { instante: INICIO + 10 * 60, rotulo: 'Reinício' },
        { instante: INICIO + 40 * 60, rotulo: 'Backup' },
      ],
    })
    for (const tom of ['success', 'warning', 'danger']) {
      expect(container.querySelector(`.grafico-faixa-${tom}`)).not.toBeNull()
    }
    expect(container.querySelectorAll('.grafico-marcador').length).toBe(2)
    expect(container.querySelector('svg')!.textContent).toContain('Reinício')
  })

  it('a tabela de dados tem os valores, o ponto sem dado e os eventos', () => {
    montar({ unidade: 'ms', marcadores: [{ instante: INICIO, rotulo: 'Backup' }] })
    const tabela = screen.getByRole('table', { name: 'TPS da última hora' })
    expect(within(tabela).getByRole('columnheader', { name: 'Valor (ms)' })).toBeInTheDocument()
    expect(within(tabela).getAllByRole('row')).toHaveLength(61)
    expect(within(tabela).getByText('—')).toBeInTheDocument()
    expect(screen.getByText(/· Backup$/)).toBeInTheDocument()
  })

  it('sem dados não quebra', () => {
    const { container } = montar({ serie: [] })
    expect(container.querySelector('.grafico')).not.toBeNull()
  })

  it('ocupa a largura do bloco quando não recebe largura', () => {
    const { container } = render(<LineChart titulo="X" serie={serie} />)
    expect(container.querySelector('.recharts-responsive-container')).not.toBeNull()
  })

  it('dica mostra valor e hora', () => {
    render(
      <DicaGrafico
        active
        payload={[{ payload: { instante: INICIO, valor: 19.75 } }]}
        unidade="ms"
        formatarValor={(n) => n.toFixed(1)}
      />,
    )
    expect(screen.getByRole('status')).toHaveTextContent('19.8 ms')
    expect(screen.getByRole('status')).toHaveTextContent(horaDoInstante(INICIO))
  })

  it('dica sem ponto ativo não aparece e ponto sem dado diz isso', () => {
    const { container, rerender } = render(<DicaGrafico formatarValor={String} />)
    expect(container).toBeEmptyDOMElement()
    rerender(
      <DicaGrafico
        active
        payload={[{ payload: { instante: INICIO, valor: null } }]}
        formatarValor={String}
      />,
    )
    expect(screen.getByRole('status')).toHaveTextContent('sem dado')
  })

  it('rótulos como texto', () => {
    const rotulos = maliciosas('textoServidor').slice(0, 6)
    const { container } = montar({
      titulo: '<b>titulo</b>',
      marcadores: rotulos.map((rotulo, i) => ({ instante: INICIO + i * 300, rotulo })),
    })
    expect(
      container.querySelector('script, img[src="x"], foreignObject, b, a[href^="javascript"]'),
    ).toBeNull()
    expect(screen.getAllByText('<img src=x onerror=alert(1)>').length).toBeGreaterThanOrEqual(1)
    expect(screen.getByRole('figure', { name: '<b>titulo</b>' })).toBeInTheDocument()
  })
})
