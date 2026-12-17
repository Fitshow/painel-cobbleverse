import type { Jogador, ListasJogadores } from '@/shared/api'

export type ListaEditavel = 'whitelist' | 'ops' | 'banidos'
export type AcaoNaLinha = 'teleportar' | 'dar_item' | 'kick' | 'ban'

/** Tempo jogado por jogador (vem do histórico de sessões, #42). */
export interface ResumoSessoes {
  nome: string
  /** Minutos jogados nesta semana. */
  minutosSemana: number
}

/** Tudo que a tela Jogadores mostra. Vem do backend na #46; por enquanto, de `exemplo.ts`. */
export interface DadosJogadores {
  online: Jogador[]
  listas: ListasJogadores
  whitelistLigada: boolean
  historico: ResumoSessoes[]
}
