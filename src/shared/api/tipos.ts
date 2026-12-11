/** Tipos compartilhados entre a interface e o backend (espelham as structs `serde` do Rust). */

export type EstadoServidor = 'desligado' | 'iniciando' | 'online' | 'parando' | 'travou'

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

export type OrigemBackup = 'automatico' | 'manual' | 'antes_reset'

export interface Backup {
  arquivo: string
  /** Data e hora em ISO 8601. */
  criadoEm: string
  nome: string | null
  origem: OrigemBackup
  tamanhoBytes: number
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
}

export type NomeEvento = keyof Eventos
