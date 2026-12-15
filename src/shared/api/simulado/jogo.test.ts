import { maliciosas } from '@/test/maliciosas'

import { ErroApi } from '../erros'
import { AVISO_PROXIMO_INICIO, criarJogoSimulado, validarAvisos, validarRaids } from './jogo'

describe('raids no simulado', () => {
  it('lê e grava as chances', async () => {
    const jogo = criarJogoSimulado()
    expect((await jogo.obterRaids()).map((r) => r.porcentagem)).toEqual([
      100, 85, 70, 55, 40, 25, 15,
    ])
    await expect(jogo.salvarRaids([{ estrelas: 7, porcentagem: 20 }])).resolves.toBe(
      AVISO_PROXIMO_INICIO,
    )
    expect((await jogo.obterRaids())[6].porcentagem).toBe(20)
  })

  it('segurança: porcentagem de 0 a 100 e estrelas de 1 a 7', () => {
    const ruins: unknown[] = [
      [],
      [{ estrelas: 0, porcentagem: 10 }],
      [{ estrelas: 8, porcentagem: 10 }],
      [{ estrelas: 1, porcentagem: 101 }],
      [{ estrelas: 1, porcentagem: -1 }],
      [{ estrelas: 1, porcentagem: 1.5 }],
      [
        { estrelas: 1, porcentagem: 1 },
        { estrelas: 1, porcentagem: 2 },
      ],
      Array.from({ length: 8 }, (_, i) => ({ estrelas: (i % 7) + 1, porcentagem: 1 })),
      ...maliciosas('numeros').map((n) => [{ estrelas: 1, porcentagem: n }]),
    ]
    for (const ruim of ruins) {
      expect(() => validarRaids(ruim as never)).toThrow(ErroApi)
    }
    expect(() => validarRaids([{ estrelas: 1, porcentagem: 0 }])).not.toThrow()
  })
})

describe('avisos de spawn no simulado', () => {
  it('lê, liga, desliga e troca a cor', async () => {
    const jogo = criarJogoSimulado()
    const antes = await jogo.obterAvisosSpawn()
    expect(antes.find((a) => a.id === 'shiny')).toEqual({ id: 'shiny', ligada: true, cor: null })
    expect(antes.find((a) => a.id === 'alpha')?.ligada).toBe(false)
    await jogo.salvarAvisosSpawn([
      { id: 'legendary', ligada: false, cor: 'c' },
      { id: 'alpha', ligada: true, cor: null },
    ])
    const depois = await jogo.obterAvisosSpawn()
    expect(depois.find((a) => a.id === 'legendary')).toEqual({
      id: 'legendary',
      ligada: false,
      cor: 'c',
    })
    expect(depois.find((a) => a.id === 'alpha')).toEqual({ id: 'alpha', ligada: true, cor: 'e' })
  })

  it('segurança: só categorias e cores conhecidas', () => {
    const ruins: unknown[] = [
      [],
      [{ id: 'Legendary', ligada: true, cor: null }],
      [{ id: 'shiny', ligada: true, cor: 'c' }],
      [{ id: 'legendary', ligada: true, cor: 'g' }],
      [{ id: 'legendary', ligada: true, cor: '§c' }],
      [{ id: 'legendary', ligada: 'sim', cor: null }],
      [
        { id: 'legendary', ligada: true, cor: null },
        { id: 'legendary', ligada: false, cor: null },
      ],
      Array.from({ length: 9 }, () => ({ id: 'shiny', ligada: true, cor: null })),
      ...maliciosas('caminhos').map((id) => [{ id, ligada: false, cor: null }]),
    ]
    for (const ruim of ruins) {
      expect(() => validarAvisos(ruim as never)).toThrow(ErroApi)
    }
  })
})
