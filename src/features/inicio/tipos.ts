import type { Acao, Jogador, OrigemBackup } from '@/shared/api'

/** Tudo que a tela Início mostra. Vem do backend na #35; por enquanto, de `exemplo.ts`. */
export interface DadosInicio {
  /** Linha do cabeçalho, já montada com as versões. */
  versoes: string
  jogadores: Jogador[]
  maximoJogadores: number
  pico: { quantidade: number; hora: string } | null
  tps: number | null
  msptMs: number | null
  memoria: { usadaBytes: number; maximaBytes: number } | null
  disco: { livreBytes: number; backupsBytes: number } | null
  ultimoBackup: { quando: string; origem: OrigemBackup; tamanhoBytes: number } | null
  agendamentos: { nome: string; daquiA: string }[]
  historico: Acao[]
}
