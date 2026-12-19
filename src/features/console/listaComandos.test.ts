import { CATEGORIAS, COMANDOS_UTEIS, filtrarComandos, marcadoresFechados } from './listaComandos'

describe('lista de comandos úteis', () => {
  it('tem os 31 comandos, sem repetir, todos sem barra e com marcadores fechados', () => {
    expect(COMANDOS_UTEIS).toHaveLength(31)
    expect(new Set(COMANDOS_UTEIS.map((c) => c.comando)).size).toBe(31)
    for (const c of COMANDOS_UTEIS) {
      expect(c.comando.startsWith('/'), c.comando).toBe(false)
      expect(marcadoresFechados(c.comando), c.comando).toBe(true)
      expect(c.comando).toBe(c.comando.trim())
      expect(c.descricao.length).toBeGreaterThan(0)
      expect(CATEGORIAS).toContain(c.categoria)
    }
  })

  it('confere os marcadores', () => {
    expect(marcadoresFechados('give <jogador> <item> [quantidade]')).toBe(true)
    expect(marcadoresFechados('say <mensagem')).toBe(false)
    expect(marcadoresFechados('kick [motivo>')).toBe(false)
    expect(marcadoresFechados('a <b [c]>')).toBe(false)
    expect(marcadoresFechados('fecha> antes')).toBe(false)
    // Abrir um marcador dentro de outro é erro, mesmo que o de dentro feche certo.
    expect(marcadoresFechados('[<a>')).toBe(false)
    expect(marcadoresFechados('<a [b]')).toBe(false)
  })

  it('filtra por categoria', () => {
    expect(filtrarComandos('Todos')).toHaveLength(31)
    expect(filtrarComandos('Cobblemon').map((c) => c.comando)).toEqual([
      'pokegiveother <jogador> <pokémon> [propriedades]',
      'execute at <jogador> run spawnpokemon <pokémon>',
      'pokeheal <jogador>',
    ])
    for (const categoria of CATEGORIAS) {
      expect(filtrarComandos(categoria).every((c) => c.categoria === categoria)).toBe(true)
    }
  })
})
