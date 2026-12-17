import { maliciosas } from '@/test/maliciosas'

import {
  agruparRegras,
  CHAVES_PROPRIEDADES,
  GRUPOS_REGRAS,
  errosDo,
  formularioDe,
  gb,
  listarNomes,
  mudancas,
  opcoesDistancia,
  ordenarAvisos,
  ordenarRegras,
  porcentagem,
  ROTULO_REGRA,
  textoPendentes,
  valorDaRegra,
  type DadosConfig,
  type FormConfig,
} from './formato'

const dados: DadosConfig = {
  propriedades: {
    difficulty: 'normal',
    gamemode: 'survival',
    pvp: 'true',
    'enable-command-block': 'false',
    'max-players': '20',
    'view-distance': '10',
    'simulation-distance': '10',
    motd: 'Servidor dos amigos',
    'server-port': '25565',
  },
  regras: [
    { nome: 'spawnRadius', valor: 10 },
    { nome: 'keepInventory', valor: true },
  ],
  config: {
    versao: 1,
    pastaServidor: 'D:\\Servidor',
    java: 'C:\\Java\\bin\\java.exe',
    xmsMb: 4096,
    xmxMb: 8192,
    portaRcon: 25575,
  },
  raids: [
    { estrelas: 1, porcentagem: 100 },
    { estrelas: 2, porcentagem: 85 },
  ],
  avisos: [
    { id: 'legendary', ligada: true, cor: '6' },
    { id: 'shiny', ligada: true, cor: null },
  ],
}

function form(): FormConfig {
  return formularioDe(dados)
}

describe('formulário', () => {
  it('monta o formulário só com as chaves editáveis, em texto', () => {
    const f = form()
    expect(Object.keys(f.propriedades)).toEqual([...CHAVES_PROPRIEDADES])
    expect(f.propriedades).not.toHaveProperty('server-port')
    expect(f.regras).toEqual({ spawnRadius: '10', keepInventory: 'true' })
    expect(f.raids).toEqual({ 1: '100', 2: '85' })
    expect(f.avisos.map((a) => a.id)).toEqual(['shiny', 'legendary'])
    expect(f).toMatchObject({ xmxMb: 8192, java: 'C:\\Java\\bin\\java.exe', pasta: 'D:\\Servidor' })
  })

  it('chave ausente vira texto vazio', () => {
    const f = formularioDe({ ...dados, propriedades: {} })
    expect(f.propriedades.motd).toBe('')
  })

  it('limpo não tem mudanças; cada grupo conta o que mudou', () => {
    const original = form()
    expect(mudancas(original, form())).toEqual([])
    const alterado: FormConfig = {
      ...form(),
      propriedades: { ...original.propriedades, difficulty: 'hard', pvp: 'false' },
      regras: { ...original.regras, keepInventory: 'false' },
      xmxMb: 6144,
      java: 'C:\\Outro\\java.exe',
      pasta: 'D:\\Outra',
      raids: { ...original.raids, 2: '50' },
      avisos: original.avisos.map((a) => (a.id === 'legendary' ? { ...a, cor: 'c' } : a)),
    }
    expect(mudancas(original, alterado)).toEqual([
      { grupo: 'propriedades', item: 'difficulty' },
      { grupo: 'propriedades', item: 'pvp' },
      { grupo: 'regras', item: 'keepInventory' },
      { grupo: 'painel', item: 'memoria' },
      { grupo: 'painel', item: 'java' },
      { grupo: 'painel', item: 'pasta' },
      { grupo: 'raids', item: '2' },
      { grupo: 'avisos', item: 'legendary' },
    ])
    const ligada = { ...form(), avisos: original.avisos.map((a) => ({ ...a, ligada: false })) }
    expect(mudancas(original, ligada)).toHaveLength(2)
    const nova = {
      ...form(),
      avisos: [...original.avisos, { id: 'alpha', ligada: true, cor: 'e' }],
    }
    expect(mudancas(original, nova)).toEqual([{ grupo: 'avisos', item: 'alpha' }])
  })

  it('valor da game rule com o tipo certo', () => {
    expect(valorDaRegra('true')).toBe(true)
    expect(valorDaRegra('false')).toBe(false)
    expect(valorDaRegra(' 42 ')).toBe(42)
  })
})

