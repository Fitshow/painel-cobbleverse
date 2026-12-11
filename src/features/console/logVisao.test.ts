import type { LinhaLog } from '@/shared/api'

import {
  estaNoFim,
  filtrarLinhas,
  LINHAS_ANTES_DO_ERRO,
  partesDestaque,
  trechoDoErro,
} from './logVisao'

const l = (tipo: LinhaLog['tipo'], texto: string, hora = '18:00:00'): LinhaLog => ({
  hora,
  tipo,
  texto,
})

const LINHAS: LinhaLog[] = [
  l('info', 'Backup concluído'),
  l('entrada', 'Fitshow joined the game'),
  l('spawn', '[Spawn Notification] A shiny Eevee has spawned'),
  l('chat', '<ViviEluxy> corre aqui, shiny!'),
  l('warn', "Can't keep up!"),
  l('error', 'No data fixer registered for cobblemon:pokemon'),
  l('saida', 'Jhanos_ left the game'),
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
    expect(textos('chat')).toEqual(['<ViviEluxy> corre aqui, shiny!'])
    expect(textos('jogadores')).toEqual(['Fitshow joined the game', 'Jhanos_ left the game'])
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
