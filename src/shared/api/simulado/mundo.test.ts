import { describe, expect, it } from 'vitest'

import { maliciosas } from '@/test/maliciosas'

import { ErroApi } from '../erros'
import { criarBackendSimulado } from '.'
import { criarMundoSimulado, MUNDO_SIMULADO, SEED_MAXIMO, validarSeed } from './mundo'

describe('reset do mundo no simulado', () => {
  it('reseta com o nome certo e o servidor desligado', async () => {
    const { resetarMundo } = criarMundoSimulado(() => true)
    await expect(resetarMundo(MUNDO_SIMULADO, { tipo: 'manter' })).resolves.toEqual({
      mundoAntigo: 'backups/mundos-antigos/resetados/world_antigo_simulado_1',
      monumentosGuardados: true,
    })
    const segundo = await resetarMundo(MUNDO_SIMULADO, { tipo: 'aleatoria' })
    expect(segundo.mundoAntigo).toBe('backups/mundos-antigos/resetados/world_antigo_simulado_2')
  })

  it('segurança: recusa nome errado, inclusive caminhos maliciosos', async () => {
    const { resetarMundo } = criarMundoSimulado(() => true)
    for (const nome of ['', 'World', 'world ', ...maliciosas('caminhos')]) {
      await expect(resetarMundo(nome, { tipo: 'manter' })).rejects.toThrow('não é o nome do mundo')
    }
  })

  it('recusa com o servidor ligado', async () => {
    const backend = criarBackendSimulado()
    await backend.iniciarServidor()
    await expect(backend.resetarMundo('world', { tipo: 'manter' })).rejects.toThrow(
      'Desligue o servidor',
    )
  })

  it('confere a seed digitada como o Rust', async () => {
    const { resetarMundo } = criarMundoSimulado(() => true)
    expect(validarSeed(' -42 ')).toBe('-42')
    expect(validarSeed('Pokémon_1')).toBe('Pokémon_1')
    expect(validarSeed('a'.repeat(SEED_MAXIMO))).toHaveLength(SEED_MAXIMO)
    for (const ruim of ['', '  ', 'a b', 'x=1', 'a\nb', 'ç;rm', '9'.repeat(SEED_MAXIMO + 1)]) {
      expect(() => validarSeed(ruim)).toThrow(ErroApi)
      await expect(resetarMundo('world', { tipo: 'definir', valor: ruim })).rejects.toBeInstanceOf(
        ErroApi,
      )
    }
  })
})
