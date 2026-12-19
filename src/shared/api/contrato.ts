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
  Eventos,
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
  NomeEvento,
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

/** Função que cancela a assinatura de um evento. */
export type Cancelar = () => void

/**
 * Tudo o que a interface pode pedir ao backend. Uma função por comando Tauri.
 * Os dois adaptadores (Tauri e simulado) implementam este contrato.
 */
export interface Backend {
  readonly modo: 'tauri' | 'simulado' | 'indisponivel'
  /** `ler_propriedades`: lê o server.properties da pasta do servidor. */
  lerPropriedades(pasta: string): Promise<Propriedades>
  /** `salvar_propriedades` (A): grava só as chaves permitidas, com cópia antes. */
  salvarPropriedades(mudancas: Propriedades): Promise<ResultadoPropriedades>
  /** `listar_game_rules`: as regras do `regras.mcfunction` do datapack Servidor-Regras. */
  listarGameRules(): Promise<GameRule[]>
  /** `chunky_iniciar` (O): centro e raio (1 a 30.000) e inicia a pré-geração do Overworld. */
  chunkyIniciar(centro: CentroChunky, raio: number): Promise<ProgressoChunky>
  /** `chunky_acao` (O): pausar, continuar ou cancelar. */
  chunkyAcao(acao: AcaoChunky): Promise<ProgressoChunky>
  /** `estado_chunky`: último progresso lido do log. */
  estadoChunky(): Promise<ProgressoChunky>
  /** `status_bluemap`: o mapa responde em 127.0.0.1:8100, quais mapas, renderização e endereços. */
  statusBlueMap(): Promise<StatusBlueMap>
  /** `abrir_bluemap`: abre o BlueMap local no navegador (o endereço fica no Rust). */
  abrirBlueMap(): Promise<void>
  /** `localizar` (O): `locate biome|structure` de um id do catálogo, do spawn ou de um jogador. */
  localizar(tipo: TipoLocalizar, id: string, origem: OrigemLocalizar): Promise<ResultadoLocalizar>
  /** `buscar_ledger` (O): por área (raio até 100) ou jogador, nas últimas 1 a 720 horas. */
  /** `listar_pacotes`: mods e datapacks, ligados e desligados, com origem. */
  listarPacotes(): Promise<Pacote[]>
  /** `escolher_ao_fechar` (O): resposta do X da janela (bandeja ou sair), salva com `lembrar`. */
  escolherAoFechar(escolha: EscolhaFechar, lembrar: boolean): Promise<void>
  /** `sair_do_painel` (A): sai; com `pararServidor`, para o servidor antes (até 60 s). */
  sairDoPainel(pararServidor: boolean): Promise<void>
  /** `listar_tarefas`: tarefas agendadas com a próxima execução. */
  listarTarefas(): Promise<TarefaNaTela[]>
  /** `salvar_tarefa` (A): cria (id 0) ou altera; pausar é salvar com `ativa: false`. */
  salvarTarefa(tarefa: Tarefa): Promise<TarefaNaTela>
  /** `apagar_tarefa` (A). */
  apagarTarefa(id: number): Promise<void>
  /** `execucoes_agenda`: últimas execuções (1 a 500), da mais nova para a mais antiga. */
  execucoesAgenda(limite: number): Promise<ExecucaoTarefa[]>
  /** `status_discord`: se o webhook está configurado e quais avisos vão. Nunca a URL. */
  statusDiscord(): Promise<StatusDiscord>
  /** `definir_webhook_discord` (A): guarda a URL no Gerenciador de Credenciais; `null` apaga. */
  definirWebhookDiscord(url: string | null): Promise<StatusDiscord>
  /** `salvar_avisos_discord` (A). */
  salvarAvisosDiscord(avisos: AvisosDiscord): Promise<StatusDiscord>
  /** `salvar_texto_aviso_discord` (A): texto de um aviso; `null` volta ao padrão. */
  salvarTextoAvisoDiscord(aviso: TipoAviso, texto: string | null): Promise<StatusDiscord>
  /** `testar_discord` (O): manda a mensagem de teste agora. */
  testarDiscord(): Promise<void>
  /** `obter_config_vigia`: reinício automático depois de um travamento. */
  obterConfigVigia(): Promise<ConfigVigia>
  /** `salvar_config_vigia` (A): liga ou desliga e muda o máximo por hora (1 a 10). */
  salvarConfigVigia(config: ConfigVigia): Promise<ConfigVigia>
  /** `obter_raids`: chance de captura dos chefes de raid por estrela (0 a 100%). */
  obterRaids(): Promise<ChanceRaid[]>
  /** `salvar_raids` (A): grava a chance das estrelas enviadas; vale no próximo início. */
  salvarRaids(chances: ChanceRaid[]): Promise<string>
  /** `obter_avisos_spawn`: categorias do Spawn Notification, ligadas ou não, e a cor do rótulo. */
  obterAvisosSpawn(): Promise<CategoriaAviso[]>
  /** `salvar_avisos_spawn` (A): liga, desliga e troca cores; vale no próximo início. */
  salvarAvisosSpawn(categorias: CategoriaAviso[]): Promise<string>
  /** `acesso_amigos`: IPs, portas 25565 e 8100 testadas pela Radmin e a mensagem pronta. */
  acessoAmigos(): Promise<AcessoAmigos>
  /** `salvar_mensagem_amigos` (A): título (1 linha) e recado (opcional) da mensagem. */
  salvarMensagemAmigos(titulo: string, recado: string): Promise<TextosAmigos>
  /** `alternar_pacote` (A): liga ou desliga movendo o arquivo; só com o servidor desligado. */
  alternarPacote(tipo: TipoPacote, arquivo: string, ligar: boolean): Promise<void>
  /**
   * `adicionar_mod` (A): confere o `.jar` solto na janela. Sem `sha256Confirmado`, nunca grava:
   * devolve nome, tamanho, SHA-256 e conflitos para pedir confirmação. Com o SHA-256 que a pessoa
   * viu, copia para `mods` (substituindo os conflitos), se o arquivo não mudou desde a conferência.
   */
  adicionarMod(caminho: string, sha256Confirmado: string | null): Promise<ResultadoNovoMod>
  buscarLedger(filtro: FiltroLedger, horas: number, acoes: AcaoLedger[]): Promise<ResultadoLedger>
  /** `salvar_game_rules` (A): só regras do datapack, com valor do mesmo tipo; roda `reload` se ligado. */
  salvarGameRules(mudancas: Record<string, ValorGameRule>): Promise<ResultadoGameRules>
  /** `validar_comando`: normaliza um comando de console (sem barra, sem quebra de linha). */
  validarComando(comando: string): Promise<string>
  /** `interpretar_linha_log`: reconhece entrada, saída, servidor pronto ou parando. */
  interpretarLinhaLog(linha: string): Promise<EventoLog | null>
  /** `obter_config`: lê a configuração do painel (na primeira abertura, detecta pasta e Java). */
  obterConfig(): Promise<ConfigPainel>
  /** `salvar_config`: valida no Rust e grava a configuração; devolve o que foi gravado. */
  salvarConfig(config: ConfigPainel): Promise<ConfigPainel>
  /** `testar_config`: confere a pasta (com o .jar do servidor) e se o Java responde 21. */
  testarConfig(config: ConfigPainel): Promise<ResultadoTesteConfig>
  /** `limites_memoria`: RAM do PC e o Xmx aceito (2 GB até a RAM − 2 GB, no máximo 16 GB). */
  limitesMemoria(): Promise<LimitesMemoria>
  /** `niveis_acoes`: nível (V, O ou A) de cada comando, para mostrar nas ações. */
  niveisAcoes(): Promise<Record<string, Nivel>>
  /** `iniciar_servidor`: inicia o Java com a configuração salva (argumentos nunca vêm do front). */
  iniciarServidor(): Promise<void>
  /** `parar_servidor`: envia `stop` e espera até 60 s; `false` se não parou a tempo. */
  pararServidor(): Promise<boolean>
  /** `forcar_parada`: mata o processo; o Rust recusa sem `confirmado`. */
  forcarParada(confirmado: boolean): Promise<void>
  /** `estado_servidor`: estado atual e tempo ligado. */
  estadoServidor(): Promise<StatusServidor>
  /** `linhas_recentes`: últimas linhas do console já classificadas (1 a 5000). */
  linhasRecentes(limite: number): Promise<LinhaLog[]>
  /**
   * `enviar_comando`: console livre. O Rust normaliza e envia pela entrada do processo (servidor
   * iniciado pelo painel) ou pelo RCON em 127.0.0.1; devolve a resposta em texto.
   */
  enviarComando(comando: string): Promise<string>
  /** `listar_historico`: últimas ações do painel (O e A), da mais nova para a mais antiga (1 a 1000). */
  listarHistorico(limite: number): Promise<Acao[]>
  /** `enderecos_rede`: IP da Radmin e IP local do PC. */
  enderecosRede(): Promise<EnderecosRede>
  /** `resumo_inicio`: versões, memória, disco e backups para a tela Início. */
  resumoInicio(): Promise<ResumoInicio>
  /** `catalogo`: ids de itens, biomas ou estruturas (Minecraft, mods e datapacks), em ordem. */
  catalogo(tipo: TipoCatalogo): Promise<string[]>
  /**
   * `jogadores_online`: quem está online (log, `list` ao ligar, dimensão e ping a cada 30 s),
   * com as vagas e o pico do dia. Mudanças chegam pelo evento `jogadores://mudou`.
   */
  jogadoresOnline(): Promise<ResumoOnline>
  /**
   * `historico_sessoes`: minutos jogados nesta semana (de segunda 00:00) por jogador, do maior
   * para o menor, com as entradas e saídas gravadas pelo painel e os logs antigos.
   */
  historicoSessoes(): Promise<ResumoSessoes[]>
  /** `sessoes_jogador`: entradas e saídas de um jogador nesta semana (nome validado no Rust). */
  sessoesJogador(jogador: string): Promise<SessaoDoDia[]>
  /** `listas_jogadores`: whitelist, OPs e banidos lidos dos arquivos do servidor. */
  listasJogadores(): Promise<ListasJogadores>
  /** `acao_jogador` (A): muda por comando do servidor, com nome e motivo validados no Rust. */
  acaoJogador(acao: AcaoJogador, jogador: string, motivo?: string): Promise<string>
  /** `definir_whitelist` (A): liga ou desliga; desligado, grava `white-list` no server.properties. */
  definirWhitelist(ligada: boolean): Promise<string>
  /** `previa_teleporte`: comando que o modal Teleportar mostra. */
  previaTeleporte(jogador: string, destino: DestinoTeleporte): Promise<PreviaComando>
  /** `teleportar` (A): envia o mesmo comando da prévia. */
  teleportar(jogador: string, destino: DestinoTeleporte): Promise<string>
  /** `previa_dar_item`: comando, pilha e espaços que o modal Dar item mostra. */
  previaDarItem(jogador: string, item: string, quantidade: number): Promise<PreviaComando>
  /** `dar_item` (A): dá um item do catálogo (1 a 2304). */
  darItem(jogador: string, item: string, quantidade: number): Promise<string>
  /** `definir_modo_jogo` (A): manda `gamemode` para um jogador online. */
  definirModoJogo(jogador: string, modo: ModoJogo): Promise<string>
  /** `metricas_atuais`: última coleta (a cada 5 s), ou `null` sem servidor Online pelo painel. */
  metricasAtuais(): Promise<PontoMetricas | null>
  /** `serie_metricas`: pontos do período (até 720) e os marcadores de eventos. */
  serieMetricas(periodo: PeriodoMetricas): Promise<SerieMetricas>
  /** `gerar_relatorio_spark` (O): inicia um perfil de 30 s; o link chega depois. */
  gerarRelatorioSpark(): Promise<EstadoRelatorioSpark>
  /** `estado_relatorio_spark`: em andamento, pronto (com o link do spark.lucko.me) ou erro. */
  estadoRelatorioSpark(): Promise<EstadoRelatorioSpark>
  /** `abrir_relatorio_spark`: abre no navegador o link do relatório pronto (o link fica no Rust). */
  abrirRelatorioSpark(): Promise<void>
  /** `listar_backups`: backups do Textile Backup, do mais novo para o mais antigo. */
  listarBackups(): Promise<Backup[]>
  /** `espaco_backups`: disco livre e total, espaço dos backups e o aviso abaixo de 10 GB. */
  espacoBackups(): Promise<EspacoBackups>
  /** `fazer_backup` (O): `backup start [comentário]`; o fim chega por `estadoBackup`. */
  fazerBackup(comentario?: string): Promise<EstadoBackup>
  /** `estado_backup`: em andamento, concluído ou erro. */
  estadoBackup(): Promise<EstadoBackup>
  /** `apagar_backup` (A): apaga um arquivo da pasta de backups. */
  apagarBackup(arquivo: string): Promise<void>
  /** `abrir_pasta_backups`: abre a pasta de backups no Explorador. */
  abrirPastaBackups(): Promise<void>
  /** `obter_config_textile`: intervalo, quantos manter, backup ao desligar e pular sem jogadores. */
  obterConfigTextile(): Promise<ConfigTextile>
  /** `salvar_config_textile` (A): grava com cópia antes; devolve o aviso de que vale no próximo início. */
  salvarConfigTextile(config: ConfigTextile): Promise<string>
  /** `restaurar_backup` (A): só com o servidor desligado; progresso em `backup://restauracao`. */
  restaurarBackup(arquivo: string): Promise<ResultadoRestauracao>
  /**
   * `resetar_mundo` (A): `confirmacao` é o nome do mundo digitado; só com o servidor desligado.
   * O mundo é renomeado para `<mundo>_antigo_<data>`, nunca apagado.
   */
  resetarMundo(confirmacao: string, seed: NovaSeed): Promise<ResultadoReset>
  /** Troca o título da janela nativa do app. */
  definirTituloJanela(titulo: string): Promise<void>
  /** Assina um evento emitido pelo backend. */
  ouvir<N extends NomeEvento>(evento: N, aoReceber: (dados: Eventos[N]) => void): Promise<Cancelar>
}
