import { maliciosas } from '@/test/maliciosas'

import {
  adicionarAoHistorico,
  CHAVE_HISTORICO,
  completar,
  ehPerigoso,
  HISTORICO_MAXIMO,
  lerHistorico,
  salvarHistorico,
  semBarra,
  temControle,
} from './regrasComando'

beforeEach(() => localStorage.clear())

describe('regras do campo de comando', () => {
  it('tira a barra do começo', () => {
    expect(semBarra('/list')).toBe('list')
    expect(semBarra('  //say oi')).toBe('say oi')
    expect(semBarra('say a/b')).toBe('say a/b')
  })

  it('acha quebra de linha e caracteres de controle', () => {
    expect(temControle('say oi')).toBe(false)
    for (const c of [
      'say oi\nop X',
      'say oi\rstop',
      'a\u0000',
      '\u001b[31m',
      'say oi\u0085stop',
      'x\u007f',
    ]) {
      expect(temControle(c)).toBe(true)
    }
    const comControle = maliciosas('comandos')
      .map((c) => semBarra(c).trim())
      .filter((c) => [...c].some((ch) => (ch.codePointAt(0) ?? 0) < 0x20))
    expect(comControle.length).toBeGreaterThan(0)
    for (const c of comControle) expect(temControle(c)).toBe(true)
  })

  it('reconhece os comandos perigosos pela primeira palavra', () => {
    for (const c of [
      'stop',
      'Stop',
      '/ban Fulano griefing',
      'kick Fulano',
      'op Fulano',
      'deop X',
    ]) {
      expect(ehPerigoso(c)).toBe(true)
    }
    for (const c of ['list', 'say stop', 'stopsound @a', 'give Fitshow minecraft:stone 1', '']) {
      expect(ehPerigoso(c)).toBe(false)
    }
  })

  it('histórico guarda os últimos 50, sem repetir, e sobrevive ao recarregar', () => {
    let h: string[] = []
    for (let i = 0; i < 60; i++) h = adicionarAoHistorico(h, `say ${i}`)
    expect(h).toHaveLength(HISTORICO_MAXIMO)
    expect(h[0]).toBe('say 59')
    h = adicionarAoHistorico(h, 'say 30')
    expect(h[0]).toBe('say 30')
    expect(h.filter((c) => c === 'say 30')).toHaveLength(1)
    salvarHistorico(h)
    expect(lerHistorico()).toEqual(h)
  })

  it('histórico estragado ou com controle é ignorado', () => {
    localStorage.setItem(CHAVE_HISTORICO, '{ quebrado')
    expect(lerHistorico()).toEqual([])
    localStorage.setItem(CHAVE_HISTORICO, JSON.stringify(['list', 42, 'say a\nop X', null]))
    expect(lerHistorico()).toEqual(['list'])
    localStorage.setItem(CHAVE_HISTORICO, '"texto"')
    expect(lerHistorico()).toEqual([])
  })

  it('Tab completa a última palavra', () => {
    const sugestoes = ['ViviEluxy', 'Fitshow', 'minecraft:shears', 'minecraft:diamond']
    expect(completar('give Vi', sugestoes)).toBe('give ViviEluxy ')
    expect(completar('give ViviEluxy minecraft:s', sugestoes)).toBe(
      'give ViviEluxy minecraft:shears ',
    )
    expect(completar('give ViviEluxy minecraft:', sugestoes)).toBe(
      'give ViviEluxy minecraft:diamond ',
    )
    expect(completar('tp fit', sugestoes)).toBe('tp Fitshow ')
    expect(completar('give ', sugestoes)).toBe('give ')
    expect(completar('give Zz', sugestoes)).toBe('give Zz')
    expect(completar('give Fitshow', sugestoes)).toBe('give Fitshow')
  })
})
