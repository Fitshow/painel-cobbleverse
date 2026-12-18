import type {
  Acao,
  Backup,
  ConfigPainel,
  EstadoServidor,
  GameRule,
  Jogador,
  LinhaLog,
  Nivel,
  Pacote,
  Propriedades,
  ResumoInicio,
  TipoCatalogo,
} from '../tipos'

/**
 * Marca do modo simulado. O script `npm run verificar:build` falha se ela aparecer no
 * build de produção, o que prova que o modo simulado ficou de fora.
 */
export const MARCA_SIMULADO = 'painel-cobbleverse:modo-simulado'

/** Dados de exemplo, os mesmos das telas do canvas. */
export const estadoExemplo: EstadoServidor = 'online'

export const jogadoresExemplo: Jogador[] = [
  {
    nome: 'Fulano1',
    sessaoMin: 134,
    dimensao: 'Overworld',
    bioma: 'Picos Congelados',
    time: { quantidade: 6, destaque: 'Mega Golurk nv. 72' },
    pingMs: 18,
  },
  {
    nome: 'Visitante',
    sessaoMin: 112,
    dimensao: 'Overworld',
    bioma: 'Floresta',
    time: { quantidade: 5, destaque: 'Sylveon nv. 58' },
    pingMs: 24,
  },
  {
    nome: 'Jacare_',
    sessaoMin: 38,
    dimensao: 'Nether',
    bioma: 'Vale das Almas',
    time: { quantidade: 4, destaque: 'Arcanine nv. 51' },
    pingMs: 41,
  },
]

export const backupsExemplo: Backup[] = Array.from({ length: 12 }, (_, i) => {
  const criadoEm = new Date(Date.UTC(2026, 11, 8, 3) - i * 3 * 3600_000).toISOString()
  return {
    arquivo: `${criadoEm.slice(0, 10)}_${criadoEm.slice(11, 13)}-00-00.zip`,
    criadoEm,
    nome: i === 4 ? 'antes da raid 7 estrelas' : null,
    origem: i === 4 ? 'manual' : 'automatico',
    tamanhoBytes: 1_440_000_000 + i * 3_000_000,
  }
})

export const logExemplo: LinhaLog[] = [
  { hora: '20:10:00', tipo: 'info', texto: 'Done (41.512s)! For help, type "help"' },
  { hora: '20:15:01', tipo: 'entrada', texto: 'Fulano1 joined the game' },
  { hora: '20:16:12', tipo: 'chat', texto: '<Fulano1> bora pra raid?' },
  {
    hora: '20:21:40',
    tipo: 'spawn',
    texto: 'Um Shiny Dratini apareceu em Rio perto de Visitante!',
  },
  { hora: '20:22:03', tipo: 'warn', texto: "Can't keep up! Is the server overloaded?" },
]

export const historicoExemplo: Acao[] = [
  {
    quando: '2026-12-07T23:05:00Z',
    acao: 'Backup manual',
    nivel: 'O',
    resultado: 'sucesso',
    detalhe: 'antes da raid 7 estrelas',
  },
  {
    quando: '2026-12-07T22:27:00Z',
    acao: 'Game rule playersSleepingPercentage = 50',
    nivel: 'A',
    resultado: 'sucesso',
    detalhe: null,
  },
]

export const propriedadesExemplo: Propriedades = {
  motd: 'COBBLEVERSE dos amigos',
  difficulty: 'normal',
  'max-players': '20',
  'view-distance': '10',
  'simulation-distance': '10',
  gamemode: 'survival',
  pvp: 'true',
  'enable-command-block': 'false',
  'server-port': '25565',
  'white-list': 'true',
}

export const configExemplo: ConfigPainel = {
  versao: 1,
  pastaServidor: 'D:\\Server Cobbleverse\\servidor',
  java: 'C:\\Users\\Jogador\\AppData\\Roaming\\ModrinthApp\\meta\\java_versions\\zulu21\\bin\\java.exe',
  xmsMb: 4096,
  xmxMb: 8192,
  portaRcon: 25575,
}

/** Mesma tabela de `seguranca::nivel::NIVEIS` no Rust. */
export const niveisExemplo: Record<string, Nivel> = {
  interpretar_linha_log: 'V',
  ler_propriedades: 'V',
  niveis_acoes: 'V',
  obter_config: 'V',
  salvar_config: 'A',
  testar_config: 'V',
  limites_memoria: 'V',
  validar_comando: 'V',
  iniciar_servidor: 'O',
  parar_servidor: 'A',
  forcar_parada: 'A',
  estado_servidor: 'V',
  linhas_recentes: 'V',
  enviar_comando: 'A',
  listar_historico: 'V',
  enderecos_rede: 'V',
  resumo_inicio: 'V',
  catalogo: 'V',
  listas_jogadores: 'V',
  jogadores_online: 'V',
  historico_sessoes: 'V',
  sessoes_jogador: 'V',
  acao_jogador: 'A',
  definir_whitelist: 'A',
  previa_teleporte: 'V',
  teleportar: 'A',
  previa_dar_item: 'V',
  dar_item: 'A',
  definir_modo_jogo: 'A',
  metricas_atuais: 'V',
  serie_metricas: 'V',
  gerar_relatorio_spark: 'O',
  estado_relatorio_spark: 'V',
  abrir_relatorio_spark: 'V',
  listar_backups: 'V',
  espaco_backups: 'V',
  fazer_backup: 'O',
  estado_backup: 'V',
  apagar_backup: 'A',
  abrir_pasta_backups: 'V',
  obter_config_textile: 'V',
  salvar_config_textile: 'A',
  restaurar_backup: 'A',
  resetar_mundo: 'A',
  salvar_propriedades: 'A',
  listar_game_rules: 'V',
  chunky_iniciar: 'O',
  chunky_acao: 'O',
  estado_chunky: 'V',
  status_bluemap: 'V',
  abrir_bluemap: 'V',
  localizar: 'O',
  buscar_ledger: 'O',
  listar_pacotes: 'V',
  acesso_amigos: 'V',
  salvar_mensagem_amigos: 'A',
  escolher_ao_fechar: 'O',
  sair_do_painel: 'A',
  listar_tarefas: 'V',
  salvar_tarefa: 'A',
  apagar_tarefa: 'A',
  execucoes_agenda: 'V',
  status_discord: 'V',
  definir_webhook_discord: 'A',
  salvar_avisos_discord: 'A',
  salvar_texto_aviso_discord: 'A',
  testar_discord: 'O',
  obter_config_vigia: 'V',
  salvar_config_vigia: 'A',
  obter_raids: 'V',
  salvar_raids: 'A',
  obter_avisos_spawn: 'V',
  salvar_avisos_spawn: 'A',
  adicionar_mod: 'A',
  alternar_pacote: 'A',
  salvar_game_rules: 'A',
}

