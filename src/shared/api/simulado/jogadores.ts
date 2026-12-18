import type { ListasJogadores, ResumoSessoes } from '../tipos'

/** 40 nomes inventados, para ver as páginas e a busca da tela Jogadores com as listas cheias. */
export const NOMES_EXEMPLO = [
  'Fulano1',
  'Visitante',
  'Jacare_',
  'Beltrano',
  'Ciclano_',
  'PedraLunar',
  'Brisa_Norte',
  'Raio_Azul',
  'Cacto99',
  'Tartaruga_X',
  'MestreDoPC',
  'Coruja_7',
  'Ventania',
  'Pinguim_42',
  'Grama_Verde',
  'Lobo_Cinza',
  'Faisca',
  'Nuvem_Alta',
  'Trovao_8',
  'Sombra_Fria',
  'Folha_Seca',
  'Mago_Zero',
  'Estrela_9',
  'Rio_Claro',
  'Tigre_Manso',
  'Bolota',
  'Cometa_X',
  'Arara_Azul',
  'Pirata_3',
  'Neblina',
  'Canoa_12',
  'Vulcao_Z',
  'Girassol',
  'Pao_de_Mel',
  'Lanterna',
  'Ourico_5',
  'Bambu_K',
  'Lagarto_2',
  'Abelha_Rei',
  'Farol_Velho',
] as const

const BANIDOS = [
  { nome: 'Cacto99', motivo: 'grief na vila', desde: null },
  { nome: 'Pinguim_42', motivo: 'spam no chat', desde: null },
  { nome: 'Tartaruga_X', motivo: null, desde: null },
  { nome: 'Grama_Verde', motivo: 'uso de hack', desde: null },
  { nome: 'Pirata_3', motivo: 'roubo de baú', desde: null },
  { nome: 'Vulcao_Z', motivo: 'xingou no chat', desde: null },
]
const banido = new Set(BANIDOS.map((b) => b.nome))

const OPERADORES = ['MestreDoPC', 'Raio_Azul', 'Beltrano', 'Coruja_7', 'Faisca', 'Lanterna']

/** Listas iniciais do modo simulado. Banido não fica na whitelist nem é operador. */
export function listasExemplo(): ListasJogadores {
  return {
    whitelist: NOMES_EXEMPLO.filter((nome) => !banido.has(nome)).map((nome) => ({
      nome,
      uuid: '',
    })),
    ops: OPERADORES.map((nome) => ({ nome, uuid: '' })),
    banidos: BANIDOS.map((b) => ({ ...b })),
  }
}

/** Minutos da semana variados, de 10 min a 40 h, do maior para o menor. */
export function semanaExemplo(): ResumoSessoes[] {
  return NOMES_EXEMPLO.map((nome, i) => ({ nome, minutosSemana: 10 + ((i * 397) % 2400) })).sort(
    (a, b) => b.minutosSemana - a.minutosSemana || a.nome.localeCompare(b.nome),
  )
}
