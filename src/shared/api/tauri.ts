import { invoke } from '@tauri-apps/api/core'
import { listen } from '@tauri-apps/api/event'
import { getCurrentWindow } from '@tauri-apps/api/window'

import type { Backend } from './contrato'
import { normalizarErro } from './erros'
import type {
  Acao,
  AcaoJogador,
  ConfigPainel,
  EnderecosRede,
  EventoLog,
  LinhaLog,
  ListasJogadores,
  Nivel,
  Propriedades,
  ResultadoTesteConfig,
  ResumoInicio,
  StatusServidor,
  TipoCatalogo,
} from './tipos'

async function chamar<T>(comando: string, argumentos: Record<string, unknown>): Promise<T> {
  try {
    return await invoke<T>(comando, argumentos)
  } catch (erro) {
    throw normalizarErro(erro)
  }
}

/** Adaptador real: fala com os comandos Rust pelo IPC do Tauri. */
export function criarBackendTauri(): Backend {
  return {
    modo: 'tauri',
    lerPropriedades: (pasta) => chamar<Propriedades>('ler_propriedades', { pasta }),
    validarComando: (comando) => chamar<string>('validar_comando', { comando }),
    interpretarLinhaLog: (linha) => chamar<EventoLog | null>('interpretar_linha_log', { linha }),
    obterConfig: () => chamar<ConfigPainel>('obter_config', {}),
    salvarConfig: (config) => chamar<ConfigPainel>('salvar_config', { config }),
    testarConfig: (config) => chamar<ResultadoTesteConfig>('testar_config', { config }),
    niveisAcoes: () => chamar<Record<string, Nivel>>('niveis_acoes', {}),
    iniciarServidor: () => chamar<void>('iniciar_servidor', {}),
    pararServidor: () => chamar<boolean>('parar_servidor', {}),
    forcarParada: (confirmado) => chamar<void>('forcar_parada', { confirmado }),
    estadoServidor: () => chamar<StatusServidor>('estado_servidor', {}),
    linhasRecentes: (limite) => chamar<LinhaLog[]>('linhas_recentes', { limite }),
    enviarComando: (comando) => chamar<string>('enviar_comando', { comando }),
    listarHistorico: (limite) => chamar<Acao[]>('listar_historico', { limite }),
    enderecosRede: () => chamar<EnderecosRede>('enderecos_rede', {}),
    resumoInicio: () => chamar<ResumoInicio>('resumo_inicio', {}),
    catalogo: (tipo: TipoCatalogo) => chamar<string[]>('catalogo', { tipo }),
    listasJogadores: () => chamar<ListasJogadores>('listas_jogadores', {}),
    acaoJogador: (acao: AcaoJogador, jogador: string, motivo?: string) =>
      chamar<string>('acao_jogador', { acao, jogador, motivo: motivo ?? null }),
    definirWhitelist: (ligada: boolean) => chamar<string>('definir_whitelist', { ligada }),
    async definirTituloJanela(titulo) {
      try {
        await getCurrentWindow().setTitle(titulo)
      } catch (erro) {
        throw normalizarErro(erro)
      }
    },
    async ouvir(evento, aoReceber) {
      try {
        return await listen(evento, (e) => aoReceber(e.payload as never))
      } catch (erro) {
        throw normalizarErro(erro)
      }
    },
  }
}
