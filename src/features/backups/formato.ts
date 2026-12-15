import type { Backup, OrigemBackup } from '@/shared/api'
import type { PontoGrafico, TomBadge } from '@/shared/ui'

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

/** "agora mesmo", "há 25 min", "há 3 h" ou "há 2 dias". */
export function haQuantoTempo(iso: string, agora: Date): string {
  const minutos = Math.floor((agora.getTime() - new Date(iso).getTime()) / 60_000)
  if (Number.isNaN(minutos)) return '—'
  if (minutos < 1) return 'agora mesmo'
  if (minutos < 60) return `há ${minutos} min`
  const horas = Math.floor(minutos / 60)
  if (horas < 24) return `há ${horas} h`
  const dias = Math.floor(horas / 24)
  return `há ${dias} ${dias === 1 ? 'dia' : 'dias'}`
}

export function backupMaisRecente(backups: readonly Backup[]): Backup | null {
  return backups.reduce<Backup | null>(
    (ultimo, b) =>
      Number.isNaN(Date.parse(b.criadoEm)) ||
      (ultimo && Date.parse(ultimo.criadoEm) >= Date.parse(b.criadoEm))
        ? ultimo
        : b,
    null,
  )
}

/** Número de cada backup (pelo arquivo): 1 é o mais antigo, e o mais novo tem o total. */
export function numerarBackups(backups: readonly Backup[]): Map<string, number> {
  const quando = (b: Backup) => Date.parse(b.criadoEm) || 0
  const ordem = [...backups].sort((a, b) => quando(a) - quando(b))
  return new Map(ordem.map((b, i) => [b.arquivo, i + 1]))
}

/** O que o eixo Y mostra; o eixo X é sempre o número do backup. */
export type VisaoTamanhos = 'ajustado' | 'zero' | 'diferenca'

export const VISOES: readonly { valor: VisaoTamanhos; rotulo: string }[] = [
  { valor: 'ajustado', rotulo: 'Ajustado' },
  { valor: 'zero', rotulo: 'Do zero' },
  { valor: 'diferenca', rotulo: 'Diferença' },
]

const CHAVE_VISAO = 'painel-cobbleverse:grafico-backups'

/** Última visão escolhida neste PC; qualquer outra coisa guardada vale a padrão. */
export function lerVisao(): VisaoTamanhos {
  try {
    const salva = localStorage.getItem(CHAVE_VISAO)
    return VISOES.find((v) => v.valor === salva)?.valor ?? 'ajustado'
  } catch {
    return 'ajustado'
  }
}

export function salvarVisao(visao: VisaoTamanhos) {
  try {
    localStorage.setItem(CHAVE_VISAO, visao)
  } catch {
    // Sem armazenamento, a escolha vale até sair da tela.
  }
}

export interface SerieTamanhos {
  /** O `instante` é o número do backup, o mesmo da lista. */
  pontos: PontoGrafico[]
  /** Todos os números, de 1 ao total. */
  numeros: number[]
  /** "Backup 12 · 08/12 00:00", pelo número. */
  descrever: (numero: number) => string
  unidade: 'GB' | 'MB' | 'KB'
  /** Marcas do eixo Y, na faixa dos dados da visão. */
  marcas: number[]
  /** Casas decimais para as marcas não se repetirem. */
  casas: number
  /** Do menor ao maior, para o tamanho da diferença ficar claro apesar do zoom. */
  diferencaBytes: number
}

/** Marcas redondas (passos de 1, 2 ou 5) que cobrem de `min` a `max`, com folga. */
export function marcasDaFaixa(
  min: number,
  max: number,
  podeNegativo = false,
): { marcas: number[]; casas: number } {
  // Tudo igual: uma faixa de 1% em volta, com a linha no meio.
  const folga = max > min ? (max - min) * 0.1 : Math.max(max * 0.01, 1)
  const de = podeNegativo ? min - folga : Math.max(0, min - folga)
  const ate = max + folga
  const bruto = (ate - de) / 3
  const base = 10 ** Math.floor(Math.log10(bruto))
  const passo = base * ([1, 2, 5].find((m) => base * m >= bruto) ?? 10)
  const casas = Math.max(0, -Math.floor(Math.log10(passo) + 1e-9))
  const inicio = Math.floor(de / passo)
  const fim = Math.ceil(ate / passo)
  const marcas = Array.from({ length: fim - inicio + 1 }, (_, i) =>
    Number(((inicio + i) * passo).toFixed(casas)),
  )
  return { marcas, casas }
}

/**
 * Série do gráfico, pelo número do backup: o tamanho (na faixa dos dados ou desde o zero) ou a
 * diferença para o backup anterior. Os de antes de um reset ficam sem ponto: guardam só parte do
 * mundo e pareceriam uma queda.
 */
export function serieDeTamanhos(
  backups: readonly Backup[],
  visao: VisaoTamanhos = 'ajustado',
): SerieTamanhos {
  const numeros = numerarBackups(backups)
  const porNumero = new Map(backups.map((b) => [numeros.get(b.arquivo), b]))
  const usados = backups
    .filter((b) => b.origem !== 'antes_reset' && Number.isFinite(b.tamanhoBytes))
    .map((b) => ({ numero: numeros.get(b.arquivo) ?? 0, bytes: b.tamanhoBytes }))
    .sort((a, b) => a.numero - b.numero)
  const tamanhos = usados.map((p) => p.bytes)
  const maior = tamanhos.length > 0 ? Math.max(...tamanhos) : 0
  const menor = tamanhos.length > 0 ? Math.min(...tamanhos) : 0

  // O primeiro não tem anterior: fica sem ponto na visão de diferença.
  const valores: (number | null)[] =
    visao === 'diferenca'
      ? tamanhos.map((t, i) => (i === 0 ? null : t - tamanhos[i - 1]))
      : tamanhos
  const validos = valores.filter((v) => v !== null)
  // O zero entra na faixa quando é a referência da visão.
  const faixa = visao === 'ajustado' ? validos : [0, ...validos]
  const min = faixa.length > 0 ? Math.min(...faixa) : 0
  const max = faixa.length > 0 ? Math.max(...faixa) : 0
  // Numa faixa estreita, a unidade maior daria números longos demais no eixo.
  const emGb = Math.max(max, -min) >= GB && max - min >= 10 * MB
  const emKb = visao === 'diferenca' && max - min < MB
  const [unidade, divisor] = emGb
    ? (['GB', GB] as const)
    : emKb
      ? (['KB', KB] as const)
      : (['MB', MB] as const)
  return {
    pontos: usados.map((p, i) => {
      const valor = valores[i]
      return { instante: p.numero, valor: valor === null ? null : valor / divisor }
    }),
    numeros: backups.map((_, i) => i + 1),
    descrever: (numero) => `Backup ${numero} · ${dataCurta(porNumero.get(numero)?.criadoEm)}`,
    unidade,
    ...marcasDaFaixa(min / divisor, max / divisor, visao === 'diferenca'),
    diferencaBytes: maior - menor,
  }
}

/** Data curta da dica do gráfico: "07/12 21:00". */
function dataCurta(iso: string | undefined): string {
  const data = new Date(iso ?? '')
  if (Number.isNaN(data.getTime())) return '—'
  const doisDigitos = { day: '2-digit', month: '2-digit' } as const
  const hora = { hour: '2-digit', minute: '2-digit', hour12: false } as const
  return `${data.toLocaleDateString('pt-BR', doisDigitos)} ${data.toLocaleTimeString('pt-BR', hora)}`
}
