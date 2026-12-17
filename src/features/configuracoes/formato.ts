import type {
  CategoriaAviso,
  ChanceRaid,
  ConfigPainel,
  GameRule,
  Propriedades,
  ValorGameRule,
} from '@/shared/api'
import { validarNumero, type OpcaoSelect } from '@/shared/ui'

/** Chaves do server.properties que a tela mostra (as mesmas que o Rust aceita gravar). */
export const CHAVES_PROPRIEDADES = [
  'difficulty',
  'gamemode',
  'pvp',
  'enable-command-block',
  'max-players',
  'view-distance',
  'simulation-distance',
  'motd',
] as const
export type ChavePropriedade = (typeof CHAVES_PROPRIEDADES)[number]

export const ROTULO_PROPRIEDADE: Record<ChavePropriedade, string> = {
  difficulty: 'dificuldade',
  gamemode: 'modo de jogo',
  pvp: 'PvP',
  'enable-command-block': 'blocos de comando',
  'max-players': 'máximo de jogadores',
  'view-distance': 'distância de visão',
  'simulation-distance': 'distância de simulação',
  motd: 'mensagem do servidor',
}

export const DIFICULDADES: OpcaoSelect[] = [
  { valor: 'peaceful', rotulo: 'Pacífico' },
  { valor: 'easy', rotulo: 'Fácil' },
  { valor: 'normal', rotulo: 'Normal' },
  { valor: 'hard', rotulo: 'Difícil' },
]

export const MODOS_DE_JOGO: OpcaoSelect[] = [
  { valor: 'survival', rotulo: 'Sobrevivência' },
  { valor: 'creative', rotulo: 'Criativo' },
  { valor: 'adventure', rotulo: 'Aventura' },
  { valor: 'spectator', rotulo: 'Espectador' },
]

/** Distâncias oferecidas, em chunks (o Rust aceita de 2 a 32). */
const DISTANCIAS = [4, 6, 8, 10, 12, 16, 20, 24, 32]

/** Opções de distância; um valor do arquivo fora da lista também aparece, para não se perder. */
export function opcoesDistancia(atual: string): OpcaoSelect[] {
  const valores = new Set(DISTANCIAS)
  const n = Number(atual)
  if (Number.isInteger(n) && n >= 2 && n <= 32) valores.add(n)
  return [...valores]
    .sort((a, b) => a - b)
    .map((v) => ({ valor: String(v), rotulo: `${v} chunks` }))
}

export const MOTD_MAXIMO = 150
export const JOGADORES = { min: 1, max: 100, passo: 1 }
/** Valores das game rules numéricas (o Rust aceita de 0 a 1.000.000). */
export const REGRA_NUMERO = { min: 0, max: 1_000_000, passo: 1 }
export const RAID = { min: 0, max: 100, passo: 1 }

/** Game rules em português, na ordem da lista (as mais usadas primeiro). */
export const ROTULO_REGRA: Record<string, string> = {
  keepInventory: 'Manter inventário ao morrer',
  doMobSpawning: 'Monstros comuns aparecem',
  doPokemonSpawning: 'Pokémon aparecem',
  doInsomnia: 'Phantoms',
  doPatrolSpawning: 'Patrulhas de saqueadores',
  doWardenSpawning: 'Wardens',
  doTraderSpawning: 'Mercadores ambulantes',
  mobTargetInBattle: 'Mobs atacam durante batalhas',
  'accessories.keepAccessoryInventory': 'Manter acessórios ao morrer',
  battleInvulnerability: 'Invencível durante batalhas',
  disableElytraMovementCheck: 'Sem checagem do voo de élitro',
  disableRaids: 'Sem invasões de saqueadores',
  doImmediateRespawn: 'Renascer na hora',
  doLimitedCrafting: 'Só receitas desbloqueadas',
  doPokemonPredation: 'Pokémon caçam outros',
  drowningDamage: 'Dano por afogamento',
  enderPearlsVanishOnDeath: 'Pérolas do End somem ao morrer',
  fallDamage: 'Dano de queda',
  fireDamage: 'Dano de fogo',
  forgiveDeadPlayers: 'Mobs perdoam quem morreu',
  freezeDamage: 'Dano de congelamento',
  locatorBar: 'Barra de localização',
  maxEntityCramming: 'Máximo de entidades amontoadas',
  mobGriefing: 'Mobs destroem blocos',
  naturalRegeneration: 'Regeneração natural',
  playersNetherPortalCreativeDelay: 'Espera do portal (criativo)',
  playersNetherPortalDefaultDelay: 'Espera do portal do Nether',
  playersSleepingPercentage: '% dormindo para pular a noite',
  spawnRadius: 'Raio do ponto de nascimento',
  spectatorsGenerateChunks: 'Espectadores geram chunks',
  universalAnger: 'Raiva universal',
}

