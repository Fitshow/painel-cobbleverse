import { maliciosas } from '@/test/maliciosas'
import { jogadoresExemplo } from '@/test/fixtures'

import libRs from '../../../../src-tauri/src/lib.rs?raw'

import { ErroApi } from '../erros'
import type { AcaoLedger, CentroChunky, FiltroLedger, ValorGameRule } from '../tipos'
import { MARCA_SIMULADO } from './dados'
import { criarBackendSimulado } from '.'

describe('criarBackendSimulado', () => {
  const backend = criarBackendSimulado()

  it('se identifica como simulado', () => {
    expect(backend.modo).toBe('simulado')
    expect(backend.marca).toBe(MARCA_SIMULADO)
  })

  it('devolve as propriedades de exemplo (uma cópia nova a cada chamada)', async () => {
    const a = await backend.lerPropriedades('D:/Server Mine')
    a.motd = 'mudado'
    expect((await backend.lerPropriedades('D:/Server Mine')).motd).toBe('COBBLEVERSE dos amigos')
  })

  it('recusa pasta vazia', async () => {
    await expect(backend.lerPropriedades('  ')).rejects.toBeInstanceOf(ErroApi)
  })

  it('normaliza comandos como o backend', async () => {
    await expect(backend.validarComando('  /list ')).resolves.toBe('list')
    await expect(backend.validarComando('//list')).resolves.toBe('list')
    await expect(backend.validarComando('/ /list')).resolves.toBe('list')
    await expect(backend.validarComando('a'.repeat(256))).resolves.toHaveLength(256)
  })

  it.each([
    '',
    '   ',
    '/',
    '//',
    'say oi\u0085stop',
    'say oi\u009bstop',
    '/ / ',
    'say oi\nstop',
    'say oi\rstop',
    'say\u0000',
    'a'.repeat(257),
  ])('recusa o comando %j', async (comando) => {
    await expect(backend.validarComando(comando)).rejects.toBeInstanceOf(ErroApi)
  })

  it('reconhece eventos no log como o backend', async () => {
    await expect(
      backend.interpretarLinhaLog('[20:15:01] [Server thread/INFO]: Fulano1 joined the game'),
    ).resolves.toEqual({ tipo: 'entrou', jogador: 'Fulano1' })
    await expect(backend.interpretarLinhaLog('Visitante left the game')).resolves.toEqual({
      tipo: 'saiu',
      jogador: 'Visitante',
    })
    await expect(
      backend.interpretarLinhaLog('[x]: Done (41.5s)! For help, type "help"'),
    ).resolves.toEqual({ tipo: 'pronto' })
    await expect(backend.interpretarLinhaLog('[x]: Stopping server')).resolves.toEqual({
      tipo: 'parando',
    })
    await expect(backend.interpretarLinhaLog("[x]: Can't keep up!")).resolves.toBeNull()
  })

  it('entrega eventos emitidos aos ouvintes até cancelar', async () => {
    const estados: string[] = []
    const jogadores: number[] = []
    const cancelar = await backend.ouvir('servidor://estado', (e) => estados.push(e))
    await backend.ouvir('jogadores://mudou', (j) => jogadores.push(j.length))
    backend.emitir('servidor://estado', 'iniciando')
    backend.emitir('jogadores://mudou', jogadoresExemplo)
    cancelar()
    backend.emitir('servidor://estado', 'online')
    expect(estados).toEqual(['iniciando'])
    expect(jogadores).toEqual([3])
  })

  it('troca o título da aba', async () => {
    await backend.definirTituloJanela('Mundo · Painel COBBLEVERSE')
    expect(document.title).toBe('Mundo · Painel COBBLEVERSE')
  })
})

describe('configuração do painel no modo simulado', () => {
  const valida = {
    versao: 1,
    pastaServidor: 'D:\\Server Mine',
    java: 'C:\\Java\\zulu21\\bin\\java.exe',
    xmsMb: 4096,
    xmxMb: 8192,
    portaRcon: 25575,
  }

  it('devolve a configuração de exemplo (uma cópia nova a cada chamada)', async () => {
    const backend = criarBackendSimulado()
    const a = await backend.obterConfig()
    a.pastaServidor = 'mudado'
    expect((await backend.obterConfig()).pastaServidor).toBe('D:\\Server Cobbleverse\\servidor')
  })

  it('salva a configuração válida e devolve o que gravou', async () => {
    const backend = criarBackendSimulado()
    const salva = await backend.salvarConfig({ ...valida, versao: 0, xmxMb: 14336 })
    expect(salva).toMatchObject({ versao: 1, xmxMb: 14336 })
    expect(await backend.obterConfig()).toEqual(salva)
    await expect(
      backend.salvarConfig({ ...valida, java: '/opt/jdk-21/bin/java' }),
    ).resolves.toBeTruthy()
  })

  it.each([
    ['pasta vazia', { pastaServidor: '' }],
    ['pasta relativa', { pastaServidor: '..\\..\\Windows' }],
    ['raiz do disco', { pastaServidor: 'D:\\' }],
    ['Java que não é java.exe', { java: 'C:\\Windows\\System32\\cmd.exe' }],
    ['Java com comando junto', { java: 'java.exe & calc' }],
    ['Java relativo', { java: 'java.exe' }],
    ['Xmx acima da RAM', { xmxMb: 14337 }],
    ['Xmx abaixo do mínimo', { xmxMb: 2047, xmsMb: 2047 }],
    ['Xmx não inteiro', { xmxMb: Number.NaN }],
    ['Xms acima do Xmx', { xmsMb: 9000 }],
    ['Xms abaixo do mínimo', { xmsMb: 2047 }],
    ['porta baixa', { portaRcon: 80 }],
    ['porta alta', { portaRcon: 70000 }],
    ['porta quebrada', { portaRcon: 1.5 }],
  ])('recusa %s sem mudar o que estava salvo', async (_caso, mudanca) => {
    const backend = criarBackendSimulado()
    const antes = await backend.obterConfig()
    await expect(backend.salvarConfig({ ...valida, ...mudanca })).rejects.toBeInstanceOf(ErroApi)
    expect(await backend.obterConfig()).toEqual(antes)
  })

  it('testa a configuração e aponta os problemas', async () => {
    const backend = criarBackendSimulado()
    await expect(backend.testarConfig(valida)).resolves.toEqual({
      pastaOk: true,
      jarServidor: 'fabric-server-launch.jar',
      versaoJava: 21,
      problemas: [],
    })
    await expect(backend.limitesMemoria()).resolves.toEqual({
      ramTotalMb: 16384,
      minimoMb: 2048,
      maximoMb: 14336,
    })
    const ruim = await backend.testarConfig({ ...valida, pastaServidor: '', java: 'calc.exe' })
    expect(ruim).toMatchObject({ pastaOk: false, jarServidor: null, versaoJava: null })
    expect(ruim.problemas).toHaveLength(2)
  })
})

