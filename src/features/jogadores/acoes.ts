import type { DestinoTeleporte, PreviaComando } from '@/shared/api'

/** O que os modais Teleportar e Dar item pedem ao backend (a `Pagina` liga ao adaptador). */
export interface AcoesJogador {
  previaTeleporte(jogador: string, destino: DestinoTeleporte): Promise<PreviaComando>
  teleportar(jogador: string, destino: DestinoTeleporte): Promise<string>
  previaDarItem(jogador: string, item: string, quantidade: number): Promise<PreviaComando>
  darItem(jogador: string, item: string, quantidade: number): Promise<string>
  /** Ids dos itens do catálogo, para o Autocomplete. */
  itens(): Promise<readonly string[]>
}