describe('validação', () => {
  it('formulário lido não tem erros', () => {
    expect(errosDo(form())).toEqual({})
  })

  it('aponta cada campo errado', () => {
    const f = form()
    const erros = errosDo({
      ...f,
      propriedades: { ...f.propriedades, 'max-players': '0', motd: 'x'.repeat(151) },
      regras: { ...f.regras, spawnRadius: '-1' },
      raids: { 1: '101', 2: '' },
      java: '  ',
      pasta: 'D:\\a\u0000b',
    })
    expect(Object.keys(erros).sort()).toEqual(
      ['java', 'max-players', 'motd', 'pasta', 'raid:1', 'raid:2', 'regra:spawnRadius'].sort(),
    )
    expect(erros.motd).toBe('Use até 150 caracteres.')
    expect(erros.java).toBe('Informe o caminho.')
    expect(erros.pasta).toBe('Caminho com caractere inválido.')
  })

  it('segurança: números maliciosos nunca passam', () => {
    const f = form()
    for (const texto of maliciosas('numeros')) {
      const erros = errosDo({
        ...f,
        propriedades: { ...f.propriedades, 'max-players': texto },
        regras: { ...f.regras, spawnRadius: texto },
        raids: { 1: texto },
      })
      expect(erros, texto).toHaveProperty('max-players')
      expect(erros, texto).toHaveProperty('regra:spawnRadius')
      expect(erros, texto).toHaveProperty('raid:1')
    }
  })

  it('segurança: MOTD com quebra de linha ou controle é recusado', () => {
    const f = form()
    for (const motd of ['a\nenable-rcon=true', 'a\rb', 'a\u0007b']) {
      expect(errosDo({ ...f, propriedades: { ...f.propriedades, motd } }).motd).toBe(
        'Sem quebra de linha nem caractere de controle.',
      )
    }
    for (const texto of maliciosas('textoServidor')) {
      const erro = errosDo({ ...f, propriedades: { ...f.propriedades, motd: texto } }).motd
      const temControle = /\p{Cc}/u.test(texto)
      const longo = [...texto].length > 150
      expect(Boolean(erro), JSON.stringify(texto)).toBe(temControle || longo)
    }
  })
})

describe('textos e listas', () => {
  it('distâncias incluem o valor do arquivo', () => {
    expect(opcoesDistancia('10').map((o) => o.valor)).toContain('10')
    expect(opcoesDistancia('7').map((o) => o.valor)).toContain('7')
    expect(opcoesDistancia('99').map((o) => o.valor)).not.toContain('99')
    expect(opcoesDistancia('abc')[0]).toEqual({ valor: '4', rotulo: '4 chunks' })
  })

  it('game rules conhecidas primeiro, na ordem dos rótulos', () => {
    const regras = ordenarRegras([
      { nome: 'zzz' },
      { nome: 'aaa' },
      { nome: 'doInsomnia' },
      { nome: 'keepInventory' },
    ])
    expect(regras.map((r) => r.nome)).toEqual(['keepInventory', 'doInsomnia', 'aaa', 'zzz'])
    expect(Object.keys(ROTULO_REGRA)).toHaveLength(31)
  })

  it('avisos na ordem da tela, desconhecidos no fim', () => {
    const lista = ordenarAvisos([
      { id: 'novo', ligada: true, cor: null },
      { id: 'alpha', ligada: true, cor: 'e' },
      { id: 'shiny', ligada: true, cor: null },
    ])
    expect(lista.map((a) => a.id)).toEqual(['shiny', 'alpha', 'novo'])
  })

  it('faixa de pendentes no singular e no plural', () => {
    expect(listarNomes([])).toBe('')
    expect(listarNomes(['memória'])).toBe('Memória')
    expect(listarNomes(['dificuldade', 'memória', 'raids', 'memória'])).toBe(
      'Dificuldade, memória e raids',
    )
    expect(textoPendentes(['memória'])).toEqual({
      titulo: '1 alteração pendente.',
      detalhe: 'Memória só vale depois de reiniciar o servidor.',
    })
    expect(textoPendentes(['dificuldade', 'memória'])).toEqual({
      titulo: '2 alterações pendentes.',
      detalhe: 'Dificuldade e memória só valem depois de reiniciar o servidor.',
    })
  })

  it('memória em GB', () => {
    expect(gb(8192)).toBe('8 GB')
    expect(gb(6656)).toBe('6,5 GB')
  })
})

describe('grupos das game rules', () => {
  it('agrupa só as que existem, interruptores antes dos números, desconhecidas em Outras', () => {
    const grupos = agruparRegras({
      spawnRadius: '10',
      keepInventory: 'true',
      fallDamage: 'false',
      zRegraNova: 'true',
      aRegraNova: '3',
    })
    expect(grupos).toEqual([
      { titulo: 'Jogadores', regras: ['keepInventory', 'spawnRadius'] },
      { titulo: 'Dano', regras: ['fallDamage'] },
      { titulo: 'Outras', regras: ['zRegraNova', 'aRegraNova'] },
    ])
    expect(agruparRegras({})).toEqual([])
  })

  it('cada regra conhecida está em um grupo só', () => {
    const todas = GRUPOS_REGRAS.flatMap((g) => g.regras)
    expect(new Set(todas).size).toBe(todas.length)
    expect([...todas].sort()).toEqual(Object.keys(ROTULO_REGRA).sort())
  })
})

describe('porcentagem', () => {
  it('limita a barra entre 0 e 100', () => {
    expect(porcentagem('55')).toBe(55)
    expect(porcentagem('150')).toBe(100)
    expect(porcentagem('-5')).toBe(0)
    expect(porcentagem('12.5')).toBe(12.5)
  })

  it('texto que não é número vira 0 e nada passa da faixa', () => {
    for (const texto of ['', '  ', 'abc', 'NaN', 'Infinity', ...maliciosas('numeros')]) {
      expect(porcentagem(texto)).toBeGreaterThanOrEqual(0)
      expect(porcentagem(texto)).toBeLessThanOrEqual(100)
    }
    expect(porcentagem('abc')).toBe(0)
    expect(porcentagem('Infinity')).toBe(0)
    expect(porcentagem('')).toBe(0)
  })
})