describe('níveis das ações no modo simulado', () => {
  it('espelha a tabela do Rust (uma cópia nova a cada chamada)', async () => {
    const backend = criarBackendSimulado()
    const niveis = await backend.niveisAcoes()
    expect(niveis.salvar_config).toBe('A')
    expect(niveis.enviar_comando).toBe('A')
    expect(niveis.validar_comando).toBe('V')
    expect(Object.values(niveis).every((n) => ['V', 'O', 'A'].includes(n))).toBe(true)
    niveis.salvar_config = 'V'
    expect((await backend.niveisAcoes()).salvar_config).toBe('A')
  })

  it('tem um nível para cada comando do lib.rs', async () => {
    const inicio = libRs.indexOf('generate_handler![') + 'generate_handler!['.length
    const comandos = libRs
      .slice(inicio, libRs.indexOf(']', inicio))
      .split(',')
      .map((c: string) => c.trim().split('::').pop())
      .filter(Boolean)
      .sort()
    expect(comandos.length).toBeGreaterThanOrEqual(7)
    expect(Object.keys(await criarBackendSimulado().niveisAcoes()).sort()).toEqual(comandos)
  })
})

describe('processo do servidor no modo simulado', () => {
  it('inicia, fica online e para, avisando cada estado', async () => {
    vi.useFakeTimers()
    const backend = criarBackendSimulado()
    const estados: string[] = []
    await backend.ouvir('servidor://estado', (e) => estados.push(e))
    await expect(backend.estadoServidor()).resolves.toEqual({
      estado: 'desligado',
      segundosLigado: null,
    })
    await backend.iniciarServidor()
    vi.advanceTimersByTime(90_000)
    await expect(backend.estadoServidor()).resolves.toEqual({
      estado: 'online',
      segundosLigado: 90,
    })
    await expect(backend.pararServidor()).resolves.toBe(true)
    expect(estados).toEqual(['iniciando', 'online', 'parando', 'desligado'])
    vi.useRealTimers()
  })

  it('clique duplo em Iniciar não liga dois servidores', async () => {
    const backend = criarBackendSimulado()
    const resultados = await Promise.allSettled([
      backend.iniciarServidor(),
      backend.iniciarServidor(),
    ])
    expect(resultados.filter((r) => r.status === 'fulfilled')).toHaveLength(1)
  })

  it('recusa parar ou forçar com o servidor desligado', async () => {
    const backend = criarBackendSimulado()
    await expect(backend.pararServidor()).rejects.toBeInstanceOf(ErroApi)
    await expect(backend.forcarParada(true)).rejects.toBeInstanceOf(ErroApi)
  })

  it('forçar só com confirmação', async () => {
    const backend = criarBackendSimulado()
    await backend.iniciarServidor()
    await expect(backend.forcarParada(false)).rejects.toThrow('Confirme')
    // Valor que não é `true` (ex.: vindo de um JSON quebrado) também não confirma.
    await expect(backend.forcarParada('sim' as unknown as boolean)).rejects.toThrow('Confirme')
    expect((await backend.estadoServidor()).estado).toBe('online')
    await backend.forcarParada(true)
    expect((await backend.estadoServidor()).estado).toBe('desligado')
  })
})

describe('log ao vivo no modo simulado', () => {
  it('devolve as últimas linhas com limite entre 1 e 5000', async () => {
    const backend = criarBackendSimulado()
    const todas = await backend.linhasRecentes(5000)
    expect(todas.length).toBeGreaterThan(1)
    const duas = await backend.linhasRecentes(2)
    expect(duas).toEqual(todas.slice(-2))
    expect(await backend.linhasRecentes(0)).toHaveLength(1)
    expect(await backend.linhasRecentes(Number.NaN)).toHaveLength(1)
    duas[0].texto = 'mudado'
    expect((await backend.linhasRecentes(2))[0].texto).not.toBe('mudado')
  })
})

describe('console no modo simulado', () => {
  it('responde list, save-all e say com o servidor ligado', async () => {
    const backend = criarBackendSimulado()
    await expect(backend.enviarComando('list')).rejects.toThrow('não está ligado')
    await backend.iniciarServidor()
    await expect(backend.enviarComando('/list')).resolves.toContain('players online')
    await expect(backend.enviarComando('save-all')).resolves.toBe('Saved the game')
    await expect(backend.enviarComando('say oi')).resolves.toBe('Comando simulado: say oi')
  })

  it('recusa comandos maliciosos antes de enviar', async () => {
    const backend = criarBackendSimulado()
    await backend.iniciarServidor()
    for (const comando of maliciosas('comandos')) {
      await expect(backend.enviarComando(comando)).rejects.toBeInstanceOf(ErroApi)
    }
  })
})

describe('histórico no modo simulado', () => {
  it('devolve as ações com limite entre 1 e 1000, em cópias', async () => {
    const backend = criarBackendSimulado()
    const todas = await backend.listarHistorico(1000)
    expect(todas.length).toBeGreaterThan(1)
    expect(await backend.listarHistorico(1)).toEqual(todas.slice(0, 1))
    expect(await backend.listarHistorico(0)).toHaveLength(1)
    expect(await backend.listarHistorico(Number.NaN)).toHaveLength(1)
    todas[0].acao = 'mudado'
    expect((await backend.listarHistorico(1))[0].acao).not.toBe('mudado')
  })
})

