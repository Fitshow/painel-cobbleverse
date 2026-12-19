import { CATEGORIAS, COMANDOS_UTEIS, filtrarComandos, marcadoresFechados } from './listaComandos'

describe('lista de comandos úteis', () => {
  it('tem os 40 comandos, sem repetir, todos sem barra e com marcadores fechados', () => {
    expect(COMANDOS_UTEIS).toHaveLength(40)
    expect(new Set(COMANDOS_UTEIS.map((c) => c.comando)).size).toBe(40)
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

  it('mensagens: JSON válido e só códigos § que o Minecraft conhece', () => {
    const mensagens = filtrarComandos('Mensagens')
    for (const { comando, descricao } of mensagens) {
      const json = comando.indexOf('{')
      if (json >= 0) {
        const texto = comando.slice(json).replace(/<[^>]+>/g, 'x')
        expect(() => JSON.parse(texto) as unknown, comando).not.toThrow()
      }
      for (const t of [comando, descricao]) {
        for (const m of t.matchAll(/§(.?)/g)) expect(m[1], t).toMatch(/^[0-9a-fk-or]$/)
      }
    }
    // As 16 cores, os 5 estilos e o §r estão explicados.
    const legenda = mensagens.map((c) => c.descricao).join(' ')
    for (const codigo of '0123456789abcdeflonmkr') expect(legenda).toContain(`§${codigo} `)
  })

  it('filtra por categoria', () => {
    expect(filtrarComandos('Todos')).toHaveLength(40)
    expect(filtrarComandos('Mensagens')).toHaveLength(10)
    expect(filtrarComandos('Servidor').map((c) => c.comando)).not.toContain('say <mensagem>')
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
