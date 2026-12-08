/** Tipos compartilhados entre a interface e o backend (espelham as structs `serde` do Rust). */

export type EstadoServidor = 'desligado' | 'iniciando' | 'online' | 'parando' | 'travou'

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
