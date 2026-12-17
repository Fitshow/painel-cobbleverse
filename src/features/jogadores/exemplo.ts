import type { Jogador } from '@/shared/api'

import type { DadosJogadores } from './tipos'

/** 15 nomes inventados, para ver as páginas e a busca com a lista cheia. */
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
]

const ONLINE: Jogador[] = [
  { nome: 'Fulano1', sessaoMin: 134, dimensao: 'Overworld', bioma: null, time: null, pingMs: 18 },
  { nome: 'Visitante', sessaoMin: 112, dimensao: 'Overworld', bioma: null, time: null, pingMs: 24 },
  { nome: 'Jacare_', sessaoMin: 38, dimensao: 'Nether', bioma: null, time: null, pingMs: 41 },
  { nome: 'Beltrano', sessaoMin: 95, dimensao: 'Overworld', bioma: null, time: null, pingMs: 33 },
  { nome: 'Ciclano_', sessaoMin: 12, dimensao: 'End', bioma: null, time: null, pingMs: 57 },
  { nome: 'PedraLunar', sessaoMin: 71, dimensao: 'Overworld', bioma: null, time: null, pingMs: 22 },
  { nome: 'Brisa_Norte', sessaoMin: 5, dimensao: 'Nether', bioma: null, time: null, pingMs: 64 },
  { nome: 'Raio_Azul', sessaoMin: 240, dimensao: 'Overworld', bioma: null, time: null, pingMs: 15 },
]

/** Minutos jogados na semana, na ordem de `NOMES`. */
const MINUTOS = [860, 665, 400, 1210, 95, 530, 42, 1480, 300, 18, 2210, 715, 260, 130, 75]

/**
 * Dados de exemplo da tela Jogadores até a ligação com o backend (#46). Não é o modo simulado:
 * é só o conteúdo provisório da tela, sem a marca do adaptador simulado.
 */
export const dadosExemplo: DadosJogadores = {
  online: ONLINE,
  listas: {
    whitelist: NOMES.map((nome) => ({ nome, uuid: '' })),
    ops: ['MestreDoPC', 'Raio_Azul', 'Beltrano', 'Coruja_7'].map((nome) => ({ nome, uuid: '' })),
    banidos: [
      { nome: 'Cacto99', motivo: 'grief na vila', desde: null },
      { nome: 'Pinguim_42', motivo: 'spam no chat', desde: null },
      { nome: 'Tartaruga_X', motivo: null, desde: null },
      { nome: 'Grama_Verde', motivo: 'uso de hack', desde: null },
    ],
  },
  whitelistLigada: true,
  historico: NOMES.map((nome, i) => ({ nome, minutosSemana: MINUTOS[i] })),
}
