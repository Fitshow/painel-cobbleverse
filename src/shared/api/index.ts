import { isTauri } from '@tauri-apps/api/core'

import type { Backend } from './contrato'
import { criarBackendIndisponivel } from './indisponivel'
import { criarBackendTauri } from './tauri'

export type { Backend, Cancelar } from './contrato'
export { conferirRelatorio, linkSparkValido } from './spark'
export { ErroApi, limitarMensagem, normalizarErro, TAMANHO_MAXIMO_MENSAGEM } from './erros'
export type * from './tipos'

export const PASTA_PADRAO = import.meta.env.VITE_PASTA_SERVIDOR_PADRAO ?? 'D:\\Server Mine'

export interface Ambiente {
  /** Rodando dentro do app Tauri. */
  tauri: boolean
  /** Build de desenvolvimento (`npm run dev` ou testes). */
  dev: boolean
}

/**
 * Escolhe o adaptador: Tauri no app; simulado só em desenvolvimento fora do app;
 * indisponível no build de produção aberto fora do app.
 */
export async function escolherBackend(
  ambiente: Ambiente = { tauri: isTauri(), dev: import.meta.env.DEV },
): Promise<Backend> {
  if (ambiente.tauri) return criarBackendTauri()
  // `import.meta.env.DEV` vira `false` no build de produção e o Vite remove o import abaixo.
  if (import.meta.env.DEV && ambiente.dev) {
    const { criarBackendSimulado } = await import('./simulado')
    return criarBackendSimulado()
  }
  return criarBackendIndisponivel()
}

let atual: Promise<Backend> | undefined

/** Backend do app, escolhido uma vez. */
export function obterBackend(): Promise<Backend> {
  atual ??= escolherBackend()
  return atual
}
