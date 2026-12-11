import type { SerieMetricas } from '@/shared/api'

import {
  bytesParaGb,
  cpuDoPc,
  marcadoresDe,
  periodoDoBackend,
  pontosDe,
  recortar,
  rotuloDoMarcador,
} from './dados'

const serie: SerieMetricas = {
  pontos: [0, 600, 1000, 1500, 1800].map((t) => ({
    instante: 10_000 + t,
    tps: 20,
    mspt: 30,
    memoriaBytes: 2 * 1024 ** 3,
    cpu: 160,
  })),
  marcadores: [
    { instante: 10_100, tipo: 'reinicio', detalhe: null },
    { instante: 11_500, tipo: 'backup', detalhe: null },
    { instante: 11_700, tipo: 'entrada', detalhe: 'Fitshow' },
  ],
}

describe('dados da tela Desempenho', () => {
  it('15 min sai da série de 1 h; os outros períodos passam direto', () => {
    expect(periodoDoBackend('15m')).toBe('1h')
    expect(periodoDoBackend('6h')).toBe('6h')
    expect(recortar(serie, '1h', 11_800)).toBe(serie)
    const quinze = recortar(serie, '15m', 11_800)
    expect(quinze.pontos.map((p) => p.instante)).toEqual([11_000, 11_500, 11_800])
    expect(quinze.marcadores.map((m) => m.tipo)).toEqual(['backup', 'entrada'])
  })

  it('converte memória e divide a CPU pelos núcleos, entre 0 e 100%', () => {
    expect(bytesParaGb(3 * 1024 ** 3)).toBe(3)
    expect(bytesParaGb(null)).toBeNull()
    expect(cpuDoPc(160, 8)).toBe(20)
    expect(cpuDoPc(900, 8)).toBe(100)
    expect(cpuDoPc(-5, 8)).toBe(0)
    expect(cpuDoPc(50, 0)).toBe(50)
    expect(cpuDoPc(null, 8)).toBeNull()
    expect(cpuDoPc(Number.NaN, 8)).toBeNull()
  })

  it('pontos e marcadores para o gráfico', () => {
    expect(pontosDe(serie, (p) => p.tps)[0]).toEqual({ instante: 10_000, valor: 20 })
    expect(marcadoresDe(serie).map((m) => m.rotulo)).toEqual([
      'Reinício',
      'Backup',
      'Fitshow entrou',
    ])
    expect(rotuloDoMarcador({ instante: 1, tipo: 'entrada', detalhe: null })).toBe('Entrada')
  })
})
