import { invoke } from '@tauri-apps/api/core'
import { listen } from '@tauri-apps/api/event'
import { getCurrentWindow } from '@tauri-apps/api/window'

import type { Backend } from './contrato'
import { ErroApi } from './erros'
import { criarBackendTauri } from './tauri'

vi.mock('@tauri-apps/api/core', () => ({ invoke: vi.fn() }))
vi.mock('@tauri-apps/api/event', () => ({ listen: vi.fn() }))
vi.mock('@tauri-apps/api/window', () => ({ getCurrentWindow: vi.fn() }))

describe('criarBackendTauri', () => {
  // Um backend novo por teste: montado fora do teste, as funções ficariam prontas antes de o teste
  // começar, e uma troca nelas (como as dos testes de mutação, #76) passaria sem ninguém ver.
  let backend: Backend
  beforeEach(() => {
    vi.clearAllMocks()
    backend = criarBackendTauri()
  })

  it('chama cada comando com os argumentos certos', async () => {
    vi.mocked(invoke)
      .mockResolvedValueOnce({ motd: 'Oi' })
      .mockResolvedValueOnce('list')
      .mockResolvedValueOnce({ tipo: 'pronto' })
    await expect(backend.lerPropriedades('D:/Server Mine')).resolves.toEqual({ motd: 'Oi' })
    await expect(backend.validarComando('/list')).resolves.toBe('list')
    await expect(backend.interpretarLinhaLog('Done')).resolves.toEqual({ tipo: 'pronto' })
    expect(invoke).toHaveBeenNthCalledWith(1, 'ler_propriedades', { pasta: 'D:/Server Mine' })
    expect(invoke).toHaveBeenNthCalledWith(2, 'validar_comando', { comando: '/list' })
    expect(invoke).toHaveBeenNthCalledWith(3, 'interpretar_linha_log', { linha: 'Done' })
  })

  it('chama os comandos da configuração do painel', async () => {
    const config = {
      versao: 1,
      pastaServidor: 'D:\\Server Mine',
      java: 'C:\\Java\\bin\\java.exe',
      xmsMb: 4096,
      xmxMb: 8192,
      portaRcon: 25575,
    }
    const teste = { pastaOk: true, jarServidor: 'server.jar', versaoJava: 21, problemas: [] }
    vi.mocked(invoke)
      .mockResolvedValueOnce(config)
      .mockResolvedValueOnce(config)
      .mockResolvedValueOnce(teste)
    await expect(backend.obterConfig()).resolves.toEqual(config)
    await expect(backend.salvarConfig(config)).resolves.toEqual(config)
    await expect(backend.testarConfig(config)).resolves.toEqual(teste)
    expect(invoke).toHaveBeenNthCalledWith(1, 'obter_config', {})
    expect(invoke).toHaveBeenNthCalledWith(2, 'salvar_config', { config })
    expect(invoke).toHaveBeenNthCalledWith(3, 'testar_config', { config })
  })

  it('pede os limites da memória sem argumentos', async () => {
    const limites = { ramTotalMb: 32768, minimoMb: 2048, maximoMb: 16384 }
    vi.mocked(invoke).mockResolvedValueOnce(limites)
    await expect(backend.limitesMemoria()).resolves.toEqual(limites)
    expect(invoke).toHaveBeenLastCalledWith('limites_memoria', {})
  })

  it('chama os comandos do processo do servidor', async () => {
    const status = { estado: 'online', segundosLigado: 12 }
    vi.mocked(invoke)
      .mockResolvedValueOnce(null)
      .mockResolvedValueOnce(false)
      .mockResolvedValueOnce(null)
      .mockResolvedValueOnce(status)
    await backend.iniciarServidor()
    await expect(backend.pararServidor()).resolves.toBe(false)
    await backend.forcarParada(true)
    await expect(backend.estadoServidor()).resolves.toEqual(status)
    expect(invoke).toHaveBeenNthCalledWith(1, 'iniciar_servidor', {})
    expect(invoke).toHaveBeenNthCalledWith(2, 'parar_servidor', {})
    expect(invoke).toHaveBeenNthCalledWith(3, 'forcar_parada', { confirmado: true })
    expect(invoke).toHaveBeenNthCalledWith(4, 'estado_servidor', {})
  })

  it('envia o comando do console', async () => {
    vi.mocked(invoke).mockResolvedValueOnce('Saved the game')
    await expect(backend.enviarComando('/save-all')).resolves.toBe('Saved the game')
    expect(invoke).toHaveBeenCalledWith('enviar_comando', { comando: '/save-all' })
  })

  it('chama os comandos das listas de jogadores', async () => {
    vi.mocked(invoke).mockResolvedValue('ok')
    await backend.listasJogadores()
    await backend.acaoJogador('ban', 'Intruso', 'griefing')
    await backend.acaoJogador('pardon', 'Intruso')
    await backend.definirWhitelist(true)
    expect(invoke).toHaveBeenNthCalledWith(1, 'listas_jogadores', {})
    expect(invoke).toHaveBeenNthCalledWith(2, 'acao_jogador', {
      acao: 'ban',
      jogador: 'Intruso',
      motivo: 'griefing',
    })
    expect(invoke).toHaveBeenNthCalledWith(3, 'acao_jogador', {
      acao: 'pardon',
      jogador: 'Intruso',
      motivo: null,
    })
    expect(invoke).toHaveBeenNthCalledWith(4, 'definir_whitelist', { ligada: true })
  })

  it('chama teleporte e dar item com prévia', async () => {
    vi.mocked(invoke).mockResolvedValue('ok')
    const destino = { tipo: 'coordenadas', x: 1, y: 64, z: 3 } as const
    await backend.previaTeleporte('Fulano1', destino)
    await backend.teleportar('Fulano1', destino)
    await backend.previaDarItem('Fulano1', 'minecraft:shears', 36)
    await backend.darItem('Fulano1', 'minecraft:shears', 36)
    expect(invoke).toHaveBeenNthCalledWith(1, 'previa_teleporte', { jogador: 'Fulano1', destino })
    expect(invoke).toHaveBeenNthCalledWith(2, 'teleportar', { jogador: 'Fulano1', destino })
    const item = { jogador: 'Fulano1', item: 'minecraft:shears', quantidade: 36 }
    expect(invoke).toHaveBeenNthCalledWith(3, 'previa_dar_item', item)
    expect(invoke).toHaveBeenNthCalledWith(4, 'dar_item', item)
  })

  it('chama definir_modo_jogo com o jogador e o modo', async () => {
    vi.mocked(invoke).mockResolvedValue('ok')
    await backend.definirModoJogo('Fulano1', 'espectador')
    expect(invoke).toHaveBeenCalledWith('definir_modo_jogo', {
      jogador: 'Fulano1',
      modo: 'espectador',
    })
  })

  it('pede as métricas', async () => {
    vi.mocked(invoke).mockResolvedValue(null)
    await backend.metricasAtuais()
    await backend.serieMetricas('6h')
    expect(invoke).toHaveBeenNthCalledWith(1, 'metricas_atuais', {})
    expect(invoke).toHaveBeenNthCalledWith(2, 'serie_metricas', { periodo: '6h' })
  })

  it('pede o relatório do Spark e confere o link', async () => {
    const pronto = { estado: 'pronto', link: 'https://spark.lucko.me/AbC123', em: 5 }
    vi.mocked(invoke).mockResolvedValueOnce({ estado: 'emAndamento', desde: 1, segundos: 30 })
    vi.mocked(invoke).mockResolvedValueOnce(pronto)
    await expect(backend.gerarRelatorioSpark()).resolves.toEqual({
      estado: 'emAndamento',
      desde: 1,
      segundos: 30,
    })
    await expect(backend.estadoRelatorioSpark()).resolves.toEqual(pronto)
    expect(invoke).toHaveBeenNthCalledWith(1, 'gerar_relatorio_spark', {})
    expect(invoke).toHaveBeenNthCalledWith(2, 'estado_relatorio_spark', {})
    vi.mocked(invoke).mockResolvedValueOnce(undefined)
    await backend.abrirRelatorioSpark()
    expect(invoke).toHaveBeenLastCalledWith('abrir_relatorio_spark', {})

    vi.mocked(invoke).mockResolvedValueOnce({ ...pronto, link: 'https://evil.com/AbC123' })
    await expect(backend.estadoRelatorioSpark()).resolves.toEqual({
      estado: 'erro',
      mensagem: 'O link do relatório não é do spark.lucko.me.',
    })
  })

  it('pede, faz, acompanha, apaga e abre os backups', async () => {
    vi.mocked(invoke).mockResolvedValue(undefined)
    await backend.listarBackups()
    await backend.espacoBackups()
    await backend.fazerBackup('antes do evento')
    await backend.fazerBackup()
    await backend.estadoBackup()
    await backend.apagarBackup('2026-12-10_18.00.00.zip')
    await backend.abrirPastaBackups()
    expect(vi.mocked(invoke).mock.calls).toEqual([
      ['listar_backups', {}],
      ['espaco_backups', {}],
      ['fazer_backup', { comentario: 'antes do evento' }],
      ['fazer_backup', { comentario: null }],
      ['estado_backup', {}],
      ['apagar_backup', { arquivo: '2026-12-10_18.00.00.zip' }],
      ['abrir_pasta_backups', {}],
    ])
  })

  it('pede os jogadores online sem parâmetros', async () => {
    vi.mocked(invoke).mockResolvedValueOnce({ jogadores: [], maximo: null, picoHoje: 0 })
    expect(await backend.jogadoresOnline()).toEqual({ jogadores: [], maximo: null, picoHoje: 0 })
    expect(invoke).toHaveBeenLastCalledWith('jogadores_online', {})
  })

  it('pede o histórico de sessões e as sessões de um jogador pelo nome', async () => {
    vi.mocked(invoke).mockResolvedValueOnce([{ nome: 'Fulano1', minutosSemana: 90 }])
    expect(await backend.historicoSessoes()).toEqual([{ nome: 'Fulano1', minutosSemana: 90 }])
    expect(invoke).toHaveBeenLastCalledWith('historico_sessoes', {})
    vi.mocked(invoke).mockResolvedValueOnce([])
    await backend.sessoesJogador('Fulano1')
    expect(invoke).toHaveBeenLastCalledWith('sessoes_jogador', { jogador: 'Fulano1' })
  })

  it('pede o acesso dos amigos sem passar IP nem porta', async () => {
    vi.mocked(invoke).mockResolvedValueOnce({ portas: [] })
    await backend.acessoAmigos()
    expect(invoke).toHaveBeenCalledWith('acesso_amigos', {})
    vi.mocked(invoke).mockResolvedValueOnce({ titulo: 'Oi', recado: '' })
    await backend.salvarMensagemAmigos('Oi', '')
    expect(invoke).toHaveBeenLastCalledWith('salvar_mensagem_amigos', { titulo: 'Oi', recado: '' })
  })

  it('responde o X da janela e sai do painel', async () => {
    vi.mocked(invoke).mockResolvedValue(undefined)
    await backend.escolherAoFechar('bandeja', true)
    expect(invoke).toHaveBeenLastCalledWith('escolher_ao_fechar', {
      escolha: 'bandeja',
      lembrar: true,
    })
    await backend.sairDoPainel(false)
    expect(invoke).toHaveBeenLastCalledWith('sair_do_painel', { pararServidor: false })
  })

  it('chama os comandos do agendador', async () => {
    vi.mocked(invoke).mockResolvedValue([])
    await backend.listarTarefas()
    expect(invoke).toHaveBeenLastCalledWith('listar_tarefas', {})
    const tarefa = {
      id: 0,
      nome: 'Backup',
      tipo: 'backup',
      hora: 3,
      minuto: 0,
      dias: { modo: 'todos' },
      avisar: false,
      pularComJogadores: false,
      ativa: true,
    } as const
    await backend.salvarTarefa(tarefa)
    expect(invoke).toHaveBeenLastCalledWith('salvar_tarefa', { tarefa })
    await backend.apagarTarefa(3)
    expect(invoke).toHaveBeenLastCalledWith('apagar_tarefa', { id: 3 })
    await backend.execucoesAgenda(20)
    expect(invoke).toHaveBeenLastCalledWith('execucoes_agenda', { limite: 20 })
  })

  it('chama os comandos do webhook do Discord', async () => {
    vi.mocked(invoke).mockResolvedValue({ configurado: false, avisos: {} })
    await backend.statusDiscord()
    expect(invoke).toHaveBeenLastCalledWith('status_discord', {})
    const url = 'https://discord.com/api/webhooks/1/TokenFalso'
    await backend.definirWebhookDiscord(url)
    expect(invoke).toHaveBeenLastCalledWith('definir_webhook_discord', { url })
    await backend.definirWebhookDiscord(null)
    expect(invoke).toHaveBeenLastCalledWith('definir_webhook_discord', { url: null })
    const avisos = {
      ligou: true,
      desligou: false,
      travou: true,
      backupConcluido: false,
      backupFalhou: true,
    }
    await backend.salvarAvisosDiscord(avisos)
    expect(invoke).toHaveBeenLastCalledWith('salvar_avisos_discord', { avisos })
    await backend.salvarTextoAvisoDiscord('backupConcluido', 'Backup feito.')
    expect(invoke).toHaveBeenLastCalledWith('salvar_texto_aviso_discord', {
      aviso: 'backupConcluido',
      texto: 'Backup feito.',
    })
    await backend.salvarTextoAvisoDiscord('ligou', null)
    expect(invoke).toHaveBeenLastCalledWith('salvar_texto_aviso_discord', {
      aviso: 'ligou',
      texto: null,
    })
    await backend.testarDiscord()
    expect(invoke).toHaveBeenLastCalledWith('testar_discord', {})
  })

  it('lê e salva o que fazer quando o servidor trava', async () => {
    vi.mocked(invoke).mockResolvedValue({ reiniciar: true, maximoPorHora: 3 })
    await backend.obterConfigVigia()
    expect(invoke).toHaveBeenLastCalledWith('obter_config_vigia', {})
    const config = { reiniciar: false, maximoPorHora: 5 }
    await backend.salvarConfigVigia(config)
    expect(invoke).toHaveBeenLastCalledWith('salvar_config_vigia', { config })
  })

  it('lê e salva raids e avisos de spawn', async () => {
    vi.mocked(invoke).mockResolvedValue([])
    await backend.obterRaids()
    expect(invoke).toHaveBeenLastCalledWith('obter_raids', {})
    const chances = [{ estrelas: 1, porcentagem: 90 }]
    await backend.salvarRaids(chances)
    expect(invoke).toHaveBeenLastCalledWith('salvar_raids', { chances })
    await backend.obterAvisosSpawn()
    expect(invoke).toHaveBeenLastCalledWith('obter_avisos_spawn', {})
    const categorias = [{ id: 'shiny', ligada: false, cor: null }]
    await backend.salvarAvisosSpawn(categorias)
    expect(invoke).toHaveBeenLastCalledWith('salvar_avisos_spawn', { categorias })
  })

  it('reseta o mundo mandando o nome digitado e a seed', async () => {
    vi.mocked(invoke).mockResolvedValue({
      mundoAntigo: 'world_antigo_x',
      monumentosGuardados: true,
    })
    const seed = { tipo: 'definir', valor: '42' } as const
    await backend.resetarMundo('world', seed)
    expect(invoke).toHaveBeenLastCalledWith('resetar_mundo', { confirmacao: 'world', seed })
  })

  it('lista e alterna mods e datapacks', async () => {
    vi.mocked(invoke).mockResolvedValue(undefined)
    await backend.listarPacotes()
    await backend.alternarPacote('mod', 'chunky.jar', false)
    await backend.adicionarMod('C:\\Downloads\\meu.jar', null)
    await backend.adicionarMod('C:\\Downloads\\meu.jar', 'ab'.repeat(32))
    expect(vi.mocked(invoke).mock.calls).toEqual([
      ['listar_pacotes', {}],
      ['alternar_pacote', { tipo: 'mod', arquivo: 'chunky.jar', ligar: false }],
      ['adicionar_mod', { caminho: 'C:\\Downloads\\meu.jar', sha256Confirmado: null }],
      ['adicionar_mod', { caminho: 'C:\\Downloads\\meu.jar', sha256Confirmado: 'ab'.repeat(32) }],
    ])
  })

  it('busca no Ledger', async () => {
    vi.mocked(invoke).mockResolvedValueOnce({ comando: 'x', linhas: [] })
    await backend.buscarLedger({ tipo: 'jogador', nome: 'Fulano1' }, 24, ['quebrouBloco'])
    expect(invoke).toHaveBeenCalledWith('buscar_ledger', {
      filtro: { tipo: 'jogador', nome: 'Fulano1' },
      horas: 24,
      acoes: ['quebrouBloco'],
    })
  })

  it('localiza bioma ou estrutura', async () => {
    vi.mocked(invoke).mockResolvedValueOnce({ achou: true })
    await backend.localizar('estrutura', 'minecraft:village_plains', {
      tipo: 'jogador',
      nome: 'Fulano1',
    })
    expect(invoke).toHaveBeenCalledWith('localizar', {
      tipo: 'estrutura',
      id: 'minecraft:village_plains',
      origem: { tipo: 'jogador', nome: 'Fulano1' },
    })
  })

  it('pede o status do BlueMap sem passar URL', async () => {
    vi.mocked(invoke).mockResolvedValueOnce({ respondendo: true })
    await backend.statusBlueMap()
    expect(invoke).toHaveBeenCalledWith('status_bluemap', {})
    await backend.abrirBlueMap()
    expect(invoke).toHaveBeenCalledWith('abrir_bluemap', {})
  })

  it('controla o Chunky', async () => {
    vi.mocked(invoke).mockResolvedValue({ situacao: 'rodando' })
    await backend.chunkyIniciar({ tipo: 'coordenadas', x: 1, z: 2 }, 5000)
    await backend.chunkyAcao('pausar')
    await backend.estadoChunky()
    expect(vi.mocked(invoke).mock.calls).toEqual([
      ['chunky_iniciar', { centro: { tipo: 'coordenadas', x: 1, z: 2 }, raio: 5000 }],
      ['chunky_acao', { acao: 'pausar' }],
      ['estado_chunky', {}],
    ])
  })

  it('lista e salva as game rules', async () => {
    vi.mocked(invoke)
      .mockResolvedValueOnce([{ nome: 'keepInventory', valor: true }])
      .mockResolvedValueOnce({ alteradas: ['keepInventory'], recarregado: true })
    await expect(backend.listarGameRules()).resolves.toEqual([
      { nome: 'keepInventory', valor: true },
    ])
    await expect(backend.salvarGameRules({ keepInventory: false })).resolves.toEqual({
      alteradas: ['keepInventory'],
      recarregado: true,
    })
    expect(invoke).toHaveBeenNthCalledWith(1, 'listar_game_rules', {})
    expect(invoke).toHaveBeenNthCalledWith(2, 'salvar_game_rules', {
      mudancas: { keepInventory: false },
    })
  })

  it('salva o server.properties', async () => {
    vi.mocked(invoke).mockResolvedValueOnce({ alteradas: ['pvp'], precisaReiniciar: ['pvp'] })
    await expect(backend.salvarPropriedades({ pvp: 'false' })).resolves.toEqual({
      alteradas: ['pvp'],
      precisaReiniciar: ['pvp'],
    })
    expect(invoke).toHaveBeenCalledWith('salvar_propriedades', { mudancas: { pvp: 'false' } })
  })

  it('restaura um backup', async () => {
    vi.mocked(invoke).mockResolvedValueOnce({ mundoAnterior: 'world_antes_restaurar_x' })
    await expect(backend.restaurarBackup('b.zip')).resolves.toEqual({
      mundoAnterior: 'world_antes_restaurar_x',
    })
    expect(invoke).toHaveBeenCalledWith('restaurar_backup', { arquivo: 'b.zip' })
  })

  it('lê e grava a configuração do Textile', async () => {
    const config = { intervaloS: 7200, manter: 5, backupAoDesligar: true, pularSemJogadores: false }
    vi.mocked(invoke).mockResolvedValueOnce(config).mockResolvedValueOnce('ok')
    await expect(backend.obterConfigTextile()).resolves.toEqual(config)
    await expect(backend.salvarConfigTextile(config)).resolves.toBe('ok')
    expect(invoke).toHaveBeenNthCalledWith(1, 'obter_config_textile', {})
    expect(invoke).toHaveBeenNthCalledWith(2, 'salvar_config_textile', { config })
  })

  it('pede o catálogo do autocompletar', async () => {
    vi.mocked(invoke).mockResolvedValueOnce(['minecraft:plains'])
    await expect(backend.catalogo('bioma')).resolves.toEqual(['minecraft:plains'])
    expect(invoke).toHaveBeenCalledWith('catalogo', { tipo: 'bioma' })
  })

  it('pede o resumo do Início', async () => {
    vi.mocked(invoke).mockResolvedValueOnce({ backupsBytes: 0 })
    await expect(backend.resumoInicio()).resolves.toEqual({ backupsBytes: 0 })
    expect(invoke).toHaveBeenCalledWith('resumo_inicio', {})
  })

  it('pede os endereços de rede', async () => {
    vi.mocked(invoke).mockResolvedValueOnce({ radmin: '26.1.2.3', local: null })
    await expect(backend.enderecosRede()).resolves.toEqual({ radmin: '26.1.2.3', local: null })
    expect(invoke).toHaveBeenCalledWith('enderecos_rede', {})
  })

  it('pede o histórico de ações', async () => {
    vi.mocked(invoke).mockResolvedValueOnce([])
    await expect(backend.listarHistorico(50)).resolves.toEqual([])
    expect(invoke).toHaveBeenCalledWith('listar_historico', { limite: 50 })
  })

  it('pede as linhas recentes do console', async () => {
    const linhas = [{ hora: '20:15:01', tipo: 'entrada', texto: 'Fulano1 joined the game' }]
    vi.mocked(invoke).mockResolvedValueOnce(linhas)
    await expect(backend.linhasRecentes(200)).resolves.toEqual(linhas)
    expect(invoke).toHaveBeenCalledWith('linhas_recentes', { limite: 200 })
  })

  it('pede a tabela de níveis das ações', async () => {
    vi.mocked(invoke).mockResolvedValueOnce({ salvar_config: 'A' })
    await expect(backend.niveisAcoes()).resolves.toEqual({ salvar_config: 'A' })
    expect(invoke).toHaveBeenCalledWith('niveis_acoes', {})
  })

  it('normaliza o erro devolvido pelo Rust', async () => {
    vi.mocked(invoke).mockRejectedValue('Pasta não encontrada')
    const erro = await backend.lerPropriedades('X').catch((e) => e)
    expect(erro).toBeInstanceOf(ErroApi)
    expect(erro).toMatchObject({ codigo: 'backend', message: 'Pasta não encontrada' })
  })

  it('repassa o payload dos eventos e devolve o cancelamento', async () => {
    const cancelar = vi.fn()
    vi.mocked(listen).mockImplementation(async (_evento, aoReceber) => {
      aoReceber({ event: 'servidor://estado', id: 1, payload: 'online' })
      return cancelar
    })
    const recebidos: string[] = []
    const fim = await backend.ouvir('servidor://estado', (estado) => recebidos.push(estado))
    expect(recebidos).toEqual(['online'])
    expect(listen).toHaveBeenCalledWith('servidor://estado', expect.any(Function))
    fim()
    expect(cancelar).toHaveBeenCalled()
  })

  it('normaliza falhas ao assinar eventos', async () => {
    vi.mocked(listen).mockRejectedValue(new Error('sem permissão de evento'))
    await expect(backend.ouvir('log://linhas', () => {})).rejects.toMatchObject({
      message: 'sem permissão de evento',
    })
  })

  it('troca o título da janela nativa', async () => {
    const setTitle = vi.fn().mockResolvedValue(undefined)
    vi.mocked(getCurrentWindow).mockReturnValue({ setTitle } as never)
    await backend.definirTituloJanela('Console · Painel COBBLEVERSE')
    expect(setTitle).toHaveBeenCalledWith('Console · Painel COBBLEVERSE')
  })

  it('normaliza a recusa ao trocar o título', async () => {
    vi.mocked(getCurrentWindow).mockReturnValue({
      setTitle: vi.fn().mockRejectedValue('window.set_title not allowed'),
    } as never)
    await expect(backend.definirTituloJanela('X')).rejects.toMatchObject({ codigo: 'backend' })
  })
})
