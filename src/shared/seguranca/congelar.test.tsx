import { render, screen } from '@testing-library/react'

import { LineChart } from '@/shared/ui'

import { congelarPrototipos } from './congelar'

describe('congelarPrototipos', () => {
  // Este arquivo roda isolado: o congelamento não vaza para os outros testes.
  beforeAll(() => congelarPrototipos())

  it('impede a poluição do Object.prototype', () => {
    expect(Object.isFrozen(Object.prototype)).toBe(true)
    expect(() => {
      ;(Object.prototype as Record<string, unknown>).admin = true
    }).toThrow(TypeError)
    expect(({} as Record<string, unknown>).admin).toBeUndefined()
  })

  it('não deixa trocar as propriedades que todo objeto herda', () => {
    const original = {}.toString
    const prototipo = Object.prototype as unknown as Record<string, unknown>
    for (const chave of ['toString', 'valueOf', 'constructor', 'hasOwnProperty']) {
      expect(() => {
        prototipo[chave] = () => 'trocado'
      }).toThrow(TypeError)
      expect(() => Object.defineProperty(prototipo, chave, { value: 1 })).toThrow(TypeError)
    }
    expect({}.toString).toBe(original)
    expect({}.constructor).toBe(Object)
  })

  it('um objeto ainda pode ter a própria versão, sem afetar os outros', () => {
    const objeto: Record<string, unknown> = {}
    objeto.valueOf = () => 42
    expect(Number(objeto)).toBe(42)
    expect(Object.keys(objeto)).toEqual(['valueOf'])
    expect(Number.isNaN(Number({}))).toBe(true)
    const funcao = Object.assign(() => 1, { valueOf: () => 7 })
    expect(Number(funcao)).toBe(7)
  })

  it('pode ser chamado de novo (recarga em desenvolvimento)', () => {
    expect(() => congelarPrototipos()).not.toThrow()
  })

  it('os gráficos, já carregados, continuam desenhando', () => {
    render(
      <LineChart
        titulo="TPS"
        largura={400}
        serie={[
          { instante: 1_700_000_000_000, valor: 20 },
          { instante: 1_700_000_005_000, valor: 18.5 },
        ]}
      />,
    )
    expect(screen.getAllByText(/TPS/).length).toBeGreaterThan(0)
  })
})
