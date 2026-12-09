export type Raridade = 'shiny' | 'lendario' | 'mitico' | 'pseudo' | 'ultra' | 'paradoxo'

/** Rótulos iguais aos avisos de spawn no chat do jogo. */
export const ROTULO_RARIDADE: Record<Raridade, string> = {
  shiny: 'Shiny',
  lendario: 'Lendário',
  mitico: 'Mítico',
  pseudo: 'Pseudo-lendário',
  ultra: 'Ultracriatura',
  paradoxo: 'Paradoxo',
}
