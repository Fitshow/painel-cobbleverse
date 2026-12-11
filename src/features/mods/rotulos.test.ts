import type { Pacote } from '@/shared/api'
import { maliciosas } from '@/test/maliciosas'

import {
  conferirSoltos,
  filtrar,
  itensDoCliente,
  modsDoCliente,
  origemDe,
  textoParaAmigos,
} from './rotulos'

function pacote(p: Partial<Pacote>): Pacote {
  return {
    tipo: 'mod',
    arquivo: 'x.jar',
    nome: 'X',
    versao: '1.0',
    origem: 'servidor',
    ligado: true,
    clienteTambem: false,
    ...p,
  }
}

describe('origem', () => {
  it('modpack, servidor e cliente também', () => {
    expect(origemDe(pacote({ origem: 'cobbleverse' }))).toEqual({
      texto: 'COBBLEVERSE',
      tom: 'neutral',
    })
    expect(origemDe(pacote({ origem: 'cobbleverse', ligado: false })).texto).toBe(
      'COBBLEVERSE · desligado',
    )
    expect(origemDe(pacote({}))).toEqual({ texto: 'Servidor', tom: 'brand' })
    expect(origemDe(pacote({ clienteTambem: true })).texto).toBe('Servidor · cliente também')
  })

  it('datapacks editados e mods desligados de propósito', () => {
    const dp = (arquivo: string) =>
      origemDe(pacote({ tipo: 'datapack', arquivo, origem: 'cobbleverse' }))
    expect(dp('COBBLEVERSE-DP-v32.zip')).toEqual({
      texto: 'Editado · IVs perfeitos em lendários',
      tom: 'warning',
    })
    expect(dp('Servidor-Regras.zip').texto).toBe('Servidor · game rules')
    expect(dp('Servidor-Avisos-Spawn.zip').texto).toBe('Servidor · avisos sem coordenadas')
    const c2me = pacote({ arquivo: 'c2me-fabric-0.4.0.jar', origem: 'cobbleverse' })
    expect(origemDe({ ...c2me, ligado: false }).texto).toBe(
      'COBBLEVERSE · desligado (exige Java 25)',
    )
    expect(origemDe(c2me).texto).toBe('COBBLEVERSE')
    expect(origemDe(pacote({ arquivo: 'cobbleverse-dp.jar' })).texto).toBe('Servidor')
  })
})

describe('cliente', () => {
  const lista = [
    pacote({ nome: 'Chunk Loaders', versao: '1.2.9', clienteTambem: true }),
    pacote({ nome: 'Desligado', clienteTambem: true, ligado: false }),
    pacote({ nome: 'Sem versão', versao: null, clienteTambem: true }),
    pacote({ nome: 'Só servidor' }),
    pacote({ tipo: 'datapack', nome: 'DP', clienteTambem: true }),
  ]

  it('só os mods ligados que o cliente precisa', () => {
    expect(modsDoCliente(lista).map((p) => p.nome)).toEqual(['Chunk Loaders', 'Sem versão'])
    expect(itensDoCliente(lista, '1.8.0')).toEqual([
      'COBBLEVERSE 1.8.0',
      'Chunk Loaders 1.2.9',
      'Sem versão',
    ])
    expect(itensDoCliente([], null)).toEqual(['COBBLEVERSE'])
  })

  it('texto para os amigos', () => {
    expect(textoParaAmigos(['COBBLEVERSE 1.8.0', 'Chunk Loaders 1.2.9'])).toBe(
      'Para entrar no servidor, tenha no seu perfil:\n- COBBLEVERSE 1.8.0\n- Chunk Loaders 1.2.9',
    )
  })
})

describe('filtro', () => {
  it('por aba e por nome ou arquivo, sem diferenciar maiúsculas', () => {
    const lista = [
      pacote({ nome: 'Cobblemon', arquivo: 'cobblemon.jar' }),
      pacote({ nome: 'Chunky', arquivo: 'Chunky-1.4.jar' }),
      pacote({ tipo: 'datapack', nome: 'Terralith', arquivo: 'Terralith.zip' }),
    ]
    expect(filtrar(lista, 'mod', '').map((p) => p.nome)).toEqual(['Cobblemon', 'Chunky'])
    expect(filtrar(lista, 'mod', ' CHUNKY ').map((p) => p.nome)).toEqual(['Chunky'])
    expect(filtrar(lista, 'mod', '1.4').map((p) => p.nome)).toEqual(['Chunky'])
    expect(filtrar(lista, 'datapack', 'terra').map((p) => p.nome)).toEqual(['Terralith'])
    for (const termo of maliciosas('comandos'))
      expect(() => filtrar(lista, 'mod', termo)).not.toThrow()
  })
})

describe('segurança: arquivos soltos', () => {
  it('aceita só um .jar por vez', () => {
    expect(conferirSoltos(['C:\\Downloads\\mod.jar'])).toEqual({
      caminho: 'C:\\Downloads\\mod.jar',
    })
    expect(conferirSoltos(['/home/eu/Mod.JAR'])).toEqual({ caminho: '/home/eu/Mod.JAR' })
    expect(conferirSoltos([])).toEqual({ erro: 'Arraste um arquivo .jar por vez.' })
    expect(conferirSoltos(['/a.jar', '/b.jar'])).toEqual({
      erro: 'Arraste um arquivo .jar por vez.',
    })
    for (const caminho of ['/x.zip', '/x.jar.exe', '/.jar', '/pasta/', 'C:\\x.exe', '/a\nb.jar']) {
      expect(conferirSoltos([caminho])).toEqual({
        erro: 'Só arquivos .jar podem ser adicionados como mod.',
      })
    }
    for (const caminho of maliciosas('caminhos')) {
      const r = conferirSoltos([caminho])
      if ('caminho' in r) expect(r.caminho).toMatch(/\.jar$/i)
    }
  })
})