/** Regras na ordem da tela: as conhecidas na ordem dos rótulos, depois as outras por nome. */
export function ordenarRegras<T extends Pick<GameRule, 'nome'>>(regras: readonly T[]): T[] {
  const ordem = Object.keys(ROTULO_REGRA)
  const posicao = (nome: string) => {
    const i = ordem.indexOf(nome)
    return i === -1 ? ordem.length : i
  }
  return [...regras].sort(
    (a, b) => posicao(a.nome) - posicao(b.nome) || a.nome.localeCompare(b.nome),
  )
}

/** Categorias dos avisos de spawn, na ordem da tela. */
export const ROTULO_AVISO: Record<string, string> = {
  shiny: 'Shiny',
  legendary: 'Lendário',
  mythical: 'Mítico',
  pseudo: 'Pseudo-lendário',
  ultra_beast: 'Ultra Bestas',
  paradox: 'Paradoxos',
  alpha: 'Alfa',
  ultra_rare: 'Ultra raro',
}

/** Cores do Minecraft (`§0`–`§f`), com o nome. */
export const CORES_MINECRAFT: { codigo: string; nome: string }[] = [
  { codigo: '0', nome: 'Preto' },
  { codigo: '1', nome: 'Azul-escuro' },
  { codigo: '2', nome: 'Verde-escuro' },
  { codigo: '3', nome: 'Ciano-escuro' },
  { codigo: '4', nome: 'Vermelho-escuro' },
  { codigo: '5', nome: 'Roxo' },
  { codigo: '6', nome: 'Dourado' },
  { codigo: '7', nome: 'Cinza' },
  { codigo: '8', nome: 'Cinza-escuro' },
  { codigo: '9', nome: 'Azul' },
  { codigo: 'a', nome: 'Verde' },
  { codigo: 'b', nome: 'Ciano' },
  { codigo: 'c', nome: 'Vermelho' },
  { codigo: 'd', nome: 'Rosa' },
  { codigo: 'e', nome: 'Amarelo' },
  { codigo: 'f', nome: 'Branco' },
]

export function ordenarAvisos(avisos: readonly CategoriaAviso[]): CategoriaAviso[] {
  const ordem = Object.keys(ROTULO_AVISO)
  const posicao = (id: string) => (ordem.includes(id) ? ordem.indexOf(id) : ordem.length)
  return [...avisos].sort((a, b) => posicao(a.id) - posicao(b.id))
}

/** Tudo o que a tela edita. Números ficam como texto até salvar, para mostrar o erro. */
export interface FormConfig {
  propriedades: Record<ChavePropriedade, string>
  /** `true`/`false` ou o número digitado. */
  regras: Record<string, string>
  xmxMb: number
  java: string
  pasta: string
  /** Porcentagem digitada, por estrelas. */
  raids: Record<number, string>
  avisos: CategoriaAviso[]
}

export interface DadosConfig {
  propriedades: Propriedades
  regras: GameRule[]
  config: ConfigPainel
  raids: ChanceRaid[]
  avisos: CategoriaAviso[]
}

