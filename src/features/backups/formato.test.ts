import type { Backup } from '@/shared/api'

import {
  backupMaisRecente,
  formatarQuando,
  formatarTamanho,
  haQuantoTempo,
  lerVisao,
  marcasDaFaixa,
  nomeDoBackup,
  numerarBackups,
  opcoesManter,
  ROTULO_ORIGEM,
  salvarVisao,
  serieDeTamanhos,
} from './formato'

describe('formato da tela Backups', () => {
  it('tamanho como o Explorador', () => {
    expect(formatarTamanho(1.6 * 1024 ** 3)).toBe('1,6 GB')
    expect(formatarTamanho(35 * 1024 ** 2)).toBe('35 MB')
    expect(formatarTamanho(512 * 1024)).toBe('512 KB')
    expect(formatarTamanho(null)).toBe('—')
    expect(formatarTamanho(-1)).toBe('—')
    expect(formatarTamanho(Number.NaN)).toBe('—')
  })

  it('data relativa: hoje, ontem, dia do ano e outro ano', () => {
    const agora = new Date(2026, 11, 11, 20, 0)
    expect(formatarQuando(new Date(2026, 11, 11, 18, 0).toISOString(), agora)).toBe('Hoje, 18:00')
    expect(formatarQuando(new Date(2026, 11, 10, 23, 41).toISOString(), agora)).toBe('Ontem, 23:41')
    expect(formatarQuando(new Date(2026, 11, 5, 21, 0).toISOString(), agora)).toBe('05/12, 21:00')
    expect(formatarQuando(new Date(2025, 0, 2, 9, 5).toISOString(), agora)).toBe(
      '02/01/2025, 09:05',
    )
    expect(formatarQuando('2026-12-11T18:00:00', agora)).toBe('Hoje, 18:00')
    expect(formatarQuando('nada', agora)).toBe('—')
  })

  it('nome: comentário ou arquivo sem pasta e extensão', () => {
    const base = { criadoEm: '', origem: 'automatico' as const, tamanhoBytes: 1 }
    expect(nomeDoBackup({ ...base, arquivo: 'world/2026-12-10_18.00.00.zip', nome: null })).toBe(
      '2026-12-10_18.00.00',
    )
    expect(nomeDoBackup({ ...base, arquivo: 'a.tar.gz', nome: null })).toBe('a')
    expect(nomeDoBackup({ ...base, arquivo: 'a.zip', nome: 'antes da raid' })).toBe('antes da raid')
  })

  it('o backup feito ao desligar não aparece como manual', () => {
    expect(ROTULO_ORIGEM.ao_desligar).toBe('Ao desligar')
  })

  it('quantos manter inclui o valor atual', () => {
    expect(opcoesManter(12)).toEqual([6, 12, 24, 48])
    expect(opcoesManter(10)).toEqual([6, 10, 12, 24, 48])
  })
})

