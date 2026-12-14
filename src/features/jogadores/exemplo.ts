import type { DadosJogadores } from './tipos'

/**
 * Dados de exemplo da tela Jogadores até a ligação com o backend (#46). Não é o modo simulado:
 * é só o conteúdo provisório da tela, sem a marca do adaptador simulado.
 */
export const dadosExemplo: DadosJogadores = {
  online: [
    { nome: 'Fulano1', sessaoMin: 134, dimensao: 'Overworld', bioma: null, time: null, pingMs: 18 },
    {
      nome: 'Visitante',
      sessaoMin: 112,
      dimensao: 'Overworld',
      bioma: null,
      time: null,
      pingMs: 24,
    },
    { nome: 'Jacare_', sessaoMin: 38, dimensao: 'Nether', bioma: null, time: null, pingMs: 41 },
  ],
  listas: {
    whitelist: [
      { nome: 'Fulano1', uuid: '' },
      { nome: 'Visitante', uuid: '' },
      { nome: 'Jacare_', uuid: '' },
    ],
    ops: [],
    banidos: [],
  },
  whitelistLigada: true,
  historico: [
    { nome: 'Fulano1', resumo: '14 h 20 min esta semana' },
    { nome: 'Visitante', resumo: '11 h 05 min esta semana' },
    { nome: 'Jacare_', resumo: '6 h 40 min esta semana' },
  ],
}