describe('rede no modo simulado', () => {
  it('devolve IPs de exemplo da Radmin e da rede local', async () => {
    await expect(criarBackendSimulado().enderecosRede()).resolves.toEqual({
      radmin: '26.12.34.56',
      local: '192.168.1.42',
    })
  })
})

describe('resumo do Início no modo simulado', () => {
  it('mostra memória usada só com o servidor ligado e devolve cópias', async () => {
    const backend = criarBackendSimulado()
    const desligado = await backend.resumoInicio()
    expect(desligado.memoriaUsadaBytes).toBeNull()
    expect(desligado.versoes.minecraft).toBe('1.21.1')
    desligado.versoes.minecraft = 'mudado'
    await backend.iniciarServidor()
    const ligado = await backend.resumoInicio()
    expect(ligado.memoriaUsadaBytes).toBeGreaterThan(0)
    expect(ligado.versoes.minecraft).toBe('1.21.1')
  })
})

describe('catálogo no modo simulado', () => {
  it('devolve cópias dos ids e recusa tipo inválido', async () => {
    const backend = criarBackendSimulado()
    const itens = await backend.catalogo('item')
    expect(itens).toContain('cobblemon:poke_ball')
    itens.push('mudado')
    expect(await backend.catalogo('item')).not.toContain('mudado')
    expect(await backend.catalogo('bioma')).toContain('terralith:moonlight_grove')
    expect(await backend.catalogo('estrutura')).toContain('cobbleverse:gym')
    await expect(backend.catalogo('__proto__' as never)).rejects.toBeInstanceOf(ErroApi)
  })
})

describe('listas de jogadores no modo simulado', () => {
  it('começa com os 40 nomes de exemplo, sem banido na whitelist nem nos operadores', async () => {
    const backend = criarBackendSimulado()
    const listas = await backend.listasJogadores()
    const banidos = new Set(listas.banidos.map((b) => b.nome))
    expect(listas.whitelist.length + listas.banidos.length).toBe(40)
    expect(listas.whitelist.some((j) => banidos.has(j.nome))).toBe(false)
    expect(listas.ops.some((j) => banidos.has(j.nome))).toBe(false)
    expect(await backend.historicoSessoes()).toHaveLength(40)
  })

  it('muda as listas pelas ações e devolve cópias', async () => {
    const backend = criarBackendSimulado()
    const nomes = async (l: 'whitelist' | 'ops') =>
      (await backend.listasJogadores())[l].map((j) => j.nome)
    await backend.acaoJogador('whitelist_adicionar', 'Novato_1')
    await backend.acaoJogador('op', 'Novato_1')
    expect(await nomes('whitelist')).toContain('Novato_1')
    expect(await nomes('ops')).toContain('Novato_1')
    const listas = await backend.listasJogadores()
    listas.ops.length = 0
    expect((await backend.listasJogadores()).ops.length).toBeGreaterThan(0)
    await backend.acaoJogador('deop', 'Novato_1')
    await backend.acaoJogador('whitelist_remover', 'Novato_1')
    expect(await nomes('whitelist')).not.toContain('Novato_1')
    expect(await nomes('ops')).not.toContain('Novato_1')
  })

  it('ban tira o operador e a whitelist; o Unban devolve à whitelist', async () => {
    const backend = criarBackendSimulado()
    await backend.acaoJogador('ban', 'MestreDoPC', 'griefing')
    let listas = await backend.listasJogadores()
    expect(listas.banidos).toContainEqual({ nome: 'MestreDoPC', motivo: 'griefing', desde: null })
    expect(listas.ops.map((j) => j.nome)).not.toContain('MestreDoPC')
    expect(listas.whitelist.map((j) => j.nome)).not.toContain('MestreDoPC')
    await backend.acaoJogador('pardon', 'MestreDoPC')
    listas = await backend.listasJogadores()
    expect(listas.banidos.map((b) => b.nome)).not.toContain('MestreDoPC')
    expect(listas.whitelist.map((j) => j.nome)).toContain('MestreDoPC')
    expect(listas.ops.map((j) => j.nome)).not.toContain('MestreDoPC')
  })

  it('kick só ligado; kick e ban tiram da lista online pelo evento', async () => {
    const backend = criarBackendSimulado()
    await expect(backend.acaoJogador('kick', 'Visitante')).rejects.toBeInstanceOf(ErroApi)
    await backend.iniciarServidor()
    const eventos: string[][] = []
    await backend.ouvir('jogadores://mudou', (l) => eventos.push(l.map((j) => j.nome)))
    await backend.acaoJogador('kick', 'Visitante')
    await backend.acaoJogador('ban', 'Jacare_')
    expect(eventos).toEqual([['Fulano1', 'Jacare_'], ['Fulano1']])
    expect((await backend.jogadoresOnline()).jogadores.map((j) => j.nome)).toEqual(['Fulano1'])
  })

  it('o interruptor da whitelist grava white-list no server.properties simulado', async () => {
    const backend = criarBackendSimulado()
    const pasta = (await backend.obterConfig()).pastaServidor
    expect((await backend.lerPropriedades(pasta))['white-list']).toBe('true')
    await expect(backend.definirWhitelist(false)).resolves.toContain('desligada')
    expect((await backend.lerPropriedades(pasta))['white-list']).toBe('false')
  })

  it('recusa nomes, motivos e ações inválidos', async () => {
    const backend = criarBackendSimulado()
    for (const nome of [
      'Fulano1\nstop',
      '@a',
      '@e[type=player]',
      'Fit show',
      ...maliciosas('nomesJogador'),
    ]) {
      await expect(backend.acaoJogador('ban', nome)).rejects.toBeInstanceOf(ErroApi)
    }
    await expect(backend.acaoJogador('ban', 'Fulano1', 'a\nop X')).rejects.toBeInstanceOf(ErroApi)
    await expect(backend.acaoJogador('ban', 'Fulano1', '§k')).rejects.toBeInstanceOf(ErroApi)
    await expect(backend.acaoJogador('ban', 'Fulano1', 'a'.repeat(201))).rejects.toBeInstanceOf(
      ErroApi,
    )
    await expect(backend.acaoJogador('stop' as never, 'Fulano1')).rejects.toBeInstanceOf(ErroApi)
  })
})

