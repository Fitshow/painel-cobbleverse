import type { Jogador } from '@/shared/api'

import type { DadosJogadores } from './tipos'

/** 40 nomes inventados, para ver as páginas e a busca com as listas cheias. */
const NOMES = [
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
]

const DIMENSOES = ['Overworld', 'Overworld', 'Nether', 'Overworld', 'End'] as const

/** Os 12 primeiros estão online, com sessão e ping variados. */
const ONLINE: Jogador[] = NOMES.slice(0, 12).map((nome, i) => ({
  nome,
  sessaoMin: (i * 47 + 12) % 250,
  dimensao: DIMENSOES[i % DIMENSOES.length],
  bioma: null,
  time: null,
  pingMs: 15 + ((i * 13) % 60),
}))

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

/**
 * Dados de exemplo da tela Jogadores até a ligação com o backend (#46). Não é o modo simulado:
 * é só o conteúdo provisório da tela, sem a marca do adaptador simulado.
 */
export const dadosExemplo: DadosJogadores = {
  online: ONLINE,
  listas: {
    // Banido não fica na whitelist.
    whitelist: NOMES.filter((nome) => !banido.has(nome)).map((nome) => ({ nome, uuid: '' })),
    ops: OPERADORES.map((nome) => ({ nome, uuid: '' })),
    banidos: BANIDOS,
  },
  whitelistLigada: true,
  // Minutos da semana variados, de 10 min a 40 h.
  historico: NOMES.map((nome, i) => ({ nome, minutosSemana: 10 + ((i * 397) % 2400) })),
}
