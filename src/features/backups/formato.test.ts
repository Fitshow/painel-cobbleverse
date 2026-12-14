import {
  formatarQuando,
  formatarTamanho,
  nomeDoBackup,
  opcoesManter,
  ROTULO_ORIGEM,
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
