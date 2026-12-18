import type { SessaoDoDia } from '@/shared/api'

const DIAS = ['Dom', 'Seg', 'Ter', 'Qua', 'Qui', 'Sex', 'Sáb']

function duasCasas(n: number): string {
  return String(n).padStart(2, '0')
}

export function hora(segundos: number): string {
  const d = new Date(segundos * 1000)
  return `${duasCasas(d.getHours())}:${duasCasas(d.getMinutes())}`
}

/** "2 h 05 min" ou "38 min". */
export function duracao(minutos: number): string {
  const h = Math.floor(minutos / 60)
  const m = minutos % 60
  return h > 0 ? `${h} h ${duasCasas(m)} min` : `${m} min`
}

/** "Seg, 14/12" a partir do `AAAA-MM-DD`; o texto cru se vier fora do formato. */
export function rotuloDia(dia: string): string {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(dia)
  if (!m) return dia
  const data = new Date(Number(m[1]), Number(m[2]) - 1, Number(m[3]))
  return `${DIAS[data.getDay()]}, ${m[3]}/${m[2]}`
}

/** Sessões agrupadas por dia, na ordem em que vieram (do backend, por entrada). */
export function agruparPorDia(sessoes: readonly SessaoDoDia[]) {
  const dias: { dia: string; total: number; sessoes: SessaoDoDia[] }[] = []
  for (const s of sessoes) {
    const ultimo = dias.at(-1)
    if (ultimo?.dia === s.dia) {
      ultimo.sessoes.push(s)
      ultimo.total += s.minutos
    } else {
      dias.push({ dia: s.dia, total: s.minutos, sessoes: [s] })
    }
  }
  return dias
}
