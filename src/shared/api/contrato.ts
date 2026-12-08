import type { EventoLog, Eventos, NomeEvento, Propriedades } from './tipos'

/** Função que cancela a assinatura de um evento. */
export type Cancelar = () => void

/**
 * Tudo o que a interface pode pedir ao backend. Uma função por comando Tauri.
 * Os dois adaptadores (Tauri e simulado) implementam este contrato.
 */
export interface Backend {
  readonly modo: 'tauri' | 'simulado' | 'indisponivel'
  /** `ler_propriedades`: lê o server.properties da pasta do servidor. */
  lerPropriedades(pasta: string): Promise<Propriedades>
  /** `validar_comando`: normaliza um comando de console (sem barra, sem quebra de linha). */
  validarComando(comando: string): Promise<string>
  /** `interpretar_linha_log`: reconhece entrada, saída, servidor pronto ou parando. */
  interpretarLinhaLog(linha: string): Promise<EventoLog | null>
  /** Troca o título da janela nativa do app. */
  definirTituloJanela(titulo: string): Promise<void>
  /** Assina um evento emitido pelo backend. */
  ouvir<N extends NomeEvento>(evento: N, aoReceber: (dados: Eventos[N]) => void): Promise<Cancelar>
}
