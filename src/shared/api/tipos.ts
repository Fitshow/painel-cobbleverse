/** Tipos compartilhados entre a interface e o backend (espelham as structs `serde` do Rust). */

export type EstadoServidor = 'desligado' | 'iniciando' | 'online' | 'parando' | 'travou'

/** Resumo da tela Início (`comandos::inicio::ResumoInicio` no Rust). Tamanhos em bytes. */
export interface ResumoInicio {
  versoes: { cobbleverse: string | null; minecraft: string | null; fabric: string | null }
  /** Versão principal do Java configurado (ex.: 21). */
  java: number | null
  memoriaUsadaBytes: number | null
  memoriaMaximaBytes: number
  discoLivreBytes: number | null
  discoTotalBytes: number | null
  backupsBytes: number
  ultimoBackup: { nome: string; quando: string; bytes: number; origem: OrigemBackup } | null
}

/** Whitelist, OPs e banidos (`servidor::listas::Listas` no Rust), só leitura. */
export interface ListasJogadores {
  whitelist: { nome: string; uuid: string }[]
  ops: { nome: string; uuid: string }[]
  banidos: { nome: string; motivo: string | null; desde: string | null }[]
}

/** Ações sobre um jogador (`acao_jogador` no Rust). */
export type AcaoJogador =
  'whitelist_adicionar' | 'whitelist_remover' | 'op' | 'deop' | 'kick' | 'ban' | 'pardon'

/** Modo de jogo do `gamemode` (`comandos::teleporte_itens::Modo` no Rust). */
export type ModoJogo = 'aventura' | 'criativo' | 'sobrevivencia' | 'espectador'

/** Destino do teleporte (`comandos::teleporte_itens::Destino` no Rust). */
export type DestinoTeleporte =
  { tipo: 'jogador'; nome: string } | { tipo: 'coordenadas'; x: number; y: number; z: number }

/** O que os modais Teleportar e Dar item mostram antes de enviar. */
export interface PreviaComando {
  /** Comando exato que será enviado. */
  comando: string
  pilha: number | null
  espacos: number | null
  /** Mais espaços que o inventário tem: o que sobrar cai no chão. */
  passaDoInventario: boolean
}

/** Uma coleta de métricas (`servidor::metricas::Ponto` no Rust). */
export interface PontoMetricas {
  /** Segundos desde 1970 (UTC). */
  instante: number
  tps: number | null
  mspt: number | null
  memoriaBytes: number | null
  /** % de um núcleo, somado (pode passar de 100). */
  cpu: number | null
}

export interface MarcadorMetricas {
  instante: number
  tipo: 'reinicio' | 'backup' | 'entrada'
  detalhe: string | null
}

export type PeriodoMetricas = '1h' | '6h' | '24h'

export interface SerieMetricas {
  pontos: PontoMetricas[]
  marcadores: MarcadorMetricas[]
}

/** Relatório do Spark (`servidor::spark::EstadoRelatorio` no Rust). */
export type EstadoRelatorioSpark =
  | { estado: 'ocioso' }
  /** `desde`: instante (s) em que o perfil começou; `segundos`: duração do perfil. */
  | { estado: 'emAndamento'; desde: number; segundos: number }
  | { estado: 'pronto'; link: string; em: number }
  | { estado: 'erro'; mensagem: string }

/** Tipos de id do catálogo do autocompletar (`servidor::catalogo::TipoCatalogo` no Rust). */
export type TipoCatalogo = 'item' | 'bioma' | 'estrutura'

/** Endereços do PC (`servidor::rede::EnderecosRede` no Rust). */
export interface EnderecosRede {
  /** IP da Radmin (26.x.x.x), se o adaptador estiver ligado. */
  radmin: string | null
  /** IP do PC na rede local. */
  local: string | null
}

/** Estado e tempo ligado (`comandos::servidor::StatusServidor` no Rust). */
export interface StatusServidor {
  estado: EstadoServidor
  /** Segundos desde que ficou Online; `null` fora do Online/Parando. */
  segundosLigado: number | null
}

/** Nível da ação: Ver, Operar ou Administrar (RNF-06). */
export type Nivel = 'V' | 'O' | 'A'

export type Dimensao = 'Overworld' | 'Nether' | 'End'

export interface Jogador {
  nome: string
  /** Minutos desde que entrou. */
  sessaoMin: number
  dimensao: Dimensao | null
  bioma: string | null
  time: { quantidade: number; destaque: string | null } | null
  pingMs: number | null
}