const GB = 1024 ** 3

export const resumoExemplo: ResumoInicio = {
  versoes: { cobbleverse: '1.6.2', minecraft: '1.21.1', fabric: '0.16.10' },
  java: 21,
  memoriaUsadaBytes: 6.4 * GB,
  memoriaMaximaBytes: 8 * GB,
  discoLivreBytes: 412 * GB,
  discoTotalBytes: 931 * GB,
  backupsBytes: 38.5 * GB,
  ultimoBackup: {
    nome: 'cobbleverse-2026-12-07_23-05.zip',
    quando: '2026-12-07T23:05:00Z',
    bytes: 3.2 * GB,
    origem: 'automatico',
  },
}

export const catalogoExemplo: Record<TipoCatalogo, string[]> = {
  item: ['cobblemon:great_ball', 'cobblemon:poke_ball', 'minecraft:diamond', 'minecraft:shears'],
  bioma: ['minecraft:cherry_grove', 'minecraft:plains', 'terralith:moonlight_grove'],
  estrutura: ['cobbleverse:gym', 'minecraft:end_city', 'minecraft:village_plains'],
}

/** Algumas regras do datapack Servidor-Regras, como no artboard Configurações. */
export const gameRulesExemplo: GameRule[] = [
  { nome: 'accessories.keepAccessoryInventory', valor: false },
  { nome: 'battleInvulnerability', valor: false },
  { nome: 'disableElytraMovementCheck', valor: false },
  { nome: 'doImmediateRespawn', valor: false },
  { nome: 'doLimitedCrafting', valor: false },
  { nome: 'drowningDamage', valor: true },
  { nome: 'enderPearlsVanishOnDeath', valor: true },
  { nome: 'fallDamage', valor: true },
  { nome: 'fireDamage', valor: true },
  { nome: 'freezeDamage', valor: true },
  { nome: 'keepInventory', valor: true },
  { nome: 'locatorBar', valor: true },
  { nome: 'naturalRegeneration', valor: true },
  { nome: 'playersNetherPortalCreativeDelay', valor: 1 },
  { nome: 'playersNetherPortalDefaultDelay', valor: 80 },
  { nome: 'playersSleepingPercentage', valor: 50 },
  { nome: 'spawnRadius', valor: 10 },
  { nome: 'spectatorsGenerateChunks', valor: true },
  { nome: 'disableRaids', valor: false },
  { nome: 'doPokemonPredation', valor: true },
  { nome: 'forgiveDeadPlayers', valor: true },
  { nome: 'maxEntityCramming', valor: 24 },
  { nome: 'mobGriefing', valor: true },
  { nome: 'mobTargetInBattle', valor: true },
  { nome: 'universalAnger', valor: false },
  { nome: 'doInsomnia', valor: false },
  { nome: 'doMobSpawning', valor: false },
  { nome: 'doPatrolSpawning', valor: false },
  { nome: 'doPokemonSpawning', valor: true },
  { nome: 'doTraderSpawning', valor: true },
  { nome: 'doWardenSpawning', valor: true },
]

/** Mods e datapacks de exemplo, como no artboard Mods e Datapacks. */
export const pacotesExemplo: Pacote[] = [
  {
    tipo: 'mod',
    arquivo: 'cobblemon-fabric-1.6.1.jar',
    nome: 'Cobblemon',
    versao: '1.6.1',
    origem: 'cobbleverse',
    ligado: true,
    clienteTambem: false,
  },
  {
    tipo: 'mod',
    arquivo: 'Chunky-1.4.16.jar',
    nome: 'Chunky',
    versao: '1.4.16',
    origem: 'servidor',
    ligado: true,
    clienteTambem: false,
  },
  {
    tipo: 'mod',
    arquivo: 'chunkloaders-1.2.9.jar',
    nome: 'Chunk Loaders',
    versao: '1.2.9',
    origem: 'servidor',
    ligado: true,
    clienteTambem: true,
  },
  {
    tipo: 'mod',
    arquivo: 'ledger-1.3.5.jar',
    nome: 'Ledger',
    versao: '1.3.5',
    origem: 'servidor',
    ligado: false,
    clienteTambem: false,
  },
  {
    tipo: 'datapack',
    arquivo: 'Servidor-Regras.zip',
    nome: 'Servidor-Regras',
    versao: null,
    origem: 'servidor',
    ligado: true,
    clienteTambem: false,
  },
  {
    tipo: 'datapack',
    arquivo: 'COBBLEVERSE-DP.zip',
    nome: 'COBBLEVERSE-DP',
    versao: null,
    origem: 'cobbleverse',
    ligado: true,
    clienteTambem: false,
  },
]
