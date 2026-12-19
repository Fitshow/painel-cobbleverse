import { invoke } from '@tauri-apps/api/core'
import { listen } from '@tauri-apps/api/event'
import { getCurrentWindow } from '@tauri-apps/api/window'

import type { Backend } from './contrato'
import { normalizarErro } from './erros'
import { conferirRelatorio } from './spark'
import type {
  AcessoAmigos,
  Acao,
  AcaoChunky,
  AcaoJogador,
  AcaoLedger,
  Backup,
  CentroChunky,
  ConfigPainel,
  ConfigTextile,
  DestinoTeleporte,
  ModoJogo,
  EnderecosRede,
  EscolhaFechar,
  ExecucaoTarefa,
  AvisosDiscord,
  ResumoOnline,
  ResumoSessoes,
  SessaoDoDia,
  StatusDiscord,
  TextosAmigos,
  TipoAviso,
  ConfigVigia,
  ChanceRaid,
  CategoriaAviso,
  EspacoBackups,
  EstadoBackup,
  EstadoRelatorioSpark,
  EventoLog,
  FiltroLedger,
  GameRule,
  LinhaLog,
  ListasJogadores,
  Nivel,
  OrigemLocalizar,
  Pacote,
  ResultadoNovoMod,
  PeriodoMetricas,
  PontoMetricas,
  ProgressoChunky,
  PreviaComando,
  Propriedades,
  ResultadoGameRules,
  ResultadoLedger,
  ResultadoLocalizar,
  ResultadoPropriedades,
  ResultadoRestauracao,
  NovaSeed,
  ResultadoReset,
  ResultadoTesteConfig,
  LimitesMemoria,
  ResumoInicio,
  SerieMetricas,
  StatusBlueMap,
  StatusServidor,
  Tarefa,
  TarefaNaTela,
  TipoCatalogo,
  TipoLocalizar,
  TipoPacote,
  ValorGameRule,
} from './tipos'

async function chamar<T>(comando: string, argumentos: Record<string, unknown>): Promise<T> {
  try {
    return await invoke<T>(comando, argumentos)
  } catch (erro) {
    throw normalizarErro(erro)
  }
}

