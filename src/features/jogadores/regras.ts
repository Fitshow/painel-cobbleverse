import type { DestinoTeleporte, PreviaComando } from '@/shared/api'

/** Mesmos limites de `servidor::comando` no Rust (o backend valida de novo). */
export const LIMITE_HORIZONTAL = 30_000_000
export const ALTURA_MINIMA = -64
export const ALTURA_MAXIMA = 320
export const QUANTIDADE_MAXIMA = 2304
export const ESPACOS_INVENTARIO = 36

export type Eixo = 'x' | 'y' | 'z'

const LIMITES: Record<Eixo, [number, number]> = {
  x: [-LIMITE_HORIZONTAL, LIMITE_HORIZONTAL],
  y: [ALTURA_MINIMA, ALTURA_MAXIMA],
  z: [-LIMITE_HORIZONTAL, LIMITE_HORIZONTAL],
}

function numeroInteiro(texto: string): number | null {
  const limpo = texto.trim()
  return /^-?\d{1,9}$/.test(limpo) ? Number(limpo) : null
}

/** Erro de uma coordenada, ou `null` se estiver vazia (ainda não preenchida) ou certa. */
export function erroCoordenada(texto: string, eixo: Eixo): string | null {
  if (!texto.trim()) return null
  const valor = numeroInteiro(texto)
  if (valor === null) return 'Use um número inteiro.'
  const [min, max] = LIMITES[eixo]
  if (valor < min || valor > max) {
    return `${eixo.toUpperCase()} vai de ${min.toLocaleString('pt-BR')} a ${max.toLocaleString('pt-BR')}.`
  }
  return null
}

export type TextosCoordenadas = Record<Eixo, string>

/** Destino pronto para o backend, ou o motivo de ainda não estar. */
export function destinoDasCoordenadas(
  textos: TextosCoordenadas,
): { destino: DestinoTeleporte } | { motivo: string } {
  const eixos: Eixo[] = ['x', 'y', 'z']
  if (eixos.some((e) => erroCoordenada(textos[e], e))) {
    return { motivo: 'Corrija as coordenadas fora do limite.' }
  }
  if (eixos.some((e) => !textos[e].trim())) return { motivo: 'Preencha X, Y e Z.' }
  const [x, y, z] = eixos.map((e) => Number(textos[e].trim()))
  return { destino: { tipo: 'coordenadas', x, y, z } }
}

/** Erro da quantidade (inteiro de 1 a 2304), ou `null`. */
export function erroQuantidade(texto: string): string | null {
  const valor = numeroInteiro(texto)
  if (valor === null) return 'Use um número inteiro.'
  if (valor < 1 || valor > QUANTIDADE_MAXIMA) return `Use de 1 a ${QUANTIDADE_MAXIMA}.`
  return null
}

/** O aviso de inventário cheio: quantos cabem e o texto explicando o resto. */
export interface AvisoInventario {
  cabem: number
  texto: string
}

export function avisoInventario(
  item: string,
  quantidade: number,
  previa: PreviaComando,
): AvisoInventario | null {
  if (!previa.passaDoInventario || !previa.pilha || !previa.espacos) return null
  const cabem = previa.pilha * ESPACOS_INVENTARIO
  const comoEmpilha =
    previa.pilha === 1
      ? `${item} não empilha`
      : `${item} empilha de ${previa.pilha} em ${previa.pilha}`
  return {
    cabem,
    texto: `${comoEmpilha}: ${quantidade} itens ocupam ${previa.espacos} espaços e o inventário tem ${ESPACOS_INVENTARIO}. O excesso cai no chão e some em 5 minutos.`,
  }
}

/** Nome do Minecraft: de 3 a 16 letras sem acento, números ou _. */
export function nomeValido(nome: string): boolean {
  return /^[A-Za-z0-9_]{3,16}$/.test(nome)
}