export function formularioDe(dados: DadosConfig): FormConfig {
  const propriedades = Object.fromEntries(
    CHAVES_PROPRIEDADES.map((chave) => [chave, dados.propriedades[chave] ?? '']),
  ) as Record<ChavePropriedade, string>
  return {
    propriedades,
    regras: Object.fromEntries(dados.regras.map((r) => [r.nome, String(r.valor)])),
    xmxMb: dados.config.xmxMb,
    java: dados.config.java,
    pasta: dados.config.pastaServidor,
    raids: Object.fromEntries(dados.raids.map((r) => [r.estrelas, String(r.porcentagem)])),
    avisos: ordenarAvisos(dados.avisos).map((a) => ({ ...a })),
  }
}

/** Grupos gravados por comandos diferentes. */
export type Grupo = 'propriedades' | 'regras' | 'painel' | 'raids' | 'avisos'

/** Uma mudança: o grupo e o item (`difficulty`, `keepInventory`, `memoria`, `3`, `shiny`…). */
export interface Mudanca {
  grupo: Grupo
  item: string
}

/** O que mudou entre o que foi lido e o formulário. */
export function mudancas(original: FormConfig, atual: FormConfig): Mudanca[] {
  const lista: Mudanca[] = []
  for (const chave of CHAVES_PROPRIEDADES) {
    if (original.propriedades[chave] !== atual.propriedades[chave])
      lista.push({ grupo: 'propriedades', item: chave })
  }
  for (const [nome, valor] of Object.entries(atual.regras)) {
    if (original.regras[nome] !== valor) lista.push({ grupo: 'regras', item: nome })
  }
  if (original.xmxMb !== atual.xmxMb) lista.push({ grupo: 'painel', item: 'memoria' })
  if (original.java !== atual.java) lista.push({ grupo: 'painel', item: 'java' })
  if (original.pasta !== atual.pasta) lista.push({ grupo: 'painel', item: 'pasta' })
  for (const [estrelas, valor] of Object.entries(atual.raids)) {
    if (original.raids[Number(estrelas)] !== valor) lista.push({ grupo: 'raids', item: estrelas })
  }
  for (const aviso of atual.avisos) {
    const antes = original.avisos.find((a) => a.id === aviso.id)
    if (!antes || antes.ligada !== aviso.ligada || antes.cor !== aviso.cor)
      lista.push({ grupo: 'avisos', item: aviso.id })
  }
  return lista
}

const CONTROLE = /\p{Cc}/u

/** Erros do formulário, por chave (`max-players`, `regra:spawnRadius`, `raid:3`, `java`…). */
export function errosDo(form: FormConfig): Record<string, string> {
  const erros: Record<string, string> = {}
  const numero = (chave: string, texto: string, limites: typeof RAID) => {
    const erro = validarNumero(texto, limites)
    if (erro) erros[chave] = erro
  }
  numero('max-players', form.propriedades['max-players'], JOGADORES)
  const motd = form.propriedades.motd
  if (CONTROLE.test(motd)) erros.motd = 'Sem quebra de linha nem caractere de controle.'
  else if ([...motd].length > MOTD_MAXIMO) erros.motd = `Use até ${MOTD_MAXIMO} caracteres.`
  for (const [nome, valor] of Object.entries(form.regras)) {
    if (valor !== 'true' && valor !== 'false') numero(`regra:${nome}`, valor, REGRA_NUMERO)
  }
  for (const [estrelas, valor] of Object.entries(form.raids)) {
    numero(`raid:${estrelas}`, valor, RAID)
  }
  for (const chave of ['java', 'pasta'] as const) {
    const valor = form[chave]
    if (!valor.trim()) erros[chave] = 'Informe o caminho.'
    else if (CONTROLE.test(valor)) erros[chave] = 'Caminho com caractere inválido.'
  }
  return erros
}

/** Valor da game rule do formulário com o tipo do original. */
export function valorDaRegra(texto: string): ValorGameRule {
  if (texto === 'true' || texto === 'false') return texto === 'true'
  return Number(texto.trim())
}