describe('teleporte e dar item no modo simulado', () => {
  it('prévia e envio dão o mesmo comando', async () => {
    const backend = criarBackendSimulado()
    const destino = { tipo: 'coordenadas', x: -120, y: 64, z: 3500 } as const
    const previa = await backend.previaTeleporte('Visitante', destino)
    expect(previa.comando).toBe('tp Visitante -120 64 3500')
    await expect(backend.teleportar('Visitante', destino)).resolves.toContain(previa.comando)
    const item = await backend.previaDarItem('Visitante', 'minecraft:shears', 37)
    expect(item).toEqual({
      comando: 'give Visitante minecraft:shears 37',
      pilha: 1,
      espacos: 37,
      passaDoInventario: true,
    })
    await expect(backend.darItem('Visitante', 'minecraft:shears', 37)).resolves.toContain(
      item.comando,
    )
    await expect(
      backend.previaTeleporte('Visitante', { tipo: 'jogador', nome: 'Fulano1' }),
    ).resolves.toMatchObject({ comando: 'tp Visitante Fulano1' })
  })

  it('recusa seletores, coordenadas fora do mundo, item fora do catálogo e quantidade inválida', async () => {
    const backend = criarBackendSimulado()
    for (const alvo of ['@a', '@e', '@e[type=player]', 'Fulano1\nstop']) {
      await expect(backend.darItem(alvo, 'minecraft:diamond', 1)).rejects.toBeInstanceOf(ErroApi)
      await expect(
        backend.teleportar('Fulano1', { tipo: 'jogador', nome: alvo }),
      ).rejects.toBeInstanceOf(ErroApi)
    }
    for (const [x, y, z] of [
      [30_000_001, 64, 0],
      [0, -65, 0],
      [0, 321, 0],
      [0.5, 64, 0],
    ]) {
      await expect(
        backend.teleportar('Fulano1', { tipo: 'coordenadas', x, y, z }),
      ).rejects.toBeInstanceOf(ErroApi)
    }
    await expect(backend.darItem('Fulano1', 'minecraft:command_block', 1)).rejects.toThrow(
      'catálogo',
    )
    for (const n of [0, 2305, 1.5, Number.NaN]) {
      await expect(backend.darItem('Fulano1', 'minecraft:diamond', n)).rejects.toBeInstanceOf(
        ErroApi,
      )
    }
    await expect(backend.darItem('Fulano1', 'minecraft:diamond', 2304)).resolves.toBeTruthy()
  })
})

describe('modo de jogo no modo simulado', () => {
  it('manda o gamemode dos quatro modos só com o servidor ligado', async () => {
    const backend = criarBackendSimulado()
    await expect(backend.definirModoJogo('Visitante', 'criativo')).rejects.toThrow('ligado')
    await backend.iniciarServidor()
    for (const [modo, comando] of [
      ['aventura', 'adventure'],
      ['criativo', 'creative'],
      ['sobrevivencia', 'survival'],
      ['espectador', 'spectator'],
    ] as const) {
      await expect(backend.definirModoJogo('Visitante', modo)).resolves.toContain(
        `gamemode ${comando} Visitante`,
      )
    }
  })

  it('recusa nomes maliciosos e modo fora da lista', async () => {
    const backend = criarBackendSimulado()
    await backend.iniciarServidor()
    for (const alvo of ['@a', '@e[type=player]', 'Fulano1\nstop', 'Fit show', '']) {
      await expect(backend.definirModoJogo(alvo, 'criativo')).rejects.toBeInstanceOf(ErroApi)
    }
    for (const modo of ['creative', 'Criativo', 'criativo spectator', 'toString', '__proto__']) {
      await expect(backend.definirModoJogo('Fulano1', modo as never)).rejects.toThrow('inválido')
    }
  })
})

describe('métricas no modo simulado', () => {
  it('só tem métrica atual com o servidor online', async () => {
    const backend = criarBackendSimulado()
    expect(await backend.metricasAtuais()).toBeNull()
    await backend.iniciarServidor()
    const atual = await backend.metricasAtuais()
    expect(atual?.tps).toBeLessThanOrEqual(20)
  })

  it('séries de 1h, 6h e 24h com 720 pontos e marcadores; período inválido recusado', async () => {
    const backend = criarBackendSimulado()
    for (const periodo of ['1h', '6h', '24h'] as const) {
      const serie = await backend.serieMetricas(periodo)
      expect(serie.pontos).toHaveLength(720)
      expect(serie.marcadores.map((m) => m.tipo)).toEqual(['reinicio', 'backup', 'entrada'])
    }
    await expect(backend.serieMetricas('7d' as never)).rejects.toBeInstanceOf(ErroApi)
  })
})

describe('relatório do Spark no modo simulado', () => {
  afterEach(() => vi.useRealTimers())

  it('só gera com o servidor online, fica em andamento 30 s e depois mostra o link', async () => {
    vi.useFakeTimers({ toFake: ['Date'] })
    vi.setSystemTime(new Date('2026-12-11T12:00:00Z'))
    const backend = criarBackendSimulado()
    expect(await backend.estadoRelatorioSpark()).toEqual({ estado: 'ocioso' })
    await expect(backend.abrirRelatorioSpark()).rejects.toBeInstanceOf(ErroApi)
    await expect(backend.gerarRelatorioSpark()).rejects.toBeInstanceOf(ErroApi)
    await backend.iniciarServidor()
    expect((await backend.gerarRelatorioSpark()).estado).toBe('emAndamento')
    await expect(backend.gerarRelatorioSpark()).rejects.toThrow(/em andamento/)
    vi.setSystemTime(new Date('2026-12-11T12:00:30Z'))
    const pronto = await backend.estadoRelatorioSpark()
    expect(pronto).toMatchObject({ estado: 'pronto', link: 'https://spark.lucko.me/simulado' })
    const abrir = vi.spyOn(window, 'open').mockReturnValue(null)
    await backend.abrirRelatorioSpark()
    expect(abrir).toHaveBeenCalledWith(
      'https://spark.lucko.me/simulado',
      '_blank',
      'noopener,noreferrer',
    )
    abrir.mockRestore()
    expect((await backend.gerarRelatorioSpark()).estado).toBe('emAndamento')
  })
})

