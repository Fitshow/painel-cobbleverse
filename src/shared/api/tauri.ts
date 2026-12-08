import { invoke } from '@tauri-apps/api/core'
import { listen } from '@tauri-apps/api/event'

import type { Backend } from './contrato'
import { normalizarErro } from './erros'
import type { EventoLog, Propriedades } from './tipos'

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
    async ouvir(evento, aoReceber) {
      try {
        return await listen(evento, (e) => aoReceber(e.payload as never))
      } catch (erro) {
        throw normalizarErro(erro)
      }
    },
  }
}