describe('indicadores e gráfico', () => {
  const agora = new Date(2026, 11, 11, 20, 0)
  const antes = (min: number) => new Date(agora.getTime() - min * 60_000).toISOString()
  const b = (min: number, tamanhoBytes: number, origem: Backup['origem'] = 'automatico') => ({
    arquivo: `${min}.zip`,
    criadoEm: min < 0 ? 'data ruim' : antes(min),
    nome: null,
    origem,
    tamanhoBytes,
  })

  it.each([
    [0, 'agora mesmo'],
    [25, 'há 25 min'],
    [60, 'há 1 h'],
    [23 * 60 + 59, 'há 23 h'],
    [24 * 60, 'há 1 dia'],
    [50 * 60, 'há 2 dias'],
  ])('%i min atrás: %s', (min, texto) => {
    expect(haQuantoTempo(antes(min), agora)).toBe(texto)
  })

  it('data inválida e relógio adiantado não quebram', () => {
    expect(haQuantoTempo('x', agora)).toBe('—')
    expect(haQuantoTempo(antes(-5), agora)).toBe('agora mesmo')
  })

  it('acha o mais recente em qualquer ordem, sem contar data inválida', () => {
    expect(backupMaisRecente([])).toBeNull()
    expect(backupMaisRecente([b(-1, 1), b(50, 1), b(10, 1), b(90, 1)])?.arquivo).toBe('10.zip')
  })

  it('numera do mais antigo (1) ao mais novo, em qualquer ordem', () => {
    const numeros = numerarBackups([b(10, 1), b(90, 1), b(50, 1)])
    expect([...numeros]).toEqual([
      ['90.zip', 1],
      ['50.zip', 2],
      ['10.zip', 3],
    ])
    expect(numerarBackups([]).size).toBe(0)
  })

  it('série pelo número do backup, sem ponto nos de antes de reset', () => {
    const GB = 1024 ** 3
    const serie = serieDeTamanhos([b(10, 1.4 * GB), b(50, 1.2 * GB), b(30, 5, 'antes_reset')])
    expect(serie.unidade).toBe('GB')
    expect(serie.pontos).toEqual([
      { instante: 1, valor: 1.2 },
      { instante: 3, valor: 1.4 },
    ])
    expect(serie.numeros).toEqual([1, 2, 3])
    expect(serie.descrever(3)).toBe('Backup 3 · 11/12 19:50')
    expect(serie.descrever(9)).toBe('Backup 9 · —')
    expect(serie.diferencaBytes).toBeCloseTo(0.2 * GB, 0)
    expect(serie.marcas[0]).toBeGreaterThan(1)
    expect(serieDeTamanhos([b(1, 35 * 1024 ** 2)])).toMatchObject({
      unidade: 'MB',
      diferencaBytes: 0,
    })
    expect(serieDeTamanhos([])).toMatchObject({
      pontos: [],
      numeros: [],
      unidade: 'MB',
      diferencaBytes: 0,
    })
  })

  it('diferença de poucos KB aparece: o eixo fica na faixa dos tamanhos', () => {
    const serie = serieDeTamanhos([
      b(30, 1_508_811_271),
      b(20, 1_508_835_479),
      b(10, 1_508_825_677),
    ])
    expect(serie.unidade).toBe('MB')
    expect(formatarTamanho(serie.diferencaBytes)).toBe('24 KB')
    const [primeira, ultima] = [serie.marcas[0], serie.marcas[serie.marcas.length - 1]]
    const valores = serie.pontos.map((p) => p.valor!)
    const ocupado = (Math.max(...valores) - Math.min(...valores)) / (ultima - primeira)
    expect(ocupado).toBeGreaterThan(0.4)
    // As marcas continuam diferentes depois de formatadas.
    const textos = serie.marcas.map((m) => m.toFixed(serie.casas))
    expect(new Set(textos).size).toBe(textos.length)
  })

  it.each([
    [1.2, 1.9],
    [0, 3],
    [1438.91, 1438.93],
    [35, 35],
    [0, 0],
    [0.2, 120],
  ])('marcas redondas cobrem de %d a %d', (min, max) => {
    const { marcas } = marcasDaFaixa(min, max)
    expect(marcas.length).toBeGreaterThanOrEqual(3)
    expect(marcas.length).toBeLessThanOrEqual(7)
    expect(marcas[0]).toBeGreaterThanOrEqual(0)
    expect(marcas[0]).toBeLessThanOrEqual(min)
    expect(marcas[marcas.length - 1]).toBeGreaterThan(max)
  })

  it('visão desde o zero: a menor marca é zero', () => {
    const GB = 1024 ** 3
    const serie = serieDeTamanhos([b(20, 1.4 * GB), b(10, 1.5 * GB)], 'zero')
    expect(serie.marcas[0]).toBe(0)
    expect(serie.unidade).toBe('GB')
    expect(serie.pontos.map((p) => p.valor)).toEqual([1.4, 1.5])
  })

  it('visão de diferença: compara com o anterior, com sinal, e o primeiro fica sem ponto', () => {
    const lista = [b(40, 10_240_000), b(30, 10_250_240), b(20, 5, 'antes_reset'), b(10, 10_245_120)]
    const serie = serieDeTamanhos(lista, 'diferenca')
    expect(serie.unidade).toBe('KB')
    expect(serie.pontos).toEqual([
      { instante: 1, valor: null },
      { instante: 2, valor: 10 },
      { instante: 4, valor: -5 },
    ])
    expect(serie.marcas[0]).toBeLessThan(-5)
    expect(serie.marcas).toContain(0)
    expect(serieDeTamanhos([b(2, 2e9), b(1, 5e8)], 'diferenca').unidade).toBe('GB')
    // Todos iguais: o zero fica no meio.
    const iguais = serieDeTamanhos([b(2, 9), b(1, 9)], 'diferenca').marcas
    expect(iguais[0]).toBe(-iguais[iguais.length - 1])
  })

  it('a visão escolhida fica salva; valor estranho volta para a padrão', () => {
    localStorage.clear()
    expect(lerVisao()).toBe('ajustado')
    salvarVisao('diferenca')
    expect(lerVisao()).toBe('diferenca')
    localStorage.setItem('painel-cobbleverse:grafico-backups', '<script>')
    expect(lerVisao()).toBe('ajustado')
    const ler = vi.spyOn(Storage.prototype, 'getItem').mockImplementation(() => {
      throw new Error('bloqueado')
    })
    const gravar = vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => {
      throw new Error('bloqueado')
    })
    expect(lerVisao()).toBe('ajustado')
    expect(() => salvarVisao('zero')).not.toThrow()
    ler.mockRestore()
    gravar.mockRestore()
    localStorage.clear()
  })
})
