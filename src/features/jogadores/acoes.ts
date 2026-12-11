import type { AcaoJogador, DestinoTeleporte, PreviaComando } from '@/shared/api'

/** O que os modais de ação pedem ao backend (a `Pagina` liga ao adaptador). */
export interface AcoesJogador {
  previaTeleporte(jogador: string, destino: DestinoTeleporte): Promise<PreviaComando>
  teleportar(jogador: string, destino: DestinoTeleporte): Promise<string>
  previaDarItem(jogador: string, item: string, quantidade: number): Promise<PreviaComando>
  darItem(jogador: string, item: string, quantidade: number): Promise<string>
  /** Ids dos itens do catálogo, para o Autocomplete. */
  itens(): Promise<readonly string[]>
  /** Kick e Ban, com o motivo opcional (validado de novo no Rust). */
  acaoJogador(
    acao: Extract<AcaoJogador, 'kick' | 'ban'>,
    jogador: string,
    motivo?: string,
  ): Promise<string>
}