/** "dificuldade, memória e raids" (com a primeira letra maiúscula). */
export function listarNomes(nomes: readonly string[]): string {
  const unicos = [...new Set(nomes)]
  const texto =
    unicos.length <= 1
      ? (unicos[0] ?? '')
      : `${unicos.slice(0, -1).join(', ')} e ${unicos[unicos.length - 1]}`
  return texto.charAt(0).toUpperCase() + texto.slice(1)
}

/** Texto da faixa: "2 alterações pendentes." e o que só vale depois de reiniciar. */
export function textoPendentes(nomes: readonly string[]): { titulo: string; detalhe: string } {
  const n = new Set(nomes).size
  return {
    titulo: n === 1 ? '1 alteração pendente.' : `${n} alterações pendentes.`,
    detalhe: `${listarNomes(nomes)} só ${n === 1 ? 'vale' : 'valem'} depois de reiniciar o servidor.`,
  }
}

/** Memória em GB, para o controle deslizante. */
export function gb(mb: number): string {
  const valor = mb / 1024
  return `${Number.isInteger(valor) ? valor : valor.toFixed(1).replace('.', ',')} GB`
}

/** Game rules agrupadas por assunto, como nas telas de configuração de jogos. */
export const GRUPOS_REGRAS: { titulo: string; regras: readonly string[] }[] = [
  {
    titulo: 'Jogadores',
    regras: [
      'keepInventory',
      'accessories.keepAccessoryInventory',
      'naturalRegeneration',
      'doImmediateRespawn',
      'enderPearlsVanishOnDeath',
      'locatorBar',
      'doLimitedCrafting',
      'spectatorsGenerateChunks',
      'disableElytraMovementCheck',
      'playersSleepingPercentage',
      'spawnRadius',
      'playersNetherPortalDefaultDelay',
      'playersNetherPortalCreativeDelay',
    ],
  },
  {
    titulo: 'Criaturas e Pokémon',
    regras: [
      'doMobSpawning',
      'doPokemonSpawning',
      'doPokemonPredation',
      'doInsomnia',
      'doPatrolSpawning',
      'doWardenSpawning',
      'doTraderSpawning',
      'disableRaids',
      'mobGriefing',
      'mobTargetInBattle',
      'battleInvulnerability',
      'forgiveDeadPlayers',
      'universalAnger',
      'maxEntityCramming',
    ],
  },
  {
    titulo: 'Dano',
    regras: ['fallDamage', 'fireDamage', 'drowningDamage', 'freezeDamage'],
  },
]

/**
 * Regras do formulário por grupo (só as que existem no arquivo; as desconhecidas vão para
 * "Outras"). Em cada grupo, os interruptores vêm antes dos números, para as linhas ficarem iguais.
 */
export function agruparRegras(
  regras: Readonly<Record<string, string>>,
): { titulo: string; regras: string[] }[] {
  const conhecidas = new Set(GRUPOS_REGRAS.flatMap((g) => g.regras))
  const outras = Object.keys(regras)
    .filter((nome) => !conhecidas.has(nome))
    .sort((a, b) => a.localeCompare(b))
  const booleana = (nome: string) => regras[nome] === 'true' || regras[nome] === 'false'
  return [...GRUPOS_REGRAS, { titulo: 'Outras', regras: outras }]
    .map((g) => {
      const existentes = g.regras.filter((nome) => Object.hasOwn(regras, nome))
      return {
        titulo: g.titulo,
        regras: [...existentes.filter(booleana), ...existentes.filter((n) => !booleana(n))],
      }
    })
    .filter((g) => g.regras.length > 0)
}

/** Largura da barra de uma raid: o número digitado entre 0 e 100 (texto inválido conta 0). */
export function porcentagem(texto: string): number {
  const n = Number(texto)
  return Number.isFinite(n) && texto.trim() !== '' ? Math.min(100, Math.max(0, n)) : 0
}
