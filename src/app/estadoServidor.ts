import type { TomBadge } from '@/shared/ui'

export type EstadoServidor = 'desligado' | 'iniciando' | 'online' | 'parando' | 'travou'

export const ROTULO_ESTADO: Record<EstadoServidor, { rotulo: string; tom: TomBadge }> = {
  desligado: { rotulo: 'Desligado', tom: 'neutral' },
  iniciando: { rotulo: 'Iniciando…', tom: 'warning' },
  online: { rotulo: 'Online', tom: 'success' },
  parando: { rotulo: 'Parando…', tom: 'warning' },
  travou: { rotulo: 'Travou', tom: 'danger' },
}

/** Motivo de cada botão estar desabilitado em cada estado (`null` = habilitado). */
export interface MotivosBotoes {
  iniciar: string | null
  reiniciar: string | null
  parar: string | null
}

const PARADO = 'O servidor não está rodando.'

export const BOTOES_POR_ESTADO: Record<EstadoServidor, MotivosBotoes> = {
  desligado: { iniciar: null, reiniciar: PARADO, parar: PARADO },
  travou: { iniciar: null, reiniciar: PARADO, parar: PARADO },
  iniciando: { iniciar: 'O servidor já está iniciando.', reiniciar: null, parar: null },
  online: { iniciar: 'O servidor já está ligado.', reiniciar: null, parar: null },
  parando: {
    iniciar: 'Aguarde o servidor terminar de parar.',
    reiniciar: 'Aguarde o servidor terminar de parar.',
    parar: 'O servidor já está parando.',
  },
}

export function estadoValido(valor: unknown): EstadoServidor {
  return typeof valor === 'string' && Object.hasOwn(ROTULO_ESTADO, valor)
    ? (valor as EstadoServidor)
    : 'desligado'
}

/** "menos de 1 min", "42 min", "3 h 42 min", "2 d 5 h"; valor inválido vira "—". */
export function formatarTempoLigado(segundos: unknown): string {
  if (typeof segundos !== 'number' || !Number.isFinite(segundos) || segundos < 0) return '—'
  const minutos = Math.floor(segundos / 60)
  if (minutos < 1) return 'menos de 1 min'
  const horas = Math.floor(minutos / 60)
  const dias = Math.floor(horas / 24)
  if (dias > 0) return `${dias} d ${horas % 24} h`
  if (horas > 0) return `${horas} h ${minutos % 60} min`
  return `${minutos} min`
}

export function formatarJogadores(
  jogadores: { online: unknown; maximo: unknown } | undefined,
): string {
  const ok = (n: unknown): n is number => typeof n === 'number' && Number.isInteger(n) && n >= 0
  return jogadores && ok(jogadores.online) && ok(jogadores.maximo)
    ? `${jogadores.online}/${jogadores.maximo}`
    : '—'
}
