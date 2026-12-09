import { render, screen } from '@testing-library/react'

import { FAIXAS_MSPT, FAIXAS_TPS, KpiCard, numeroOuNulo, ProgressBar, tomPorFaixa } from '.'

function valor(container: HTMLElement) {
  return container.querySelector('.kpi-valor') as HTMLElement
}

describe('KpiCard', () => {
  it('mostra rótulo, valor formatado, unidade e nota', () => {
    const { container } = render(
      <KpiCard rotulo="Memória" valor={7.25} unidade="GB" nota="de 12 GB (60%)" />,
    )
    expect(screen.getByRole('group', { name: 'Memória' })).toBeInTheDocument()
    expect(valor(container)).toHaveTextContent('7,3 GB')
    expect(valor(container)).toHaveClass('kpi-neutro')
    expect(screen.getByText('de 12 GB (60%)')).toHaveClass('subtle')
  })

  it('usa separador de milhar e formatação própria', () => {
    const { container, rerender } = render(<KpiCard rotulo="Entidades" valor={1842} />)
    expect(valor(container)).toHaveTextContent('1.842')
    rerender(<KpiCard rotulo="CPU" valor={26} formatar={(n) => `${n}%`} className="extra" />)
    expect(valor(container)).toHaveTextContent('26%')
  })

  it.each([
    [20, 'kpi-success', 'bom'],
    [19, 'kpi-success', 'bom'],
    [18.9, 'kpi-warning', 'atenção'],
    [15, 'kpi-warning', 'atenção'],
    [14.9, 'kpi-danger', 'crítico'],
  ])('TPS %s fica %s e anuncia "%s"', (tps, classe, palavra) => {
    const { container } = render(<KpiCard rotulo="TPS" valor={tps} faixas={FAIXAS_TPS} />)
    expect(valor(container)).toHaveClass(classe)
    expect(valor(container)).toHaveTextContent(`(${palavra})`)
  })

  it('aceita um tom fixo', () => {
    const { container } = render(<KpiCard rotulo="Erros" valor={3} faixas="danger" />)
    expect(valor(container)).toHaveClass('kpi-danger')
  })

  it.each([undefined, null, NaN, Infinity, 'abc', '12abc', {}, [], true])(
    'segurança: valor %p mostra — sem cor e sem quebrar',
    (entrada) => {
      const { container } = render(
        <KpiCard rotulo="TPS" valor={entrada} faixas={FAIXAS_TPS} unidade="ms" />,
      )
      expect(valor(container)).toHaveTextContent('—sem dados')
      expect(valor(container)).toHaveClass('kpi-neutro')
      expect(valor(container)).not.toHaveTextContent('ms')
    },
  )

  it('tom fixo some quando não há valor', () => {
    const { container } = render(<KpiCard rotulo="Erros" valor={null} faixas="danger" />)
    expect(valor(container)).toHaveClass('kpi-neutro')
  })
})

describe('ProgressBar', () => {
  it('anuncia a porcentagem e o texto do valor', () => {
    render(
      <ProgressBar rotulo="Memória em uso" valor={7.2} max={12} textoValor="7,2 GB de 12 GB" />,
    )
    const barra = screen.getByRole('progressbar', { name: 'Memória em uso' })
    expect(barra).toHaveAttribute('aria-valuenow', '60')
    expect(barra).toHaveAttribute('aria-valuemin', '0')
    expect(barra).toHaveAttribute('aria-valuemax', '100')
    expect(barra).toHaveAttribute('aria-valuetext', '7,2 GB de 12 GB (60%)')
    expect(barra.firstElementChild).toHaveStyle({ width: '60%' })
    expect(barra).toHaveClass('bar-brand')
  })

  it.each([
    [-20, 0],
    [0, 0],
    [55, 55],
    [100, 100],
    [250, 100],
  ])('limita %s entre 0 e 100 (vira %s)', (entrada, esperado) => {
    render(<ProgressBar rotulo="Disco" valor={entrada} tom="warning" />)
    const barra = screen.getByRole('progressbar')
    expect(barra).toHaveAttribute('aria-valuenow', String(esperado))
    expect(barra).toHaveAttribute('aria-valuetext', `${esperado}%`)
    expect(barra.firstElementChild).toHaveStyle({ width: `${esperado}%` })
  })

  it.each([0, -5, NaN])('max inválido (%s) vira 100', (max) => {
    render(<ProgressBar rotulo="X" valor={40} max={max} />)
    expect(screen.getByRole('progressbar')).toHaveAttribute('aria-valuenow', '40')
  })

  it.each([undefined, null, 'cheio', NaN, {}])(
    'segurança: valor %p deixa a barra vazia e anuncia sem dados',
    (entrada) => {
      render(<ProgressBar rotulo="Memória" valor={entrada} className="extra" />)
      const barra = screen.getByRole('progressbar')
      expect(barra).not.toHaveAttribute('aria-valuenow')
      expect(barra).toHaveAttribute('aria-valuetext', 'sem dados')
      expect(barra.firstElementChild).toHaveStyle({ width: '0%' })
    },
  )
})

describe('faixas e números', () => {
  it('MSPT: menor é melhor', () => {
    expect(tomPorFaixa(31, FAIXAS_MSPT)).toBe('success')
    expect(tomPorFaixa(50, FAIXAS_MSPT)).toBe('success')
    expect(tomPorFaixa(80, FAIXAS_MSPT)).toBe('warning')
    expect(tomPorFaixa(100, FAIXAS_MSPT)).toBe('warning')
    expect(tomPorFaixa(101, FAIXAS_MSPT)).toBe('danger')
    expect(tomPorFaixa(null, FAIXAS_MSPT)).toBe('neutro')
  })

  it('numeroOuNulo aceita números e textos numéricos simples', () => {
    expect(numeroOuNulo(' 19,8 ')).toBe(19.8)
    expect(numeroOuNulo('-3')).toBe(-3)
    expect(numeroOuNulo('1e3')).toBeNull()
    expect(numeroOuNulo('')).toBeNull()
  })
})