/** Jogadores online com as vagas e o pico do dia (`comandos::jogadores_online::ResumoOnline`). */
export interface ResumoOnline {
  jogadores: Jogador[]
  /** Vagas do servidor, pelo último `list`; `null` antes do primeiro. */
  maximo: number | null
  picoHoje: number
}

/** Minutos jogados nesta semana (`servidor::sessoes::ResumoSessoes`). */
export interface ResumoSessoes {
  nome: string
  minutosSemana: number
}

/** Uma sessão de um jogador nesta semana (`servidor::sessoes::SessaoDoDia`). */
export interface SessaoDoDia {
  /** Dia local da entrada, `AAAA-MM-DD`. */
  dia: string
  /** Segundos desde 1970; uma sessão que começou antes da semana conta a partir da segunda. */
  entrada: number
  /** `null`: ainda online. */
  saida: number | null
  minutos: number
}

export type OrigemBackup = 'automatico' | 'manual' | 'antes_reset' | 'ao_desligar'

export interface Backup {
  arquivo: string
  /** Data e hora em ISO 8601. */
  criadoEm: string
  nome: string | null
  origem: OrigemBackup
  tamanhoBytes: number
}

/** Espaço do disco e dos backups (`servidor::backups::EspacoBackups` no Rust). */
export interface EspacoBackups {
  livreBytes: number | null
  totalBytes: number | null
  usadoBytes: number
  /** Menos de 10 GB livres. */
  poucoEspaco: boolean
}

/** Backup pedido pelo painel (`servidor::backups::EstadoBackup` no Rust). */
export type EstadoBackup =
  | { estado: 'ocioso' }
  | { estado: 'emAndamento'; desde: number }
  | { estado: 'concluido'; em: number }
  | { estado: 'erro'; mensagem: string }

/** Configuração do Textile Backup (`servidor::textile::ConfigTextile` no Rust). */
export interface ConfigTextile {
  /** Segundos entre backups: 1, 2, 3, 4, 5, 6 ou 12 horas, ou um dia. */
  intervaloS: number
  manter: number
  backupAoDesligar: boolean
  pularSemJogadores: boolean
}

/** Progresso da restauração (`servidor::restaurar::Progresso` no Rust), evento `backup://restauracao`. */
export interface ProgressoRestauracao {
  feitoBytes: number
  totalBytes: number
}

/** Seed do mundo novo no reset: manter a atual, sortear ou usar a digitada. */
export type NovaSeed =
  { tipo: 'manter' } | { tipo: 'aleatoria' } | { tipo: 'definir'; valor: string }

/** Resultado do reset: pasta onde ficou o mundo antigo e se o Legendary Monuments foi guardado. */
export interface ResultadoReset {
  mundoAntigo: string
  monumentosGuardados: boolean
}

/** Resultado da restauração: pasta onde ficou o mundo anterior. */
export interface ResultadoRestauracao {
  mundoAnterior: string | null
}

/** Resultado de `salvar_propriedades`: o que mudou e o que só vale depois de reiniciar. */
export interface ResultadoPropriedades {
  alteradas: string[]
  precisaReiniciar: string[]
}

/** Valor de uma game rule: booleano ou número (`servidor::regras::ValorRegra` no Rust). */
export type ValorGameRule = boolean | number

/** Uma game rule do datapack Servidor-Regras. */
export interface GameRule {
  nome: string
  valor: ValorGameRule
}

/** Resultado de `salvar_game_rules`: o que mudou e se o servidor recarregou os datapacks. */
export interface ResultadoGameRules {
  alteradas: string[]
  recarregado: boolean
}

/** Centro da pré-geração do Chunky (`servidor::chunky::Centro` no Rust). */
export type CentroChunky =
  | { tipo: 'spawn' }
  | { tipo: 'jogador'; nome: string }
  | { tipo: 'coordenadas'; x: number; z: number }

export type AcaoChunky = 'pausar' | 'continuar' | 'cancelar'

export type SituacaoChunky = 'ocioso' | 'rodando' | 'pausado' | 'concluido' | 'cancelado'

/** Progresso do Chunky lido do log. */
export interface ProgressoChunky {
  situacao: SituacaoChunky
  dimensao: string | null
  chunks: number
  porcentagem: number
  /** Chunks por segundo. */
  velocidade: number | null
  /** Tempo restante como o Chunky escreve (`1:23:45`). */
  restante: string | null
}

/** Status do BlueMap (`servidor::bluemap::StatusBlueMap` no Rust). */
export interface StatusBlueMap {
  /** O `.jar` do BlueMap está ligado em `mods`. Desligado, nada é consultado. */
  instalado: boolean
  respondendo: boolean
  mapas: string[]
  renderizacao: 'renderizando' | 'parado' | 'desconhecido'
  tarefas: number | null
  enderecoLocal: string
  enderecoAmigos: string | null
}

