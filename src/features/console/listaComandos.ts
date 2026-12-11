/** Categorias da tabela Comandos úteis, na ordem dos botões. */
export const CATEGORIAS = [
  'Servidor',
  'Jogadores',
  'Itens e teleporte',
  'Mundo',
  'Cobblemon',
  'Mods',
] as const

export type Categoria = (typeof CATEGORIAS)[number]

export interface ComandoUtil {
  categoria: Categoria
  /** Sem a barra. `<obrigatório>`, `[opcional]`, `a|b` = escolha um. */
  comando: string
  descricao: string
}

export const COMANDOS_UTEIS: readonly ComandoUtil[] = [
  { categoria: 'Servidor', comando: 'save-all', descricao: 'Salva o mundo agora.' },
  { categoria: 'Servidor', comando: 'list', descricao: 'Mostra quem está online.' },
  {
    categoria: 'Servidor',
    comando: 'say <mensagem>',
    descricao: 'Manda uma mensagem para todos no chat.',
  },
  {
    categoria: 'Servidor',
    comando: 'reload',
    descricao: 'Recarrega datapacks e game rules sem reiniciar.',
  },
  {
    categoria: 'Servidor',
    comando: 'stop',
    descricao: 'Salva e desliga o servidor do jeito certo.',
  },
  {
    categoria: 'Jogadores',
    comando: 'whitelist add <jogador>',
    descricao: 'Libera um jogador para entrar.',
  },
  {
    categoria: 'Jogadores',
    comando: 'whitelist remove <jogador>',
    descricao: 'Tira um jogador da whitelist.',
  },
  {
    categoria: 'Jogadores',
    comando: 'kick <jogador> [motivo]',
    descricao: 'Expulsa o jogador; ele pode voltar.',
  },
  { categoria: 'Jogadores', comando: 'ban <jogador> [motivo]', descricao: 'Bane o jogador.' },
  { categoria: 'Jogadores', comando: 'pardon <jogador>', descricao: 'Remove o banimento.' },
  {
    categoria: 'Jogadores',
    comando: 'op <jogador>',
    descricao: 'Dá permissão de administrador no jogo.',
  },
  {
    categoria: 'Jogadores',
    comando: 'deop <jogador>',
    descricao: 'Tira a permissão de administrador.',
  },
  {
    categoria: 'Itens e teleporte',
    comando: 'give <jogador> <item> [quantidade]',
    descricao: 'Dá um item. Ex.: minecraft:shears.',
  },
  {
    categoria: 'Itens e teleporte',
    comando: 'tp <jogador> <destino>',
    descricao: 'Teleporta um jogador até outro.',
  },
  {
    categoria: 'Itens e teleporte',
    comando: 'tp <jogador> <x> <y> <z>',
    descricao: 'Teleporta um jogador para coordenadas.',
  },
  {
    categoria: 'Itens e teleporte',
    comando: 'gamemode survival|creative|adventure|spectator <jogador>',
    descricao: 'Troca o modo de jogo de um jogador.',
  },
  { categoria: 'Mundo', comando: 'time set day|night', descricao: 'Muda para dia ou noite.' },
  { categoria: 'Mundo', comando: 'weather clear|rain|thunder', descricao: 'Muda o clima.' },
  {
    categoria: 'Mundo',
    comando: 'gamerule <regra> [valor]',
    descricao: 'Mostra ou muda uma regra (volta ao padrão do datapack no reinício).',
  },
  {
    categoria: 'Mundo',
    comando: 'execute at <jogador> run locate biome <bioma>',
    descricao: 'Acha o bioma mais perto do jogador.',
  },
  {
    categoria: 'Mundo',
    comando: 'locate structure <estrutura>',
    descricao: 'Acha a estrutura mais perto do spawn.',
  },
  {
    categoria: 'Cobblemon',
    comando: 'pokegiveother <jogador> <pokémon> [propriedades]',
    descricao: 'Dá um Pokémon. Ex.: shiny level=50.',
  },
  {
    categoria: 'Cobblemon',
    comando: 'execute at <jogador> run spawnpokemon <pokémon>',
    descricao: 'Faz um Pokémon selvagem aparecer ao lado do jogador.',
  },
  { categoria: 'Cobblemon', comando: 'pokeheal <jogador>', descricao: 'Cura o time do jogador.' },
  {
    categoria: 'Mods',
    comando: 'backup start [comentário]',
    descricao: 'Faz um backup agora (Textile Backup).',
  },
  { categoria: 'Mods', comando: 'backup list', descricao: 'Lista os backups salvos.' },
  {
    categoria: 'Mods',
    comando: 'chunky radius <blocos>',
    descricao: 'Define o raio da pré-geração.',
  },
  { categoria: 'Mods', comando: 'chunky start', descricao: 'Começa a pré-gerar o mapa.' },
  { categoria: 'Mods', comando: 'spark tps', descricao: 'Mostra TPS e MSPT.' },
  { categoria: 'Mods', comando: 'spark health', descricao: 'Resumo de memória, CPU e disco.' },
  { categoria: 'Mods', comando: 'bluemap reload', descricao: 'Recarrega o BlueMap.' },
]

export type FiltroCategoria = 'Todos' | Categoria

export function filtrarComandos(categoria: FiltroCategoria): ComandoUtil[] {
  return COMANDOS_UTEIS.filter((c) => categoria === 'Todos' || c.categoria === categoria)
}

/** Marcadores `<…>` e `[…]` abertos e fechados na ordem certa, sem aninhar. */
export function marcadoresFechados(comando: string): boolean {
  let aberto: '<' | '[' | null = null
  for (const c of comando) {
    if (c === '<' || c === '[') {
      if (aberto) return false
      aberto = c
    } else if (c === '>' || c === ']') {
      if (aberto !== (c === '>' ? '<' : '[')) return false
      aberto = null
    }
  }
  return aberto === null
}
