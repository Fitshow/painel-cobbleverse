import { maliciosas } from '@/test/maliciosas'

import {
  CENTRO_COORDENADAS,
  CENTRO_SPAWN,
  centroDoForm,
  chunkyEmCurso,
  coordenadas,
  descreverBlueMap,
  descreverChunky,
  descreverLocalizar,
  filtroDoForm,
  FORM_CHUNKY_INICIAL,
  FORM_LEDGER_INICIAL,
  linhasDoLedger,
  nomeDoMapa,
  novaSeed,
  opcoesDeOrigem,
  origemLocalizar,
  origemValida,
  RAIO_CHUNKY_MAXIMO,
  SEED_MAXIMO,
  temErro,
  validarChunky,
  validarLedger,
  validarSeed,
} from './formato'

const progresso = {
  situacao: 'rodando' as const,
  dimensao: 'minecraft:overworld',
  chunks: 23040,
  porcentagem: 64,
  velocidade: 142,
  restante: '0:01:32',
}

describe('Chunky', () => {
  it('sabe quando a pré-geração está em curso', () => {
    expect(chunkyEmCurso(null)).toBe(false)
    expect(chunkyEmCurso(progresso)).toBe(true)
    expect(chunkyEmCurso({ ...progresso, situacao: 'pausado' })).toBe(true)
    expect(chunkyEmCurso({ ...progresso, situacao: 'concluido' })).toBe(false)
  })

  it('descreve o progresso', () => {
    expect(descreverChunky(progresso)).toEqual({
      feito: '64% · 23.040 chunks',
      ritmo: '142 chunks/s · faltam 0:01:32',
    })
    expect(descreverChunky({ ...progresso, velocidade: null, restante: null }).ritmo).toBeNull()
  })

  it('valida raio e coordenadas', () => {
    expect(temErro(validarChunky(FORM_CHUNKY_INICIAL))).toBe(false)
    for (const raio of ['0', '-5', '1.5', 'abc', '', String(RAIO_CHUNKY_MAXIMO + 1)]) {
      expect(validarChunky({ ...FORM_CHUNKY_INICIAL, raio }).raio).not.toBeNull()
    }
    const coords = { ...FORM_CHUNKY_INICIAL, centro: CENTRO_COORDENADAS, x: '1e3', z: '' }
    const erros = validarChunky(coords)
    expect(erros.x).not.toBeNull()
    expect(erros.z).not.toBeNull()
    expect(validarChunky({ ...FORM_CHUNKY_INICIAL, x: 'x' }).x).toBeNull()
  })

  it('monta o centro', () => {
    expect(centroDoForm(FORM_CHUNKY_INICIAL)).toEqual({ tipo: 'spawn' })
    expect(
      centroDoForm({ ...FORM_CHUNKY_INICIAL, centro: CENTRO_COORDENADAS, x: ' 10 ', z: '-20' }),
    ).toEqual({ tipo: 'coordenadas', x: 10, z: -20 })
    expect(centroDoForm({ ...FORM_CHUNKY_INICIAL, centro: 'Fulano1' })).toEqual({
      tipo: 'jogador',
      nome: 'Fulano1',
    })
  })

  it('opções de origem e jogador que saiu', () => {
    expect(opcoesDeOrigem(['A1b'], true).map((o) => o.valor)).toEqual([
      CENTRO_SPAWN,
      'A1b',
      CENTRO_COORDENADAS,
    ])
    expect(opcoesDeOrigem([], false)).toHaveLength(1)
    expect(origemValida('A1b', ['A1b'])).toBe('A1b')
    expect(origemValida('Saiu', ['A1b'])).toBe(CENTRO_SPAWN)
    expect(origemValida(CENTRO_COORDENADAS, [], [CENTRO_COORDENADAS])).toBe(CENTRO_COORDENADAS)
  })
})

describe('BlueMap', () => {
  const status = {
    instalado: true,
    respondendo: true,
    mapas: ['world', 'world_the_nether', 'world_the_end', 'outro'],
    renderizacao: 'renderizando' as const,
    tarefas: 4,
    enderecoLocal: 'http://127.0.0.1:8100',
    enderecoAmigos: null,
  }

  it('descreve pronto e fora do ar', () => {
    expect(descreverBlueMap(status)).toEqual({
      rotulo: 'Pronto',
      tom: 'success',
      mapas: 'Overworld, Nether, End, outro',
      renderizacao: 'Renderizando · 4 tarefas na fila',
    })
    const fora = descreverBlueMap({
      ...status,
      respondendo: false,
      mapas: [],
      renderizacao: 'desconhecido',
    })
    expect(fora).toMatchObject({ rotulo: 'Fora do ar', mapas: 'Nenhum' })
    expect(fora.renderizacao).toBe('Sem informação')
    expect(descreverBlueMap({ ...status, renderizacao: 'parado' }).renderizacao).toBe('Em dia')
    expect(descreverBlueMap({ ...status, tarefas: null }).renderizacao).toBe('Renderizando')
    expect(descreverBlueMap({ ...status, instalado: false, respondendo: false })).toMatchObject({
      rotulo: 'Desligado',
      tom: 'neutral',
    })
  })

  it('nomeia mapas', () => {
    expect(nomeDoMapa('minecraft:overworld')).toBe('Overworld')
    expect(nomeDoMapa('nether')).toBe('Nether')
  })
})