export type TipoLocalizar = 'bioma' | 'estrutura'

/** De onde procurar: spawn ou um jogador online. */
export type OrigemLocalizar = { tipo: 'spawn' } | { tipo: 'jogador'; nome: string }

/** Resultado do `locate` (`servidor::localizar::ResultadoLocalizar` no Rust). */
export interface ResultadoLocalizar {
  achou: boolean
  x: number | null
  /** `null` quando o Minecraft responde `~` (estruturas). */
  y: number | null
  z: number | null
  distancia: number | null
  comando: string
}

/** Onde ou quem procurar no Ledger. */
export type FiltroLedger =
  | { tipo: 'area'; x: number; y: number; z: number; raio: number }
  | { tipo: 'jogador'; nome: string }

export type AcaoLedger = 'quebrouBloco' | 'colocouBloco' | 'tirouItem' | 'posItem' | 'matouEntidade'

/** Comando enviado e as linhas da resposta do Ledger, como texto. */
export interface ResultadoLedger {
  comando: string
  linhas: string[]
}

export type TipoPacote = 'mod' | 'datapack'

/** Um mod ou datapack (`servidor::mods::Pacote` no Rust). */
export interface Pacote {
  tipo: TipoPacote
  arquivo: string
  nome: string
  versao: string | null
  /** `cobbleverse`: estava no modpack; `servidor`: posto depois. */
  origem: 'cobbleverse' | 'servidor'
  ligado: boolean
  /** Os jogadores também precisam ter este mod. */
  clienteTambem: boolean
}

/** O que o `.jar` arrastado diz de si (`servidor::novo_mod::ModNovo`). */
export interface ModNovo {
  id: string
  nome: string
  versao: string
  /** Nome saneado com que o arquivo vai para `mods`. */
  arquivo: string
  /** Tamanho do `.jar` em bytes. */
  tamanho: number
  /** SHA-256 do `.jar` em hexadecimal minúsculo, para comparar com a página do mod. */
  sha256: string
}

/** Conflito com um mod já instalado (`servidor::novo_mod::Conflito`). */
export type ConflitoMod =
  | { tipo: 'mesmoId'; arquivo: string; versao: string | null }
  | { tipo: 'mesmoNome'; arquivo: string }

/** Resultado de `adicionar_mod`: sem confirmação, `gravado` é `false`. */
export interface ResultadoNovoMod {
  novo: ModNovo
  conflitos: ConflitoMod[]
  gravado: boolean
}

/** Uma porta testada pelo IP da Radmin. */
export interface TestePorta {
  ip: string
  porta: number
  aberta: boolean
}

/** Título e recado da mensagem para os amigos, escritos pelo usuário. */
export interface TextosAmigos {
  titulo: string
  /** Texto no fim da mensagem; vazio quando não há. */
  recado: string
}

/** IPs, portas testadas e a mensagem para os amigos (`comandos::amigos::AcessoAmigos`). */
export interface AcessoAmigos {
  enderecos: EnderecosRede
  portas: TestePorta[]
  /** Porta do jogo do `server.properties` (25565 quando não há). */
  portaJogo: number
  /** Meio da mensagem, montado na hora com o IP, o COBBLEVERSE e os mods a mais. */
  detalhes: string
  textos: TextosAmigos
}

export type TipoLinha = 'info' | 'warn' | 'error' | 'chat' | 'entrada' | 'saida' | 'spawn'

export interface LinhaLog {
  /** HH:MM:SS, como no log do servidor. */
  hora: string
  tipo: TipoLinha
  texto: string
}

export interface Acao {
  quando: string
  acao: string
  nivel: Nivel
  resultado: 'sucesso' | 'erro'
  detalhe: string | null
}

export type Propriedades = Record<string, string>

/** Configuração do painel (`servidor::config::Config` no Rust), gravada em `config.json`. */
export interface ConfigPainel {
  versao: number
  pastaServidor: string
  /** Caminho do `java.exe` do Java 21. */
  java: string
  xmsMb: number
  xmxMb: number
  portaRcon: number
}

/** Limites da memória do servidor neste PC (`servidor::config::LimitesMemoria` no Rust). */
export interface LimitesMemoria {
  ramTotalMb: number
  minimoMb: number
  maximoMb: number
}

/** Resultado de `testar_config` (`servidor::config::ResultadoTeste` no Rust). */
export interface ResultadoTesteConfig {
  pastaOk: boolean
  jarServidor: string | null
  versaoJava: number | null
  /** Problemas encontrados, em português; vazio quando está tudo certo. */
  problemas: string[]
}

