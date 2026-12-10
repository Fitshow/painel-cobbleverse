import { render } from '@testing-library/react'

import {
  Badge,
  EmptyState,
  ErrorState,
  KpiCard,
  nomeValido,
  PlayerAvatar,
  ProgressBar,
  urlDaCabeca,
} from '@/shared/ui'

import { LISTAS_MALICIOSAS, maliciosas } from './maliciosas'

describe('lista de entradas maliciosas', () => {
  it('tem as 8 listas do modelo de ameaças, todas com itens únicos', () => {
    expect(LISTAS_MALICIOSAS.sort()).toEqual(
      [
        'caminhos',
        'comandos',
        'entradasZip',
        'idsJogo',
        'nomesJogador',
        'numeros',
        'textoServidor',
        'urlsWebhook',
      ].sort(),
    )
    for (const lista of LISTAS_MALICIOSAS) {
      const itens = maliciosas(lista)
      expect(itens.length).toBeGreaterThan(5)
      expect(new Set(itens).size).toBe(itens.length)
    }
  })
})

describe('o front já recusa ou escapa as entradas maliciosas', () => {
  it.each(maliciosas('nomesJogador'))('nome de jogador %j é recusado e nunca vira URL', (nome) => {
    expect(nomeValido(nome)).toBe(false)
    expect(urlDaCabeca(nome, 32)).toBeNull()
    const { container } = render(<PlayerAvatar nome={nome} />)
    expect(container.querySelector('img')).toBeNull()
  })

  it.each(maliciosas('textoServidor'))('texto do servidor %j aparece só como texto', (texto) => {
    const { container } = render(
      <>
        <Badge>{texto}</Badge>
        <EmptyState titulo={texto} mensagem={texto} />
        <ErrorState erro={texto} />
      </>,
    )
    expect(container.querySelector('script, img, svg:not(.estado-icone), a, b')).toBeNull()
    expect(container.textContent).toContain(texto.slice(0, 20))
  })

  it.each(maliciosas('numeros'))('número %j vira — sem quebrar', (valor) => {
    const { container } = render(
      <>
        <KpiCard rotulo="TPS" valor={valor} />
        <ProgressBar rotulo="Memória" valor={valor} />
      </>,
    )
    expect(container.querySelector('.kpi-valor')).toHaveTextContent('—')
    expect(container.querySelector('[role="progressbar"]')).toHaveAttribute(
      'aria-valuetext',
      'sem dados',
    )
  })
})
