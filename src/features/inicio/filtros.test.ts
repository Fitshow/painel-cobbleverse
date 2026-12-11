import type { Jogador } from '@/shared/api'

import { dadosExemplo } from './exemplo'
import { filtrarJogadores, formatarGb, formatarSessao } from './filtros'

const base = dadosExemplo.jogadores
const nomes = (lista: Jogador[]) => lista.map((j) => j.nome)

describe('filtros da tela Início', () => {
  it('ordena por tempo de sessão, nome e ping', () => {
    expect(nomes(filtrarJogadores(base, '', 'todas', 'tempo'))).toEqual([
      'Fitshow',
      'ViviEluxy',
      'Jhanos_',
    ])
    expect(nomes(filtrarJogadores(base, '', 'todas', 'nome'))).toEqual([
      'Fitshow',
      'Jhanos_',
      'ViviEluxy',
    ])
    expect(nomes(filtrarJogadores(base, '', 'todas', 'ping'))).toEqual([
      'Fitshow',
      'ViviEluxy',
      'Jhanos_',
    ])
  })

  it('filtra por dimensão e pela busca sem diferenciar maiúsculas', () => {
    expect(nomes(filtrarJogadores(base, '', 'Nether', 'tempo'))).toEqual(['Jhanos_'])
    expect(filtrarJogadores(base, '', 'End', 'tempo')).toEqual([])
    expect(nomes(filtrarJogadores(base, '  vivi ', 'todas', 'tempo'))).toEqual(['ViviEluxy'])
    expect(filtrarJogadores(base, 'vivi', 'Nether', 'tempo')).toEqual([])
  })

  it('jogador sem ping vai para o fim e a lista original não muda', () => {
    const semPing = { ...base[0], nome: 'Zed', pingMs: null }
    const lista = [semPing, ...base]
    expect(nomes(filtrarJogadores(lista, '', 'todas', 'ping')).at(-1)).toBe('Zed')
    expect(lista[0].nome).toBe('Zed')
  })

  it('formata sessão e tamanhos', () => {
    expect(formatarSessao(38)).toBe('38 min')
    expect(formatarSessao(134)).toBe('2 h 14 min')
    expect(formatarSessao(-1)).toBe('—')
    expect(formatarSessao(Number.NaN)).toBe('—')
    expect(formatarGb(7.2 * 1024 ** 3)).toBe('7,2')
    expect(formatarGb(412 * 1024 ** 3)).toBe('412')
    expect(formatarGb(-5)).toBe('—')
  })
})
