import { maliciosas } from '@/test/maliciosas'

import { conferirRelatorio, linkSparkValido } from './spark'

describe('link do relatório do Spark', () => {
  it('aceita o link do spark.lucko.me', () => {
    expect(linkSparkValido('https://spark.lucko.me/AbC123xyz')).toBe(true)
    const pronto = { estado: 'pronto', link: 'https://spark.lucko.me/AbC123xyz', em: 1 } as const
    expect(conferirRelatorio(pronto)).toBe(pronto)
    expect(conferirRelatorio({ estado: 'ocioso' })).toEqual({ estado: 'ocioso' })
  })

  it('segurança: só aceita link https do spark.lucko.me', () => {
    for (const texto of [
      'http://spark.lucko.me/AbC123',
      'https://spark.lucko.me.evil.com/AbC123',
      'https://spark.lucko.me@evil.com/AbC123',
      'https://evil.com/?https://spark.lucko.me/AbC123',
      'https://spark.lucko.me/',
      'https://spark.lucko.me/AbC123?x=1',
      'https://spark.lucko.me/AbC123#x',
      'https://spark.lucko.me/../../etc',
      'https://spark.lucko.me/AbC123\n',
      'javascript:alert(1)//https://spark.lucko.me/AbC123',
      `https://spark.lucko.me/${'a'.repeat(65)}`,
      ...maliciosas('urlsWebhook'),
      ...maliciosas('textoServidor'),
    ]) {
      expect(linkSparkValido(texto), texto).toBe(false)
      expect(conferirRelatorio({ estado: 'pronto', link: texto, em: 1 }).estado).toBe('erro')
    }
    expect(linkSparkValido(null)).toBe(false)
    expect(linkSparkValido(42)).toBe(false)
  })
})
