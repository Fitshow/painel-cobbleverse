import { jogadoresExemplo } from '@/test/fixtures'

import libRs from '../../../../src-tauri/src/lib.rs?raw'

import { ErroApi } from '../erros'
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
      backend.interpretarLinhaLog('[20:15:01] [Server thread/INFO]: Fitshow joined the game'),
    ).resolves.toEqual({ tipo: 'entrou', jogador: 'Fitshow' })
    await expect(backend.interpretarLinhaLog('ViviEluxy left the game')).resolves.toEqual({
      tipo: 'saiu',
      jogador: 'ViviEluxy',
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
    expect((await backend.obterConfig()).pastaServidor).toBe('D:\\Server Mine')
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
    ['Xmx abaixo do mínimo', { xmxMb: 1023, xmsMb: 1023 }],
    ['Xmx não inteiro', { xmxMb: Number.NaN }],
    ['Xms acima do Xmx', { xmsMb: 9000 }],
    ['Xms abaixo do mínimo', { xmsMb: 512 }],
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
    expect(niveis.validar_comando).toBe('A')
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