describe('backups no modo simulado', () => {
  afterEach(() => vi.useRealTimers())

  it('lista, mede, apaga e abre a pasta', async () => {
    const backend = criarBackendSimulado()
    const lista = await backend.listarBackups()
    expect(lista).toHaveLength(12)
    const espaco = await backend.espacoBackups()
    expect(espaco.usadoBytes).toBe(lista.reduce((s, b) => s + b.tamanhoBytes, 0))
    expect(espaco.poucoEspaco).toBe(false)
    await backend.apagarBackup(lista[0].arquivo)
    expect(await backend.listarBackups()).toHaveLength(11)
    await expect(backend.apagarBackup('../server.properties')).rejects.toBeInstanceOf(ErroApi)
    await expect(backend.abrirPastaBackups()).resolves.toBeUndefined()
  })

  it('faz backup só online, com comentário validado, e acompanha até concluir', async () => {
    vi.useFakeTimers({ toFake: ['Date'] })
    vi.setSystemTime(new Date('2026-12-11T12:00:00Z'))
    const backend = criarBackendSimulado()
    expect(await backend.estadoBackup()).toEqual({ estado: 'ocioso' })
    await expect(backend.fazerBackup()).rejects.toBeInstanceOf(ErroApi)
    await backend.iniciarServidor()
    for (const comentario of ['evento; stop', '#oi', 'a'.repeat(33), 'çã']) {
      await expect(backend.fazerBackup(comentario)).rejects.toThrow(/Comentário inválido/)
    }
    expect((await backend.fazerBackup(' antes do evento ')).estado).toBe('emAndamento')
    await expect(backend.fazerBackup()).rejects.toThrow(/em andamento/)
    vi.setSystemTime(new Date('2026-12-11T12:00:05Z'))
    expect((await backend.estadoBackup()).estado).toBe('concluido')
    const [novo] = await backend.listarBackups()
    expect(novo).toMatchObject({ nome: 'antes do evento', origem: 'manual' })
    expect(novo.arquivo).toBe('2026-12-11_12.00.05#antes do evento.zip')
    expect(await backend.listarBackups()).toHaveLength(13)
    expect((await backend.fazerBackup()).estado).toBe('emAndamento')
  })
})

describe('configuração do Textile no modo simulado', () => {
  it('lê, grava e recusa valores fora das listas', async () => {
    const backend = criarBackendSimulado()
    const atual = await backend.obterConfigTextile()
    expect(atual).toEqual({
      intervaloS: 3600,
      manter: 10,
      backupAoDesligar: true,
      pularSemJogadores: true,
    })
    const nova = {
      intervaloS: 86_400,
      manter: 30,
      backupAoDesligar: false,
      pularSemJogadores: false,
    }
    await expect(backend.salvarConfigTextile(nova)).resolves.toMatch(/próximo início/)
    expect(await backend.obterConfigTextile()).toEqual(nova)
    for (const ruim of [
      { ...nova, intervaloS: 1800 },
      { ...nova, intervaloS: 25_200 },
      { ...nova, manter: 0 },
      { ...nova, manter: 101 },
      { ...nova, manter: 2.5 },
    ]) {
      await expect(backend.salvarConfigTextile(ruim)).rejects.toBeInstanceOf(ErroApi)
    }
    expect(await backend.obterConfigTextile()).toEqual(nova)
  })
})

describe('restauração no modo simulado', () => {
  it('só restaura zip da lista com o servidor desligado, emitindo o progresso', async () => {
    const backend = criarBackendSimulado()
    const [primeiro] = await backend.listarBackups()
    const progresso: number[] = []
    await backend.ouvir('backup://restauracao', (p) => progresso.push(p.feitoBytes / p.totalBytes))
    await expect(backend.restaurarBackup(primeiro.arquivo)).resolves.toEqual({
      mundoAnterior: 'backups/mundos-antigos/antes-de-restaurar/world_antes_restaurar_simulado',
    })
    expect(progresso).toEqual([0, 0.25, 0.5, 0.75, 1])
    await expect(backend.restaurarBackup('../server.properties')).rejects.toBeInstanceOf(ErroApi)
    await backend.iniciarServidor()
    await expect(backend.restaurarBackup(primeiro.arquivo)).rejects.toThrow(/Desligue o servidor/)
  })
})

describe('server.properties no modo simulado', () => {
  it('grava só o que mudou e diz o que precisa reiniciar com o servidor ligado', async () => {
    const backend = criarBackendSimulado()
    expect(await backend.salvarPropriedades({ difficulty: 'hard', 'max-players': '20' })).toEqual({
      alteradas: ['difficulty'],
      precisaReiniciar: [],
    })
    expect((await backend.lerPropriedades('D:\\Server Mine')).difficulty).toBe('hard')
    await backend.iniciarServidor()
    expect(
      await backend.salvarPropriedades({ difficulty: 'easy', pvp: 'false', motd: ' Oi ' }),
    ).toEqual({
      alteradas: ['difficulty', 'motd', 'pvp'],
      precisaReiniciar: ['motd', 'pvp'],
    })
  })

  it('segurança: só chaves permitidas e sem quebra de linha', async () => {
    const backend = criarBackendSimulado()
    for (const mudancas of [
      { 'enable-rcon': 'true' },
      { 'rcon.password': 'x' },
      JSON.parse('{"__proto__": "x"}') as Record<string, string>,
      { motd: 'oi\nenable-rcon=true' },
      { 'max-players': '0' },
      { 'view-distance': '33' },
      { difficulty: 'Hard' },
    ]) {
      await expect(backend.salvarPropriedades(mudancas)).rejects.toBeInstanceOf(ErroApi)
    }
    expect((await backend.lerPropriedades('x'))['enable-rcon']).toBeUndefined()
  })
})

