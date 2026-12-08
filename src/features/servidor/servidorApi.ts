import { invoke, isTauri } from '@tauri-apps/api/core'

export type Propriedades = Record<string, string>

export const PASTA_PADRAO = import.meta.env.VITE_PASTA_SERVIDOR_PADRAO ?? 'D:\\Server Mine'

/** Lê o server.properties da pasta do servidor através do backend Rust. */
export async function lerPropriedades(pasta: string): Promise<Propriedades> {
  if (!isTauri()) {
    throw new Error('Abra o painel pelo aplicativo para ler os arquivos do servidor.')
  }
  return invoke<Propriedades>('ler_propriedades', { pasta })
}

/** Normaliza um comando de console no backend (sem barra inicial, sem quebras de linha). */
export async function validarComando(comando: string): Promise<string> {
  if (!isTauri()) {
    throw new Error('Abra o painel pelo aplicativo para enviar comandos.')
  }
  return invoke<string>('validar_comando', { comando })
}
