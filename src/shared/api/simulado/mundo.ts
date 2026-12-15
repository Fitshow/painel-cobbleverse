import { ErroApi } from '../erros'
import type { NovaSeed, ResultadoReset } from '../tipos'

/** Mesmo limite de `servidor::resetar::SEED_MAXIMO`. */
export const SEED_MAXIMO = 64
/** Nome do mundo no simulado (o `level-name` padrão). */
export const MUNDO_SIMULADO = 'world'

/** Valida como `servidor::resetar::validar_seed`: letras, números, `-` e `_`, até 64. */
export function validarSeed(seed: string): string {
  const limpa = seed.trim()
  if (limpa === '') throw new ErroApi('backend', 'Digite a seed ou escolha uma aleatória.')
  if ([...limpa].length > SEED_MAXIMO) {
    throw new ErroApi('backend', `A seed pode ter no máximo ${SEED_MAXIMO} caracteres.`)
  }
  if (!/^[\p{L}\p{N}_-]+$/u.test(limpa)) {
    throw new ErroApi('backend', 'A seed só pode ter letras, números, - e _.')
  }
  return limpa
}

/** Reset do mundo no simulado: confere o nome e o servidor desligado, como o Rust. */
export function criarMundoSimulado(desligado: () => boolean) {
  let resets = 0
  return {
    resetarMundo: async (confirmacao: string, seed: NovaSeed): Promise<ResultadoReset> => {
      if (confirmacao !== MUNDO_SIMULADO) {
        throw new ErroApi('backend', 'O nome digitado não é o nome do mundo. Nada foi alterado.')
      }
      if (!desligado()) {
        throw new ErroApi('backend', 'Desligue o servidor antes de resetar o mundo.')
      }
      if (seed.tipo === 'definir') validarSeed(seed.valor)
      resets += 1
      return {
        mundoAntigo: `backups/mundos-antigos/resetados/${MUNDO_SIMULADO}_antigo_simulado_${resets}`,
        monumentosGuardados: true,
      }
    },
  }
}
