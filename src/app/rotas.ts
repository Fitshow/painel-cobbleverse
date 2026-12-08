import type { ComponentType } from 'react'

export type GrupoRota = 'servidor' | 'manutencao'

export interface Rota {
  chave: string
  /** Caminho fixo, sem parâmetros (nada da URL vira caminho de arquivo ou comando). */
  caminho: string
  titulo: string
  descricao: string
  grupo: GrupoRota
  carregar: () => Promise<{ Pagina: ComponentType }>
}

export const NOMES_GRUPOS: Record<GrupoRota, string> = {
  servidor: 'Servidor',
  manutencao: 'Manutenção',
}

/** Lista única das telas: usada pelo roteador, pelo título da janela e pelo menu lateral. */
export const ROTAS: readonly Rota[] = [
  {
    chave: 'inicio',
    caminho: '/',
    titulo: 'Início',
    descricao:
      'Resumo do servidor: jogadores online, desempenho, último backup e próximos agendamentos.',
    grupo: 'servidor',
    carregar: () => import('@/features/inicio'),
  },
  {
    chave: 'console',
    caminho: '/console',
    titulo: 'Console',
    descricao: 'Log ao vivo do servidor, envio de comandos e tabela de comandos úteis.',
    grupo: 'servidor',
    carregar: () => import('@/features/console'),
  },
  {
    chave: 'jogadores',
    caminho: '/jogadores',
    titulo: 'Jogadores',
    descricao: 'Jogadores online, whitelist, OPs, banidos e histórico de sessões.',
    grupo: 'servidor',
    carregar: () => import('@/features/jogadores'),
  },
  {
    chave: 'desempenho',
    caminho: '/desempenho',
    titulo: 'Desempenho',
    descricao: 'TPS, memória, CPU, entidades e chunks, com gráficos por período.',
    grupo: 'servidor',
    carregar: () => import('@/features/desempenho'),
  },
  {
    chave: 'backups',
    caminho: '/backups',
    titulo: 'Backups',
    descricao: 'Backups do Textile Backup: criar, restaurar, apagar e configurar.',
    grupo: 'manutencao',
    carregar: () => import('@/features/backups'),
  },
  {
    chave: 'mundo',
    caminho: '/mundo',
    titulo: 'Mundo',
    descricao: 'Pré-geração com Chunky, mapa do BlueMap, localizar e Ledger.',
    grupo: 'manutencao',
    carregar: () => import('@/features/mundo'),
  },
  {
    chave: 'mods',
    caminho: '/mods',
    titulo: 'Mods e Datapacks',
    descricao: 'Mods e datapacks do servidor: ligar, desligar e adicionar.',
    grupo: 'manutencao',
    carregar: () => import('@/features/mods'),
  },
  {
    chave: 'configuracoes',
    caminho: '/configuracoes',
    titulo: 'Configurações',
    descricao: 'Propriedades do servidor, game rules, memória, raids e avisos de spawn.',
    grupo: 'manutencao',
    carregar: () => import('@/features/configuracoes'),
  },
  {
    chave: 'agendamentos',
    caminho: '/agendamentos',
    titulo: 'Agendamentos',
    descricao: 'Reinícios, backups e mensagens programados, e reinício após travamento.',
    grupo: 'manutencao',
    carregar: () => import('@/features/agendamentos'),
  },
  {
    chave: 'rede',
    caminho: '/rede',
    titulo: 'Rede e Acesso',
    descricao: 'Endereços para os amigos, teste de portas e mensagem pronta.',
    grupo: 'manutencao',
    carregar: () => import('@/features/rede'),
  },
]

export const NOME_APP = 'Painel COBBLEVERSE'

export function tituloDaJanela(rota: Rota | undefined) {
  return rota ? `${rota.titulo} · ${NOME_APP}` : NOME_APP
}

export function rotaPorCaminho(caminho: string) {
  return ROTAS.find((r) => r.caminho === caminho)
}