describe('game rules no modo simulado', () => {
  it('lista, grava só o que mudou e recarrega com o servidor ligado', async () => {
    const backend = criarBackendSimulado()
    expect(await backend.listarGameRules()).toHaveLength(31)
    expect(await backend.salvarGameRules({ keepInventory: false, doMobSpawning: false })).toEqual({
      alteradas: ['keepInventory'],
      recarregado: false,
    })
    await backend.iniciarServidor()
    expect(await backend.salvarGameRules({ playersSleepingPercentage: 100 })).toEqual({
      alteradas: ['playersSleepingPercentage'],
      recarregado: true,
    })
    const regras = await backend.listarGameRules()
    expect(regras.find((r) => r.nome === 'keepInventory')?.valor).toBe(false)
  })

  it('segurança: só regras conhecidas, com valor do tipo certo', async () => {
    const backend = criarBackendSimulado()
    const casos: Record<string, ValorGameRule>[] = [
      { naoExiste: true },
      { keepInventory: 1 },
      { playersSleepingPercentage: true },
      { playersSleepingPercentage: -1 },
      { playersSleepingPercentage: 1.5 },
      { keepInventory: 'true' as unknown as boolean },
    ]
    for (const mudancas of casos) {
      await expect(backend.salvarGameRules(mudancas)).rejects.toBeInstanceOf(ErroApi)
    }
    expect((await backend.listarGameRules()).find((r) => r.nome === 'keepInventory')).toEqual({
      nome: 'keepInventory',
      valor: true,
    })
  })
})

describe('Chunky no modo simulado', () => {
  afterEach(() => vi.useRealTimers())

  it('inicia, pausa, continua, conclui e cancela', async () => {
    vi.useFakeTimers({ toFake: ['Date'] })
    vi.setSystemTime(new Date('2026-12-11T12:00:00Z'))
    const backend = criarBackendSimulado()
    expect((await backend.estadoChunky()).situacao).toBe('ocioso')
    await expect(backend.chunkyIniciar({ tipo: 'spawn' }, 1000)).rejects.toBeInstanceOf(ErroApi)
    await backend.iniciarServidor()
    expect((await backend.chunkyIniciar({ tipo: 'spawn' }, 1000)).situacao).toBe('rodando')
    vi.setSystemTime(new Date('2026-12-11T12:00:30Z'))
    const meio = await backend.estadoChunky()
    expect(meio.porcentagem).toBe(50)
    expect(meio.chunks).toBe(Math.round(125 * 125 * 0.5))
    expect(meio.restante).toBe('0:00:30')
    expect((await backend.chunkyAcao('pausar')).situacao).toBe('pausado')
    vi.setSystemTime(new Date('2026-12-11T12:05:00Z'))
    expect((await backend.estadoChunky()).porcentagem).toBe(50)
    await backend.chunkyAcao('continuar')
    vi.setSystemTime(new Date('2026-12-11T12:06:00Z'))
    expect(await backend.estadoChunky()).toMatchObject({ situacao: 'concluido', porcentagem: 100 })
    await backend.chunkyIniciar({ tipo: 'jogador', nome: 'Fulano1' }, 30_000)
    expect((await backend.chunkyAcao('cancelar')).situacao).toBe('cancelado')
  })

  it('segurança: raio de 1 a 30.000 e centro validado', async () => {
    const backend = criarBackendSimulado()
    await backend.iniciarServidor()
    const ruins: [CentroChunky, number][] = [
      [{ tipo: 'spawn' }, 0],
      [{ tipo: 'spawn' }, 30_001],
      [{ tipo: 'spawn' }, 1.5],
      [{ tipo: 'coordenadas', x: 30_000_001, z: 0 }, 100],
      [{ tipo: 'coordenadas', x: 0, z: 1.5 }, 100],
      [{ tipo: 'jogador', nome: 'Fulano1; stop' }, 100],
      [{ tipo: 'mundo' } as unknown as CentroChunky, 100],
    ]
    for (const [centro, raio] of ruins) {
      await expect(backend.chunkyIniciar(centro, raio)).rejects.toBeInstanceOf(ErroApi)
    }
    for (const nome of maliciosas('nomesJogador')) {
      await expect(backend.chunkyIniciar({ tipo: 'jogador', nome }, 100)).rejects.toBeInstanceOf(
        ErroApi,
      )
    }
    expect((await backend.estadoChunky()).situacao).toBe('ocioso')
  })
})

describe('BlueMap no modo simulado', () => {
  it('responde só com o servidor ligado; endereços fixos', async () => {
    const backend = criarBackendSimulado()
    expect(await backend.statusBlueMap()).toMatchObject({
      instalado: true,
      respondendo: false,
      mapas: [],
      enderecoLocal: 'http://127.0.0.1:8100',
    })
    await backend.iniciarServidor()
    expect(await backend.statusBlueMap()).toMatchObject({
      respondendo: true,
      renderizacao: 'renderizando',
      enderecoAmigos: 'http://26.10.20.30:8100',
    })
  })
})

describe('localizar no modo simulado', () => {
  it('achou e não achou, do spawn ou de um jogador', async () => {
    const backend = criarBackendSimulado()
    await backend.iniciarServidor()
    const [bioma] = (await backend.catalogo('bioma')) as string[]
    const achou = await backend.localizar('bioma', bioma, { tipo: 'spawn' })
    expect(achou).toMatchObject({ achou: true, y: 64, comando: `locate biome ${bioma}` })
    const nao = await backend.localizar('estrutura', 'minecraft:end_city', {
      tipo: 'jogador',
      nome: 'Fulano1',
    })
    expect(nao).toMatchObject({
      achou: false,
      x: null,
      comando: 'execute at Fulano1 run locate structure minecraft:end_city',
    })
  })

  it('segurança: id do catálogo e jogador validado', async () => {
    const backend = criarBackendSimulado()
    await backend.iniciarServidor()
    for (const id of ['minecraft:nao_existe', ...maliciosas('idsJogo')]) {
      await expect(backend.localizar('bioma', id, { tipo: 'spawn' })).rejects.toBeInstanceOf(
        ErroApi,
      )
    }
    for (const nome of maliciosas('nomesJogador')) {
      await expect(
        backend.localizar('estrutura', 'minecraft:village_plains', { tipo: 'jogador', nome }),
      ).rejects.toBeInstanceOf(ErroApi)
    }
  })
})

