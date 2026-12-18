import { escolherBackend, ErroApi } from '.'

describe('escolherBackend', () => {
  it('usa o Tauri dentro do app, mesmo em desenvolvimento', async () => {
    expect((await escolherBackend({ tauri: true, dev: true })).modo).toBe('tauri')
    expect((await escolherBackend({ tauri: true, dev: false })).modo).toBe('tauri')
  })

  it('usa o modo simulado em desenvolvimento fora do app', async () => {
    expect((await escolherBackend({ tauri: false, dev: true })).modo).toBe('simulado')
  })

  it('fica indisponível fora do app no build de produção', async () => {
    const backend = await escolherBackend({ tauri: false, dev: false })
    expect(backend.modo).toBe('indisponivel')
    await expect(backend.lerPropriedades('D:/Server Mine')).rejects.toMatchObject({
      codigo: 'fora_do_app',
    })
    await expect(backend.validarComando('list')).rejects.toBeInstanceOf(ErroApi)
    await expect(backend.ouvir('servidor://estado', () => {})).rejects.toBeInstanceOf(ErroApi)
    await expect(backend.definirTituloJanela('X')).rejects.toBeInstanceOf(ErroApi)
    await expect(backend.obterConfig()).rejects.toMatchObject({ codigo: 'fora_do_app' })
    const config = await (await escolherBackend({ tauri: false, dev: true })).obterConfig()
    await expect(backend.salvarConfig(config)).rejects.toBeInstanceOf(ErroApi)
    await expect(backend.testarConfig(config)).rejects.toBeInstanceOf(ErroApi)
    await expect(backend.limitesMemoria()).rejects.toBeInstanceOf(ErroApi)
    await expect(backend.niveisAcoes()).rejects.toBeInstanceOf(ErroApi)
    await expect(backend.iniciarServidor()).rejects.toBeInstanceOf(ErroApi)
    await expect(backend.pararServidor()).rejects.toBeInstanceOf(ErroApi)
    await expect(backend.forcarParada(true)).rejects.toBeInstanceOf(ErroApi)
    await expect(backend.estadoServidor()).rejects.toBeInstanceOf(ErroApi)
    await expect(backend.linhasRecentes(10)).rejects.toBeInstanceOf(ErroApi)
    await expect(backend.enviarComando('list')).rejects.toBeInstanceOf(ErroApi)
    await expect(backend.listarHistorico(10)).rejects.toBeInstanceOf(ErroApi)
    await expect(backend.enderecosRede()).rejects.toBeInstanceOf(ErroApi)
    await expect(backend.resumoInicio()).rejects.toBeInstanceOf(ErroApi)
    await expect(backend.catalogo('item')).rejects.toBeInstanceOf(ErroApi)
    await expect(backend.listasJogadores()).rejects.toBeInstanceOf(ErroApi)
    await expect(backend.acaoJogador('kick', 'Fulano1')).rejects.toBeInstanceOf(ErroApi)
    await expect(backend.definirWhitelist(false)).rejects.toBeInstanceOf(ErroApi)
    const destino = { tipo: 'jogador', nome: 'Fulano1' } as const
    await expect(backend.previaTeleporte('Visi', destino)).rejects.toBeInstanceOf(ErroApi)
    await expect(backend.teleportar('Visi', destino)).rejects.toBeInstanceOf(ErroApi)
    await expect(backend.previaDarItem('Visi', 'minecraft:stone', 1)).rejects.toBeInstanceOf(
      ErroApi,
    )
    await expect(backend.darItem('Visi', 'minecraft:stone', 1)).rejects.toBeInstanceOf(ErroApi)
    await expect(backend.definirModoJogo('Visi', 'criativo')).rejects.toBeInstanceOf(ErroApi)
    await expect(backend.metricasAtuais()).rejects.toBeInstanceOf(ErroApi)
    await expect(backend.serieMetricas('1h')).rejects.toBeInstanceOf(ErroApi)
    await expect(backend.gerarRelatorioSpark()).rejects.toBeInstanceOf(ErroApi)
    await expect(backend.estadoRelatorioSpark()).rejects.toBeInstanceOf(ErroApi)
    await expect(backend.abrirRelatorioSpark()).rejects.toBeInstanceOf(ErroApi)
    await expect(backend.listarBackups()).rejects.toBeInstanceOf(ErroApi)
    await expect(backend.espacoBackups()).rejects.toBeInstanceOf(ErroApi)
    await expect(backend.fazerBackup()).rejects.toBeInstanceOf(ErroApi)
    await expect(backend.estadoBackup()).rejects.toBeInstanceOf(ErroApi)
    await expect(backend.apagarBackup('x.zip')).rejects.toBeInstanceOf(ErroApi)
    await expect(backend.abrirPastaBackups()).rejects.toBeInstanceOf(ErroApi)
    await expect(backend.obterConfigTextile()).rejects.toBeInstanceOf(ErroApi)
    await expect(backend.restaurarBackup('b.zip')).rejects.toBeInstanceOf(ErroApi)
    await expect(backend.salvarPropriedades({ pvp: 'true' })).rejects.toBeInstanceOf(ErroApi)
    await expect(backend.listarGameRules()).rejects.toBeInstanceOf(ErroApi)
    await expect(backend.chunkyIniciar({ tipo: 'spawn' }, 100)).rejects.toBeInstanceOf(ErroApi)
    await expect(backend.chunkyAcao('pausar')).rejects.toBeInstanceOf(ErroApi)
    await expect(backend.estadoChunky()).rejects.toBeInstanceOf(ErroApi)
    await expect(backend.statusBlueMap()).rejects.toBeInstanceOf(ErroApi)
    await expect(backend.abrirBlueMap()).rejects.toBeInstanceOf(ErroApi)
    await expect(backend.listarPacotes()).rejects.toBeInstanceOf(ErroApi)
    await expect(backend.acessoAmigos()).rejects.toBeInstanceOf(ErroApi)
    await expect(backend.jogadoresOnline()).rejects.toBeInstanceOf(ErroApi)
    await expect(backend.historicoSessoes()).rejects.toBeInstanceOf(ErroApi)
    await expect(backend.sessoesJogador('Fulano1')).rejects.toBeInstanceOf(ErroApi)
    await expect(backend.escolherAoFechar('bandeja', true)).rejects.toBeInstanceOf(ErroApi)
    await expect(backend.sairDoPainel(true)).rejects.toBeInstanceOf(ErroApi)
    await expect(backend.listarTarefas()).rejects.toBeInstanceOf(ErroApi)
    await expect(backend.apagarTarefa(1)).rejects.toBeInstanceOf(ErroApi)
    await expect(backend.execucoesAgenda(5)).rejects.toBeInstanceOf(ErroApi)
    await expect(backend.statusDiscord()).rejects.toBeInstanceOf(ErroApi)
    await expect(backend.testarDiscord()).rejects.toBeInstanceOf(ErroApi)
    await expect(backend.obterConfigVigia()).rejects.toBeInstanceOf(ErroApi)
    await expect(
      backend.salvarConfigVigia({ reiniciar: true, maximoPorHora: 3 }),
    ).rejects.toBeInstanceOf(ErroApi)
    await expect(backend.resetarMundo('world', { tipo: 'manter' })).rejects.toBeInstanceOf(ErroApi)
    await expect(backend.obterRaids()).rejects.toBeInstanceOf(ErroApi)
    await expect(backend.salvarRaids([])).rejects.toBeInstanceOf(ErroApi)
    await expect(backend.obterAvisosSpawn()).rejects.toBeInstanceOf(ErroApi)
    await expect(backend.salvarAvisosSpawn([])).rejects.toBeInstanceOf(ErroApi)
    await expect(backend.alternarPacote('mod', 'a.jar', true)).rejects.toBeInstanceOf(ErroApi)
    await expect(backend.adicionarMod('/x/a.jar', false)).rejects.toBeInstanceOf(ErroApi)
    await expect(
      backend.buscarLedger({ tipo: 'jogador', nome: 'Fulano1' }, 1, []),
    ).rejects.toBeInstanceOf(ErroApi)
    await expect(
      backend.localizar('bioma', 'minecraft:plains', { tipo: 'spawn' }),
    ).rejects.toBeInstanceOf(ErroApi)
    await expect(backend.salvarGameRules({ keepInventory: true })).rejects.toBeInstanceOf(ErroApi)
  })

  it('detecta o ambiente sozinho (testes rodam fora do Tauri, em desenvolvimento)', async () => {
    expect((await escolherBackend()).modo).toBe('simulado')
  })
})

describe('obterBackend', () => {
  it('escolhe uma vez e reaproveita', async () => {
    vi.resetModules()
    const { obterBackend } = await import('.')
    const primeiro = await obterBackend()
    expect(await obterBackend()).toBe(primeiro)
  })
})