/** Adaptador real: fala com os comandos Rust pelo IPC do Tauri. */
export function criarBackendTauri(): Backend {
  return {
    modo: 'tauri',
    lerPropriedades: (pasta) => chamar<Propriedades>('ler_propriedades', { pasta }),
    validarComando: (comando) => chamar<string>('validar_comando', { comando }),
    interpretarLinhaLog: (linha) => chamar<EventoLog | null>('interpretar_linha_log', { linha }),
    obterConfig: () => chamar<ConfigPainel>('obter_config', {}),
    salvarConfig: (config) => chamar<ConfigPainel>('salvar_config', { config }),
    testarConfig: (config) => chamar<ResultadoTesteConfig>('testar_config', { config }),
    limitesMemoria: () => chamar<LimitesMemoria>('limites_memoria', {}),
    niveisAcoes: () => chamar<Record<string, Nivel>>('niveis_acoes', {}),
    iniciarServidor: () => chamar<void>('iniciar_servidor', {}),
    pararServidor: () => chamar<boolean>('parar_servidor', {}),
    forcarParada: (confirmado) => chamar<void>('forcar_parada', { confirmado }),
    estadoServidor: () => chamar<StatusServidor>('estado_servidor', {}),
    linhasRecentes: (limite) => chamar<LinhaLog[]>('linhas_recentes', { limite }),
    enviarComando: (comando) => chamar<string>('enviar_comando', { comando }),
    listarHistorico: (limite) => chamar<Acao[]>('listar_historico', { limite }),
    enderecosRede: () => chamar<EnderecosRede>('enderecos_rede', {}),
    resumoInicio: () => chamar<ResumoInicio>('resumo_inicio', {}),
    catalogo: (tipo: TipoCatalogo) => chamar<string[]>('catalogo', { tipo }),
    jogadoresOnline: () => chamar<ResumoOnline>('jogadores_online', {}),
    historicoSessoes: () => chamar<ResumoSessoes[]>('historico_sessoes', {}),
    sessoesJogador: (jogador) => chamar<SessaoDoDia[]>('sessoes_jogador', { jogador }),
    listasJogadores: () => chamar<ListasJogadores>('listas_jogadores', {}),
    acaoJogador: (acao: AcaoJogador, jogador: string, motivo?: string) =>
      chamar<string>('acao_jogador', { acao, jogador, motivo: motivo ?? null }),
    definirWhitelist: (ligada: boolean) => chamar<string>('definir_whitelist', { ligada }),
    previaTeleporte: (jogador: string, destino: DestinoTeleporte) =>
      chamar<PreviaComando>('previa_teleporte', { jogador, destino }),
    teleportar: (jogador: string, destino: DestinoTeleporte) =>
      chamar<string>('teleportar', { jogador, destino }),
    previaDarItem: (jogador: string, item: string, quantidade: number) =>
      chamar<PreviaComando>('previa_dar_item', { jogador, item, quantidade }),
    metricasAtuais: () => chamar<PontoMetricas | null>('metricas_atuais', {}),
    serieMetricas: (periodo: PeriodoMetricas) =>
      chamar<SerieMetricas>('serie_metricas', { periodo }),
    gerarRelatorioSpark: async () =>
      conferirRelatorio(await chamar<EstadoRelatorioSpark>('gerar_relatorio_spark', {})),
    abrirRelatorioSpark: () => chamar<void>('abrir_relatorio_spark', {}),
    listarBackups: () => chamar<Backup[]>('listar_backups', {}),
    espacoBackups: () => chamar<EspacoBackups>('espaco_backups', {}),
    fazerBackup: (comentario?: string) =>
      chamar<EstadoBackup>('fazer_backup', { comentario: comentario ?? null }),
    estadoBackup: () => chamar<EstadoBackup>('estado_backup', {}),
    apagarBackup: (arquivo: string) => chamar<void>('apagar_backup', { arquivo }),
    abrirPastaBackups: () => chamar<void>('abrir_pasta_backups', {}),
    obterConfigTextile: () => chamar<ConfigTextile>('obter_config_textile', {}),
    salvarPropriedades: (mudancas: Propriedades) =>
      chamar<ResultadoPropriedades>('salvar_propriedades', { mudancas }),
    chunkyIniciar: (centro: CentroChunky, raio: number) =>
      chamar<ProgressoChunky>('chunky_iniciar', { centro, raio }),
    chunkyAcao: (acao: AcaoChunky) => chamar<ProgressoChunky>('chunky_acao', { acao }),
    estadoChunky: () => chamar<ProgressoChunky>('estado_chunky', {}),
    statusBlueMap: () => chamar<StatusBlueMap>('status_bluemap', {}),
    abrirBlueMap: () => chamar<void>('abrir_bluemap', {}),
    listarPacotes: () => chamar<Pacote[]>('listar_pacotes', {}),
    acessoAmigos: () => chamar<AcessoAmigos>('acesso_amigos', {}),
    salvarMensagemAmigos: (titulo: string, recado: string) =>
      chamar<TextosAmigos>('salvar_mensagem_amigos', { titulo, recado }),
    escolherAoFechar: (escolha: EscolhaFechar, lembrar: boolean) =>
      chamar<void>('escolher_ao_fechar', { escolha, lembrar }),
    sairDoPainel: (pararServidor: boolean) => chamar<void>('sair_do_painel', { pararServidor }),
    listarTarefas: () => chamar<TarefaNaTela[]>('listar_tarefas', {}),
    salvarTarefa: (tarefa: Tarefa) => chamar<TarefaNaTela>('salvar_tarefa', { tarefa }),
    apagarTarefa: (id: number) => chamar<void>('apagar_tarefa', { id }),
    execucoesAgenda: (limite: number) => chamar<ExecucaoTarefa[]>('execucoes_agenda', { limite }),
    statusDiscord: () => chamar<StatusDiscord>('status_discord', {}),
    definirWebhookDiscord: (url: string | null) =>
      chamar<StatusDiscord>('definir_webhook_discord', { url }),
    salvarAvisosDiscord: (avisos: AvisosDiscord) =>
      chamar<StatusDiscord>('salvar_avisos_discord', { avisos }),
    salvarTextoAvisoDiscord: (aviso: TipoAviso, texto: string | null) =>
      chamar<StatusDiscord>('salvar_texto_aviso_discord', { aviso, texto }),
    testarDiscord: () => chamar<void>('testar_discord', {}),
    obterConfigVigia: () => chamar<ConfigVigia>('obter_config_vigia', {}),
    salvarConfigVigia: (config: ConfigVigia) =>
      chamar<ConfigVigia>('salvar_config_vigia', { config }),
    obterRaids: () => chamar<ChanceRaid[]>('obter_raids', {}),
    salvarRaids: (chances: ChanceRaid[]) => chamar<string>('salvar_raids', { chances }),
    obterAvisosSpawn: () => chamar<CategoriaAviso[]>('obter_avisos_spawn', {}),
    salvarAvisosSpawn: (categorias: CategoriaAviso[]) =>
      chamar<string>('salvar_avisos_spawn', { categorias }),
    alternarPacote: (tipo: TipoPacote, arquivo: string, ligar: boolean) =>
      chamar<void>('alternar_pacote', { tipo, arquivo, ligar }),
    adicionarMod: (caminho: string, sha256Confirmado: string | null) =>
      chamar<ResultadoNovoMod>('adicionar_mod', { caminho, sha256Confirmado }),
    buscarLedger: (filtro: FiltroLedger, horas: number, acoes: AcaoLedger[]) =>
      chamar<ResultadoLedger>('buscar_ledger', { filtro, horas, acoes }),
    localizar: (tipo: TipoLocalizar, id: string, origem: OrigemLocalizar) =>
      chamar<ResultadoLocalizar>('localizar', { tipo, id, origem }),
    listarGameRules: () => chamar<GameRule[]>('listar_game_rules', {}),
    salvarGameRules: (mudancas: Record<string, ValorGameRule>) =>
      chamar<ResultadoGameRules>('salvar_game_rules', { mudancas }),
    restaurarBackup: (arquivo: string) =>
      chamar<ResultadoRestauracao>('restaurar_backup', { arquivo }),
    resetarMundo: (confirmacao: string, seed: NovaSeed) =>
      chamar<ResultadoReset>('resetar_mundo', { confirmacao, seed }),
    salvarConfigTextile: (config: ConfigTextile) =>
      chamar<string>('salvar_config_textile', { config }),
    estadoRelatorioSpark: async () =>
      conferirRelatorio(await chamar<EstadoRelatorioSpark>('estado_relatorio_spark', {})),
    darItem: (jogador: string, item: string, quantidade: number) =>
      chamar<string>('dar_item', { jogador, item, quantidade }),
    definirModoJogo: (jogador: string, modo: ModoJogo) =>
      chamar<string>('definir_modo_jogo', { jogador, modo }),
    async definirTituloJanela(titulo) {
      try {
        await getCurrentWindow().setTitle(titulo)
      } catch (erro) {
        throw normalizarErro(erro)
      }
    },
    async ouvir(evento, aoReceber) {
      try {
        return await listen(evento, (e) => aoReceber(e.payload as never))
      } catch (erro) {
        throw normalizarErro(erro)
      }
    },
  }
}
