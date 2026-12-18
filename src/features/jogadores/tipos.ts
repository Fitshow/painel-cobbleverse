import type { EstadoServidor, Jogador, ListasJogadores, ResumoSessoes } from '@/shared/api'

export type { ResumoSessoes }

export type ListaEditavel = 'whitelist' | 'ops' | 'banidos'
export type AcaoNaLinha = 'teleportar' | 'dar_item' | 'kick' | 'ban'

/** Tudo que a tela Jogadores mostra, lido do backend em `useJogadores`. */
export interface DadosJogadores {
  estado: EstadoServidor
  online: Jogador[]
  listas: ListasJogadores
  whitelistLigada: boolean
  /** Minutos desta semana; quem está na whitelist sem jogar aparece com 0. */
  historico: ResumoSessoes[]
}