describe('Localizar', () => {
  const achou = { achou: true, x: 10, y: null, z: -5, distancia: 1320, comando: 'locate' }

  it('descreve e copia o resultado', () => {
    expect(origemLocalizar(CENTRO_SPAWN)).toEqual({ tipo: 'spawn' })
    expect(origemLocalizar('A1b')).toEqual({ tipo: 'jogador', nome: 'A1b' })
    expect(descreverLocalizar(achou, 'minecraft:village_plains', { tipo: 'spawn' })).toBe(
      'minecraft:village_plains mais próximo do spawn: X 10, Z -5 (1.320 blocos)',
    )
    expect(
      descreverLocalizar({ ...achou, y: 64, distancia: null }, 'b', {
        tipo: 'jogador',
        nome: 'A1b',
      }),
    ).toBe('b mais próximo de A1b: X 10, Y 64, Z -5')
    expect(coordenadas(achou)).toBe('10 ~ -5')
    expect(coordenadas({ ...achou, y: 70 })).toBe('10 70 -5')
    const nada = { ...achou, achou: false, x: null, z: null }
    expect(coordenadas(nada)).toBeNull()
    expect(descreverLocalizar(nada, 'x', { tipo: 'spawn' })).toBe(
      'Nenhum x encontrado perto do spawn.',
    )
  })
})

describe('Ledger', () => {
  it('valida área e jogador', () => {
    expect(temErro(validarLedger(FORM_LEDGER_INICIAL))).toBe(false)
    const ruim = validarLedger({ ...FORM_LEDGER_INICIAL, y: '400', raio: '101', x: 'a' })
    expect(ruim.y).not.toBeNull()
    expect(ruim.raio).not.toBeNull()
    expect(ruim.x).not.toBeNull()
    const jogador = { ...FORM_LEDGER_INICIAL, modo: 'jogador' as const, x: 'a' }
    expect(validarLedger({ ...jogador, jogador: 'Fulano_1' })).toEqual({
      jogador: null,
      x: null,
      y: null,
      z: null,
      raio: null,
    })
  })

  it('segurança: nomes de jogador maliciosos não passam', () => {
    for (const nome of maliciosas('nomesJogador')) {
      expect(
        validarLedger({ ...FORM_LEDGER_INICIAL, modo: 'jogador', jogador: nome }).jogador,
        nome,
      ).not.toBeNull()
    }
  })

  it('monta o filtro e limpa as linhas', () => {
    expect(filtroDoForm(FORM_LEDGER_INICIAL)).toEqual({
      tipo: 'area',
      x: 0,
      y: 64,
      z: 0,
      raio: 10,
    })
    expect(filtroDoForm({ ...FORM_LEDGER_INICIAL, modo: 'jogador', jogador: 'Fulano1' })).toEqual({
      tipo: 'jogador',
      nome: 'Fulano1',
    })
    expect(linhasDoLedger(['----- Ledger -----', '', ' 5m a broke b ', '---- fim ----'])).toEqual([
      '5m a broke b',
    ])
  })
})

describe('Seed do reset', () => {
  it('valida como o Rust', () => {
    expect(validarSeed('manter', '')).toBeNull()
    expect(validarSeed('aleatoria', 'x y')).toBeNull()
    expect(validarSeed('definir', ' -42 ')).toBeNull()
    expect(validarSeed('definir', 'Pokémon_1')).toBeNull()
    for (const ruim of ['', ' ', 'a b', 'x=1', 'a\nb', '9'.repeat(SEED_MAXIMO + 1)]) {
      expect(validarSeed('definir', ruim), ruim).not.toBeNull()
    }
  })

  it('monta a seed para o backend', () => {
    expect(novaSeed('manter', 'x')).toEqual({ tipo: 'manter' })
    expect(novaSeed('aleatoria', '')).toEqual({ tipo: 'aleatoria' })
    expect(novaSeed('definir', ' 7 ')).toEqual({ tipo: 'definir', valor: '7' })
  })
})
