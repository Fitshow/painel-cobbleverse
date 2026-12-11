import type { Dimensao, Jogador } from '@/shared/api'

export type FiltroDimensao = 'todas' | Dimensao
export type Ordem = 'tempo' | 'nome' | 'ping'

export const DIMENSOES: readonly { valor: FiltroDimensao; rotulo: string }[] = [
  { valor: 'todas', rotulo: 'Todas' },
  { valor: 'Overworld', rotulo: 'Overworld' },
  { valor: 'Nether', rotulo: 'Nether' },
  { valor: 'End', rotulo: 'End' },
]

export const ORDENS: readonly { valor: Ordem; rotulo: string }[] = [
  { valor: 'tempo', rotulo: 'Tempo de sessão' },
  { valor: 'nome', rotulo: 'Nome' },
  { valor: 'ping', rotulo: 'Ping' },
]

/** Ping acima disso aparece em amarelo. */
export const PING_ALTO_MS = 50

/** Filtra pela busca (parte do nome, sem diferenciar maiúsculas) e pela dimensão, e ordena. */
export function filtrarJogadores(
  jogadores: readonly Jogador[],
  busca: string,
  dimensao: FiltroDimensao,
  ordem: Ordem,
): Jogador[] {
  const termo = busca.trim().toLowerCase()
  const filtrados = jogadores.filter(
    (j) =>
      (dimensao === 'todas' || j.dimensao === dimensao) &&
      (!termo || j.nome.toLowerCase().includes(termo)),
  )
  const comparar: Record<Ordem, (a: Jogador, b: Jogador) => number> = {
    tempo: (a, b) => b.sessaoMin - a.sessaoMin || a.nome.localeCompare(b.nome),
    nome: (a, b) => a.nome.localeCompare(b.nome, 'pt-BR', { sensitivity: 'base' }),
    // Sem ping (ainda não medido) vai para o fim.
    ping: (a, b) => (a.pingMs ?? Infinity) - (b.pingMs ?? Infinity) || a.nome.localeCompare(b.nome),
  }
  return filtrados.sort(comparar[ordem])
}

/** "38 min", "2 h 14 min". */
export function formatarSessao(minutos: number): string {
  if (!Number.isFinite(minutos) || minutos < 0) return '—'
  const total = Math.floor(minutos)
  const horas = Math.floor(total / 60)
  return horas > 0 ? `${horas} h ${total % 60} min` : `${total} min`
}

const GB = 1024 ** 3

/** Bytes em GB com uma casa (vírgula), como o Explorador. */
export function formatarGb(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes < 0) return '—'
  const gb = bytes / GB
  return gb >= 100
    ? Math.round(gb).toLocaleString('pt-BR')
    : gb.toLocaleString('pt-BR', { maximumFractionDigits: 1, minimumFractionDigits: 1 })
}