describe('Ledger no modo simulado', () => {
  it('monta a busca por jogador e por área', async () => {
    const backend = criarBackendSimulado()
    await backend.iniciarServidor()
    const jogador = await backend.buscarLedger({ tipo: 'jogador', nome: 'Fulano1' }, 24, [
      'quebrouBloco',
      'quebrouBloco',
    ])
    expect(jogador.comando).toBe('ledger search source:Fulano1 action:block-break after:24h')
    expect(jogador.linhas.length).toBeGreaterThan(0)
    const area = await backend.buscarLedger(
      { tipo: 'area', x: -100, y: 64, z: 200, raio: 10 },
      1,
      [],
    )
    expect(area.comando).toBe(
      'execute in minecraft:overworld positioned -100 64 200 run ledger search range:10 after:1h',
    )
  })

  it('segurança: parâmetros validados', async () => {
    const backend = criarBackendSimulado()
    await backend.iniciarServidor()
    const ruins: [FiltroLedger, number, AcaoLedger[]][] = [
      [{ tipo: 'jogador', nome: 'Fulano1' }, 0, []],
      [{ tipo: 'jogador', nome: 'Fulano1' }, 721, []],
      [{ tipo: 'area', x: 0, y: 321, z: 0, raio: 10 }, 1, []],
      [{ tipo: 'area', x: 0, y: 64, z: 0, raio: 101 }, 1, []],
      [{ tipo: 'jogador', nome: 'Fulano1' }, 1, ['rollback' as AcaoLedger]],
      [{ tipo: 'mundo' } as unknown as FiltroLedger, 1, []],
    ]
    for (const [filtro, horas, acoes] of ruins) {
      await expect(backend.buscarLedger(filtro, horas, acoes)).rejects.toBeInstanceOf(ErroApi)
    }
    for (const nome of maliciosas('nomesJogador')) {
      await expect(backend.buscarLedger({ tipo: 'jogador', nome }, 1, [])).rejects.toBeInstanceOf(
        ErroApi,
      )
    }
  })
})

describe('mods e datapacks no modo simulado', () => {
  it('lista e liga/desliga só com o servidor desligado', async () => {
    const backend = criarBackendSimulado()
    const lista = await backend.listarPacotes()
    expect(lista.filter((p) => p.clienteTambem).map((p) => p.nome)).toEqual(['Chunk Loaders'])
    await backend.alternarPacote('mod', 'Chunky-1.4.16.jar', false)
    expect(
      (await backend.listarPacotes()).find((p) => p.arquivo === 'Chunky-1.4.16.jar')?.ligado,
    ).toBe(false)
    await backend.alternarPacote('mod', 'Chunky-1.4.16.jar', true)
    await expect(backend.alternarPacote('mod', 'Chunky-1.4.16.jar', true)).rejects.toBeInstanceOf(
      ErroApi,
    )
    await expect(backend.alternarPacote('mod', '../server.jar', false)).rejects.toBeInstanceOf(
      ErroApi,
    )
    await backend.iniciarServidor()
    await expect(backend.alternarPacote('mod', 'Chunky-1.4.16.jar', false)).rejects.toThrow(
      /Desligue/,
    )
  })
})

describe('jogadores online no modo simulado', () => {
  it('lista os de exemplo só com o servidor ligado e avisa pelo evento', async () => {
    const backend = criarBackendSimulado()
    const listas: string[][] = []
    await backend.ouvir('jogadores://mudou', (l) => listas.push(l.map((j) => j.nome)))
    expect(await backend.jogadoresOnline()).toMatchObject({ jogadores: [], maximo: 10 })
    await backend.iniciarServidor()
    await vi.waitFor(async () => {
      expect((await backend.jogadoresOnline()).jogadores.length).toBeGreaterThan(0)
    })
    const online = await backend.jogadoresOnline()
    expect(online.picoHoje).toBe(online.jogadores.length)
    expect(online.jogadores.every((j) => /^[A-Za-z0-9_]{3,16}$/.test(j.nome))).toBe(true)
    expect(listas.at(-1)).toEqual(online.jogadores.map((j) => j.nome))
    await backend.pararServidor()
    await vi.waitFor(async () => expect((await backend.jogadoresOnline()).jogadores).toEqual([]))
    expect(listas.at(-1)).toEqual([])
  })
})

describe('histórico de sessões no modo simulado', () => {
  it('minutos da semana do maior para o menor e as sessões de um jogador', async () => {
    const backend = criarBackendSimulado()
    const resumo = await backend.historicoSessoes()
    expect(resumo.length).toBeGreaterThan(0)
    const minutos = resumo.map((r) => r.minutosSemana)
    expect(minutos).toEqual([...minutos].sort((a, b) => b - a))
    const [primeiro] = resumo
    const sessoes = await backend.sessoesJogador(primeiro.nome.toUpperCase())
    expect(sessoes.reduce((s, x) => s + x.minutos, 0)).toBe(primeiro.minutosSemana)
    for (const s of sessoes) {
      expect(s.dia).toMatch(/^\d{4}-\d{2}-\d{2}$/)
      expect(s.saida! - s.entrada).toBe(s.minutos * 60)
    }
    const ultimo = resumo.at(-1)!
    expect(await backend.sessoesJogador(ultimo.nome)).toHaveLength(
      ultimo.minutosSemana > 120 ? 2 : 1,
    )
    expect(await backend.sessoesJogador('Ninguem_Aqui')).toEqual([])
  })

  it('segurança: nome fora da regra do Minecraft é recusado', async () => {
    const backend = criarBackendSimulado()
    for (const nome of maliciosas('nomesJogador')) {
      if (/^[A-Za-z0-9_]{3,16}$/.test(nome)) continue
      await expect(backend.sessoesJogador(nome)).rejects.toBeInstanceOf(ErroApi)
    }
  })
})

