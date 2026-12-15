import type { LinhaLog } from '@/shared/api'

import {
  estaNoFim,
  estimarAltura,
  faixaPorPosicao,
  filtrarLinhas,
  LINHAS_ANTES_DO_ERRO,
  partesDestaque,
  posicoesDasLinhas,
  trechoDoErro,
} from './logVisao'

const l = (tipo: LinhaLog['tipo'], texto: string, hora = '18:00:00'): LinhaLog => ({
  hora,
  tipo,
  texto,
})

const LINHAS: LinhaLog[] = [
  l('info', 'Backup concluído'),
  l('entrada', 'Fulano1 joined the game'),
  l('spawn', '[Spawn Notification] A shiny Eevee has spawned'),
  l('chat', '<Visitante> corre aqui, shiny!'),
  l('warn', "Can't keep up!"),
  l('error', 'No data fixer registered for cobblemon:pokemon'),
  l('saida', 'Jacare_ left the game'),
]

const textos = (filtro: Parameters<typeof filtrarLinhas>[1], busca = '') =>
  filtrarLinhas(LINHAS, filtro, busca).map((v) => v.linha.texto)

describe('visão do log', () => {
  it('filtra por tipo', () => {
    expect(textos('tudo')).toHaveLength(7)
    expect(textos('erros')).toEqual([
      "Can't keep up!",
      'No data fixer registered for cobblemon:pokemon',
    ])
    expect(textos('chat')).toEqual(['<Visitante> corre aqui, shiny!'])
    expect(textos('jogadores')).toEqual(['Fulano1 joined the game', 'Jacare_ left the game'])
    expect(textos('spawns')).toEqual(['[Spawn Notification] A shiny Eevee has spawned'])
  })

  it('busca sem diferenciar maiúsculas e guarda a posição original', () => {
    expect(textos('tudo', 'SHINY')).toHaveLength(2)
    expect(filtrarLinhas(LINHAS, 'tudo', 'fixer')[0].indice).toBe(5)
    expect(textos('chat', 'eevee')).toEqual([])
  })

  it('separa os pedaços que batem com a busca', () => {
    expect(partesDestaque('Um Shiny e outro shiny', 'shiny')).toEqual([
      { texto: 'Um ', destaque: false },
      { texto: 'Shiny', destaque: true },
      { texto: ' e outro ', destaque: false },
      { texto: 'shiny', destaque: true },
    ])
    expect(partesDestaque('abc', '')).toEqual([{ texto: 'abc', destaque: false }])
    expect(partesDestaque('<img src=x>', 'img')).toEqual([
      { texto: '<', destaque: false },
      { texto: 'img', destaque: true },
      { texto: ' src=x>', destaque: false },
    ])
  })

  it('trecho do erro tem o erro e as 20 linhas de antes', () => {
    const muitas = Array.from({ length: 30 }, (_, i) => l('info', `linha ${i}`))
    muitas.push(l('error', 'Exceção no tick', '18:30:00'))
    const trecho = trechoDoErro(muitas, 30).split('\n')
    expect(trecho).toHaveLength(LINHAS_ANTES_DO_ERRO + 1)
    expect(trecho[0]).toBe('[18:00:00] INFO linha 10')
    expect(trecho.at(-1)).toBe('[18:30:00] ERROR Exceção no tick')
    expect(trechoDoErro(LINHAS, 5).split('\n')).toHaveLength(6)
  })

  it('sabe quando a rolagem está no fim', () => {
    expect(estaNoFim(9700, 10000, 300)).toBe(true)
    expect(estaNoFim(9680, 10000, 300)).toBe(true)
    expect(estaNoFim(5000, 10000, 300)).toBe(false)
  })
})

describe('linhas com quebra de texto', () => {
  it('estima a altura pelas letras que cabem na largura', () => {
    expect(estimarAltura('abc', 10, 20, 22)).toBe(22)
    expect(estimarAltura('', 10, 20, 22)).toBe(22)
    expect(estimarAltura('a'.repeat(25), 10, 20, 22)).toBe(62)
    // Antes de medir a caixa, conta como uma linha só.
    expect(estimarAltura('a'.repeat(25), 0, 20, 22)).toBe(22)
    expect(estimarAltura('a'.repeat(25), -5, 20, 22)).toBe(22)
  })

  it('soma as alturas e acha as linhas que aparecem', () => {
    expect(posicoesDasLinhas([22, 62, 22])).toEqual([0, 22, 84, 106])
    const posicoes = posicoesDasLinhas(Array.from({ length: 100 }, (_, i) => (i === 50 ? 500 : 20)))
    expect(faixaPorPosicao(posicoes, 0, 100)).toEqual({ inicio: 0, fim: 16 })
    // Dentro da linha alta: ela continua desenhada.
    expect(faixaPorPosicao(posicoes, 1200, 100)).toEqual({ inicio: 40, fim: 61 })
    expect(faixaPorPosicao(posicoes, 99_999, 100).fim).toBe(100)
    expect(faixaPorPosicao([0], 0, 100)).toEqual({ inicio: 0, fim: 0 })
  })
})
