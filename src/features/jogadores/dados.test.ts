import { acaoDaLista, historicoComWhitelist, textoSucesso } from './dados'
import { agruparPorDia, duracao, rotuloDia } from './sessoes'

const listas = (whitelist: string[]) => ({
  whitelist: whitelist.map((nome) => ({ nome, uuid: '' })),
  ops: [],
  banidos: [],
})

describe('dados da tela Jogadores', () => {
  it('quem está na whitelist sem jogar entra no histórico com 0 min, sem repetir', () => {
    const semana = [{ nome: 'Fulano1', minutosSemana: 90 }]
    expect(historicoComWhitelist(semana, listas(['FULANO1', 'Visitante']))).toEqual([
      { nome: 'Fulano1', minutosSemana: 90 },
      { nome: 'Visitante', minutosSemana: 0 },
    ])
    expect(historicoComWhitelist([], listas([]))).toEqual([])
  })

  it('cada lista vira a ação certa; banir não sai por aqui', () => {
    expect(acaoDaLista('whitelist', true)).toBe('whitelist_adicionar')
    expect(acaoDaLista('whitelist', false)).toBe('whitelist_remover')
    expect(acaoDaLista('ops', true)).toBe('op')
    expect(acaoDaLista('ops', false)).toBe('deop')
    expect(acaoDaLista('banidos', false)).toBe('pardon')
    expect(acaoDaLista('banidos', true)).toBeNull()
  })

  it('texto do toast de cada ação', () => {
    expect(textoSucesso('kick', 'Fulano1')).toBe('Fulano1 foi expulso.')
    expect(textoSucesso('ban', 'Fulano1')).toBe('Fulano1 foi banido.')
    expect(textoSucesso('whitelist_remover', 'Fulano1')).toBe('Fulano1 saiu da whitelist.')
  })

  it('sessões por dia, com total, duração e dia da semana', () => {
    const s = (dia: string, entrada: number, minutos: number) => ({
      dia,
      entrada,
      saida: entrada + minutos * 60,
      minutos,
    })
    const dias = agruparPorDia([
      s('2026-12-14', 1, 30),
      s('2026-12-14', 9999, 45),
      s('2026-12-15', 2, 5),
    ])
    expect(dias.map((d) => [d.dia, d.total, d.sessoes.length])).toEqual([
      ['2026-12-14', 75, 2],
      ['2026-12-15', 5, 1],
    ])
    expect(rotuloDia('2026-12-14')).toBe('Seg, 14/12')
    expect(rotuloDia('<b>x</b>')).toBe('<b>x</b>')
    expect(duracao(125)).toBe('2 h 05 min')
    expect(duracao(38)).toBe('38 min')
  })
})
