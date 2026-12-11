import type { EstadoRelatorioSpark } from './tipos'

/** Mesma regra de `servidor::spark::link_valido` no Rust: só `https://spark.lucko.me/<código>`. */
const LINK_SPARK = /^https:\/\/spark\.lucko\.me\/[A-Za-z0-9]{1,64}$/

export function linkSparkValido(texto: unknown): texto is string {
  return typeof texto === 'string' && LINK_SPARK.test(texto)
}

/** Confere de novo o link que veio do backend antes de a tela usá-lo num `href`. */
export function conferirRelatorio(estado: EstadoRelatorioSpark): EstadoRelatorioSpark {
  if (estado.estado === 'pronto' && !linkSparkValido(estado.link)) {
    return { estado: 'erro', mensagem: 'O link do relatório não é do spark.lucko.me.' }
  }
  return estado
}
