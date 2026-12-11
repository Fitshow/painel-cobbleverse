import type { ComponentType } from 'react'

export type GrupoRota = 'servidor' | 'manutencao'

export interface Rota {
  chave: string
  /** Caminho fixo, sem parâmetros (nada da URL vira caminho de arquivo ou comando). */
  caminho: string
  titulo: string
  descricao: string
  grupo: GrupoRota
  /** Desenho do ícone no menu (atributo `d` de um path SVG 24×24). */
  icone: string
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
    icone: 'M3 10.5 12 3l9 7.5V20a1 1 0 0 1-1 1h-5v-6H9v6H4a1 1 0 0 1-1-1z',
    carregar: () => import('@/features/inicio'),
  },
  {
    chave: 'console',
    caminho: '/console',
    titulo: 'Console',
    descricao: 'Log ao vivo do servidor, envio de comandos e tabela de comandos úteis.',
    grupo: 'servidor',
    icone: 'M4 5h16v14H4zM8 10l3 2-3 2M13 15h3',
    carregar: () => import('@/features/console'),
  },
  {
    chave: 'jogadores',
    caminho: '/jogadores',
    titulo: 'Jogadores',
    descricao: 'Jogadores online, whitelist, OPs, banidos e histórico de sessões.',
    grupo: 'servidor',
    icone:
      'M16 20v-1a4 4 0 0 0-8 0v1M12 11a3.5 3.5 0 1 0 0-7 3.5 3.5 0 0 0 0 7M20 20v-1a3.5 3.5 0 0 0-2.5-3.3M16.5 4.3a3.5 3.5 0 0 1 0 6.4',
    carregar: () => import('@/features/jogadores'),
  },
  {
    chave: 'desempenho',
    caminho: '/desempenho',
    titulo: 'Desempenho',
    descricao: 'TPS, memória, CPU, entidades e chunks, com gráficos por período.',
    grupo: 'servidor',
    icone: 'M3 12h4l3-7 4 14 3-7h4',
    carregar: () => import('@/features/desempenho'),
  },
  {
    chave: 'backups',
    caminho: '/backups',
    titulo: 'Backups',
    descricao: 'Backups do Textile Backup: criar, restaurar, apagar e configurar.',
    grupo: 'manutencao',
    icone:
      'M4 7c0-1.7 3.6-3 8-3s8 1.3 8 3-3.6 3-8 3-8-1.3-8-3M4 7v10c0 1.7 3.6 3 8 3s8-1.3 8-3V7M4 12c0 1.7 3.6 3 8 3s8-1.3 8-3',
    carregar: () => import('@/features/backups'),
  },
  {
    chave: 'mundo',
    caminho: '/mundo',
    titulo: 'Mundo',
    descricao: 'Pré-geração com Chunky, mapa do BlueMap, localizar e Ledger.',
    grupo: 'manutencao',
    icone:
      'M12 21a9 9 0 1 0 0-18 9 9 0 0 0 0 18M3 12h18M12 3c2.5 2.5 3.5 5.5 3.5 9s-1 6.5-3.5 9c-2.5-2.5-3.5-5.5-3.5-9S9.5 5.5 12 3',
    carregar: () => import('@/features/mundo'),
  },
  {
    chave: 'mods',
    caminho: '/mods',
    titulo: 'Mods e Datapacks',
    descricao:
      'Ligar ou desligar move o arquivo entre mods e mods_removidos. Só com o servidor desligado.',
    grupo: 'manutencao',
    icone: 'M12 3 3 7.5l9 4.5 9-4.5zM3 12l9 4.5 9-4.5M3 16.5 12 21l9-4.5',
    carregar: () => import('@/features/mods'),
  },
  {
    chave: 'configuracoes',
    caminho: '/configuracoes',
    titulo: 'Configurações',
    descricao: 'Propriedades do servidor, game rules, memória, raids e avisos de spawn.',
    grupo: 'manutencao',
    icone: 'M4 6h10M18 6h2M4 12h4M12 12h8M4 18h12M20 18h0M14 4v4M8 10v4M16 16v4',
    carregar: () => import('@/features/configuracoes'),
  },
  {
    chave: 'agendamentos',
    caminho: '/agendamentos',
    titulo: 'Agendamentos',
    descricao: 'Reinícios, backups e mensagens programados, e reinício após travamento.',
    grupo: 'manutencao',
    icone: 'M4 6h16v14H4zM4 10h16M8 3v4M16 3v4M12 14v3h2',
    carregar: () => import('@/features/agendamentos'),
  },
  {
    chave: 'rede',
    caminho: '/rede',
    titulo: 'Rede e Acesso',
    descricao: 'Endereços para os amigos, teste de portas e mensagem pronta.',
    grupo: 'manutencao',
    icone: 'M5 12.5a10 10 0 0 1 14 0M8.5 16a5 5 0 0 1 7 0M2 9a14.5 14.5 0 0 1 20 0M12 19.5h0',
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
