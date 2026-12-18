import type { AcaoJogador, ListasJogadores, ResumoSessoes } from '@/shared/api'

import type { ListaEditavel } from './tipos'

/**
 * Histórico da semana com quem está na whitelist e ainda não jogou (0 min). O nome do Minecraft
 * não diferencia maiúsculas: a mesma pessoa não aparece duas vezes.
 */
export function historicoComWhitelist(
  semana: readonly ResumoSessoes[],
  listas: ListasJogadores,
): ResumoSessoes[] {
  const vistos = new Set(semana.map((s) => s.nome.toLowerCase()))
  const novos = listas.whitelist
    .filter((j) => !vistos.has(j.nome.toLowerCase()))
    .map((j) => ({ nome: j.nome, minutosSemana: 0 }))
  return [...semana, ...novos]
}

/** Ação do backend para adicionar a uma lista ou tirar dela. */
export function acaoDaLista(lista: ListaEditavel, adicionar: boolean): AcaoJogador | null {
  if (lista === 'whitelist') return adicionar ? 'whitelist_adicionar' : 'whitelist_remover'
  if (lista === 'ops') return adicionar ? 'op' : 'deop'
  // Banir pede motivo e confirmação digitada: vai pelo modal Ban, não por aqui.
  return adicionar ? null : 'pardon'
}

/** Texto do toast de sucesso de cada mudança de lista. */
export function textoSucesso(acao: AcaoJogador, jogador: string): string {
  switch (acao) {
    case 'whitelist_adicionar':
      return `${jogador} entrou na whitelist.`
    case 'whitelist_remover':
      return `${jogador} saiu da whitelist.`
    case 'op':
      return `${jogador} agora é operador.`
    case 'deop':
      return `${jogador} deixou de ser operador.`
    case 'pardon':
      return `${jogador} foi desbanido e voltou para a whitelist.`
    case 'kick':
      return `${jogador} foi expulso.`
    case 'ban':
      return `${jogador} foi banido.`
  }
}
