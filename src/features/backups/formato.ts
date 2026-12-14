import type { Backup, OrigemBackup } from '@/shared/api'
import type { TomBadge } from '@/shared/ui'

const KB = 1024
const MB = KB * 1024
const GB = MB * 1024

/** Tamanho como o Explorador mostra: "1,6 GB", "35 MB", "512 KB". */
export function formatarTamanho(bytes: number | null | undefined): string {
  if (typeof bytes !== 'number' || !Number.isFinite(bytes) || bytes < 0) return '—'
  const [valor, unidade, casas] =
    bytes >= GB
      ? [bytes / GB, 'GB', 1]
      : bytes >= MB
        ? [bytes / MB, 'MB', 0]
        : [bytes / KB, 'KB', 0]
  return `${valor.toLocaleString('pt-BR', { maximumFractionDigits: casas })} ${unidade}`
}

function mesmoDia(a: Date, b: Date): boolean {
  return (
    a.getFullYear() === b.getFullYear() &&
    a.getMonth() === b.getMonth() &&
    a.getDate() === b.getDate()
  )
}

/** "Hoje, 18:00", "Ontem, 23:41" ou "05/12, 21:00" (ano junto se não for o atual). */
export function formatarQuando(iso: string, agora: Date): string {
  const data = new Date(iso)
  if (Number.isNaN(data.getTime())) return '—'
  const hora = data.toLocaleTimeString('pt-BR', {
    hour: '2-digit',
    minute: '2-digit',
    hour12: false,
  })
  const ontem = new Date(agora)
  ontem.setDate(agora.getDate() - 1)
  if (mesmoDia(data, agora)) return `Hoje, ${hora}`
  if (mesmoDia(data, ontem)) return `Ontem, ${hora}`
  const dia = data.toLocaleDateString('pt-BR', {
    day: '2-digit',
    month: '2-digit',
    ...(data.getFullYear() === agora.getFullYear() ? {} : { year: 'numeric' }),
  })
  return `${dia}, ${hora}`
}

export const ROTULO_ORIGEM: Record<OrigemBackup, string> = {
  automatico: 'Automático',
  manual: 'Manual',
  antes_reset: 'Antes de reset',
  ao_desligar: 'Ao desligar',
}

export const TOM_ORIGEM: Record<OrigemBackup, TomBadge> = {
  automatico: 'neutral',
  manual: 'brand',
  antes_reset: 'warning',
  ao_desligar: 'neutral',
}

/** Nome mostrado: o comentário, ou o nome do arquivo sem a pasta e a extensão. */
export function nomeDoBackup(backup: Backup): string {
  if (backup.nome) return backup.nome
  const arquivo = backup.arquivo.split('/').pop() ?? backup.arquivo
  return arquivo.replace(/\.(zip|tar(\.(gz|xz|zst|bz2))?)$/, '')
}

/** Intervalos do Textile (mesma lista do Rust), com o rótulo da tela. */
export const INTERVALOS: readonly { segundos: number; rotulo: string }[] = [
  { segundos: 3_600, rotulo: 'A cada 1 hora' },
  { segundos: 7_200, rotulo: 'A cada 2 horas' },
  { segundos: 10_800, rotulo: 'A cada 3 horas' },
  { segundos: 14_400, rotulo: 'A cada 4 horas' },
  { segundos: 18_000, rotulo: 'A cada 5 horas' },
  { segundos: 21_600, rotulo: 'A cada 6 horas' },
  { segundos: 43_200, rotulo: 'A cada 12 horas' },
  { segundos: 86_400, rotulo: 'Uma vez por dia' },
]

const MANTER_SUGERIDOS = [6, 12, 24, 48]

/** Opções de "Quantos manter": as sugeridas e o valor atual, se for outro. */
export function opcoesManter(atual: number): number[] {
  return [...new Set([...MANTER_SUGERIDOS, atual])].sort((a, b) => a - b)
}