describe('acesso dos amigos no modo simulado', () => {
  it('mensagem com os mods do cliente e portas abertas só com o servidor ligado', async () => {
    const backend = criarBackendSimulado()
    const desligado = await backend.acessoAmigos()
    expect(desligado.portas.every((p) => !p.aberta)).toBe(true)
    expect(desligado.detalhes).toContain('Endereço (Radmin VPN): 26.10.20.30:25565')
    expect(desligado.detalhes).toContain('- Chunk Loaders 1.2.9')
    expect(desligado.textos).toEqual({ titulo: 'Servidor COBBLEVERSE dos amigos', recado: '' })
    await backend.iniciarServidor()
    expect((await backend.acessoAmigos()).portas.map((p) => [p.porta, p.aberta])).toEqual([
      [25565, true],
      [8100, true],
    ])
  })
})

describe('mensagem dos amigos no modo simulado', () => {
  it('guarda título e recado limpos e a lista de mods segue a pasta', async () => {
    const backend = criarBackendSimulado()
    expect(await backend.salvarMensagemAmigos('  Servidor da galera ', ' Chega mais\r\n ')).toEqual(
      { titulo: 'Servidor da galera', recado: 'Chega mais' },
    )
    expect((await backend.acessoAmigos()).textos.titulo).toBe('Servidor da galera')
    expect((await backend.salvarMensagemAmigos('Oi', '   ')).recado).toBe('')
    // Desligar o mod do cliente tira ele da mensagem na próxima leitura.
    await backend.alternarPacote('mod', 'chunkloaders-1.2.9.jar', false)
    expect((await backend.acessoAmigos()).detalhes).toContain('Nenhum mod a mais para instalar.')
  })

  it('recusa título vazio, de várias linhas ou grande demais', async () => {
    const backend = criarBackendSimulado()
    for (const [titulo, recado] of [
      ['', 'x'],
      ['duas\nlinhas', ''],
      ['a'.repeat(81), ''],
      ['Oi', 'a'.repeat(501)],
      ['Oi', 'a\n'.repeat(9)],
    ]) {
      await expect(backend.salvarMensagemAmigos(titulo, recado)).rejects.toBeInstanceOf(ErroApi)
    }
    expect((await backend.acessoAmigos()).textos.titulo).toBe('Servidor COBBLEVERSE dos amigos')
  })
})

describe('adicionar mod no modo simulado', () => {
  it('confere primeiro e só grava com o SHA-256 confirmado', async () => {
    const backend = criarBackendSimulado()
    const caminho = '/home/eu/Downloads/Chunky-1.5.0.jar'
    const primeiro = await backend.adicionarMod(caminho, null)
    expect(primeiro.gravado).toBe(false)
    expect(primeiro.novo.sha256).toMatch(/^[0-9a-f]{64}$/)
    expect(primeiro.novo.tamanho).toBeGreaterThan(0)
    expect(primeiro.conflitos).toEqual([
      { tipo: 'mesmoId', arquivo: 'Chunky-1.4.16.jar', versao: expect.any(String) },
    ])
    const segundo = await backend.adicionarMod(caminho, primeiro.novo.sha256)
    expect(segundo.gravado).toBe(true)
    const nomes = (await backend.listarPacotes()).map((p) => p.arquivo)
    expect(nomes).toContain('Chunky-1.5.0.jar')
    expect(nomes).not.toContain('Chunky-1.4.16.jar')
    const repetido = await backend.adicionarMod('C:\\Mods\\Chunky-1.5.0.jar', null)
    expect(repetido.conflitos.map((c) => c.tipo)).toEqual(['mesmoId'])
  })

  it('segurança: hash diferente do conferido não grava', async () => {
    const backend = criarBackendSimulado()
    const antes = await backend.listarPacotes()
    await expect(backend.adicionarMod('/tmp/novo.jar', 'f'.repeat(64))).rejects.toThrow('mudou')
    expect(await backend.listarPacotes()).toEqual(antes)
  })

  it('segurança: nome saneado, só .jar e só com o servidor desligado', async () => {
    const backend = criarBackendSimulado()
    const r = await backend.adicionarMod('/tmp/../../meu mod;rm.jar', null)
    expect(r.novo.arquivo).toBe('meu_mod_rm.jar')
    for (const caminho of ['/tmp/x.zip', '/tmp/...jar', '/tmp/.jar', '']) {
      await expect(backend.adicionarMod(caminho, null)).rejects.toBeInstanceOf(ErroApi)
    }
    for (const caminho of maliciosas('caminhos')) {
      try {
        const res = await backend.adicionarMod(caminho, null)
        expect(res.novo.arquivo).toMatch(/^[A-Za-z0-9_+-][A-Za-z0-9._+-]*\.jar$/)
      } catch (erro) {
        expect(erro).toBeInstanceOf(ErroApi)
      }
    }
    await backend.iniciarServidor()
    await expect(backend.adicionarMod('/tmp/novo.jar', null)).rejects.toThrow('Desligue')
  })
})

describe('bandeja no modo simulado', () => {
  it('só aceita bandeja ou sair no X da janela', async () => {
    const backend = criarBackendSimulado()
    await expect(backend.escolherAoFechar('bandeja', true)).resolves.toBeUndefined()
    await expect(backend.escolherAoFechar('sair', false)).resolves.toBeUndefined()
    for (const ruim of ['', 'Bandeja', 'parar', ...maliciosas('comandos')]) {
      await expect(backend.escolherAoFechar(ruim as 'sair', true)).rejects.toBeInstanceOf(ErroApi)
    }
  })

  it('sair só para o servidor quando pedido', async () => {
    const backend = criarBackendSimulado()
    await backend.iniciarServidor()
    await backend.sairDoPainel(false)
    expect((await backend.estadoServidor()).estado).toBe('online')
    await backend.sairDoPainel(true)
    expect((await backend.estadoServidor()).estado).toBe('desligado')
    await expect(backend.sairDoPainel(true)).resolves.toBeUndefined()
  })
})