/** Evento reconhecido numa linha do console (`servidor::log::Evento` no Rust). */
export type EventoLog =
  | { tipo: 'entrou'; jogador: string }
  | { tipo: 'saiu'; jogador: string }
  | { tipo: 'pronto' }
  | { tipo: 'parando' }

/** Eventos enviados pelo backend com `emit`, por nome. */
export interface Eventos {
  'servidor://estado': EstadoServidor
  'log://linhas': LinhaLog[]
  'jogadores://mudou': Jogador[]
  'backup://restauracao': ProgressoRestauracao
  /** Arquivos soltos na janela (evento do próprio Tauri): só os caminhos. */
  'tauri://drag-drop': ArquivosSoltos
  /** X da janela pela primeira vez: perguntar se fica na bandeja ou sai. */
  'painel://fechar': null
  /** Sair com o servidor ligado: perguntar se deve pará-lo. */
  'painel://sair': null
  /** "Parar servidor" na bandeja: abrir a confirmação de Parar. */
  'painel://parar': null
  /** Erro de uma ação da bandeja, já em português. */
  'painel://erro': string
}

/** Resposta do X da janela: esconder na bandeja ou sair do painel. */
export type EscolhaFechar = 'bandeja' | 'sair'

/** Caminhos dos arquivos soltos na janela. */
export interface ArquivosSoltos {
  paths: string[]
}

export type NomeEvento = keyof Eventos

/** O que uma tarefa agendada faz (`servidor::agenda::TipoTarefa`). */
export type TipoTarefa =
  | { tipo: 'reiniciar' }
  | { tipo: 'backup' }
  | { tipo: 'mensagem'; texto: string }
  | { tipo: 'comando'; comando: string }

/** Dias em que a tarefa roda; em `escolhidos`, 0 = domingo … 6 = sábado. */
export type DiasTarefa =
  | { modo: 'todos' }
  | { modo: 'uteis' }
  | { modo: 'fimDeSemana' }
  | { modo: 'escolhidos'; dias: number[] }

/** Tarefa agendada. `id` 0 cria uma nova. */
export type Tarefa = TipoTarefa & {
  id: number
  nome: string
  hora: number
  minuto: number
  dias: DiasTarefa
  /** Avisa no chat 5 e 1 min antes. */
  avisar: boolean
  pularComJogadores: boolean
  ativa: boolean
}

/** Tarefa com a próxima execução (horário local `AAAA-MM-DDTHH:MM`; nada se pausada). */
export type TarefaNaTela = Tarefa & { proxima: string | null }

export type ResultadoExecucao = 'concluida' | 'pulada' | 'erro'

/** Uma execução do agendador. */
export interface ExecucaoTarefa {
  /** Horário local `AAAA-MM-DDTHH:MM`. */
  quando: string
  tarefa: number
  nome: string
  resultado: ResultadoExecucao
  detalhe: string
}

/** Quais avisos vão para o Discord. */
export interface AvisosDiscord {
  ligou: boolean
  desligou: boolean
  travou: boolean
  backupConcluido: boolean
  backupFalhou: boolean
}

/** Aviso cujo texto pode ser mudado. */
export type TipoAviso = keyof AvisosDiscord

/** Situação do webhook do Discord. A URL nunca volta do backend. */
export interface StatusDiscord {
  configurado: boolean
  avisos: AvisosDiscord
  /** Texto de cada aviso: o do usuário ou o padrão. */
  textos: Record<TipoAviso, string>
  /** Avisos com texto do usuário. */
  editados: TipoAviso[]
}

/** O que fazer quando o servidor trava (`servidor::vigia::ConfigVigia`). */
export interface ConfigVigia {
  /** Reiniciar sozinho depois de um travamento. */
  reiniciar: boolean
  /** De 1 a 10 reinícios automáticos por hora; depois o painel desiste e avisa. */
  maximoPorHora: number
}

/** Chance de captura do chefe de raid de uma estrela (`servidor::raids::ChanceRaid`). */
export interface ChanceRaid {
  /** De 1 a 7. */
  estrelas: number
  /** De 0 a 100. */
  porcentagem: number
}

/** Categoria do aviso de spawn (`servidor::avisos_spawn::CategoriaAviso`). */
export interface CategoriaAviso {
  /** shiny, legendary, mythical, ultra_beast, paradox, pseudo, alpha ou ultra_rare. */
  id: string
  ligada: boolean
  /** Código de cor do Minecraft (`0`–`f`); `null` no Shiny (arco-íris fixo) e sem rótulo. */
  cor: string | null
}
