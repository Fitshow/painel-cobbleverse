import type { Acao, EstadoServidor, Jogador, OrigemBackup } from '@/shared/api'

/** Tudo que a tela Início mostra, montado em `dados.ts` a partir do backend. */
export interface DadosInicio {
  estado: EstadoServidor
  /** Linha do cabeçalho, já montada com as versões. */
  versoes: string
  jogadores: Jogador[]
  maximoJogadores: number
  /** Mais jogadores ao mesmo tempo hoje; `null` sem dados. */
  picoHoje: number | null
  tps: number | null
  msptMs: number | null
  memoria: { usadaBytes: number; maximaBytes: number } | null
  disco: { livreBytes: number; backupsBytes: number } | null
  ultimoBackup: { quando: string; origem: OrigemBackup; tamanhoBytes: number } | null
  agendamentos: { nome: string; daquiA: string }[]
  historico: Acao[]
}
