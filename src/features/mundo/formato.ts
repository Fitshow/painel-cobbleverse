import type {
  AcaoLedger,
  CentroChunky,
  FiltroLedger,
  NovaSeed,
  OrigemLocalizar,
  ProgressoChunky,
  ResultadoLocalizar,
  SituacaoChunky,
  StatusBlueMap,
  TipoLocalizar,
} from '@/shared/api'
import { formatarNumero, validarNumero, type TomBadge } from '@/shared/ui'

/** Mesmos limites do Rust (`servidor::chunky`, `servidor::ledger`, `servidor::resetar`). */
export const RAIO_CHUNKY_MAXIMO = 30_000
export const LIMITE_HORIZONTAL = 30_000_000
export const RAIO_LEDGER_MAXIMO = 100
export const Y_MINIMO = -64
export const Y_MAXIMO = 320
export const SEED_MAXIMO = 64

/** Rótulo e tom do badge do Chunky. */
export const SITUACAO_CHUNKY: Record<SituacaoChunky, { rotulo: string; tom: TomBadge }> = {
  ocioso: { rotulo: 'Parado', tom: 'neutral' },
  rodando: { rotulo: 'Gerando', tom: 'brand' },
  pausado: { rotulo: 'Pausado', tom: 'warning' },
  concluido: { rotulo: 'Concluído', tom: 'success' },
  cancelado: { rotulo: 'Cancelado', tom: 'neutral' },
}

/** Pré-geração em curso (rodando ou pausada): os botões são Pausar/Continuar e Cancelar. */
export function chunkyEmCurso(p: ProgressoChunky | null): boolean {
  return p?.situacao === 'rodando' || p?.situacao === 'pausado'
}

/** "64% · 23.040 chunks" e "142 chunks/s · faltam 1:32". */
export function descreverChunky(p: ProgressoChunky): { feito: string; ritmo: string | null } {
  const feito = `${formatarNumero(p.porcentagem, 1)}% · ${formatarNumero(p.chunks, 0)} chunks`
  const partes = [
    p.velocidade !== null ? `${formatarNumero(p.velocidade, 0)} chunks/s` : null,
    p.restante ? `faltam ${p.restante}` : null,
  ].filter(Boolean)
  return { feito, ritmo: partes.length ? partes.join(' · ') : null }
}

/** Valor do select de centro: spawn, um jogador online ou coordenadas digitadas. */
export const CENTRO_SPAWN = 'spawn'
export const CENTRO_COORDENADAS = 'coordenadas'

export interface FormChunky {
  raio: string
  centro: string
  x: string
  z: string
}

export const FORM_CHUNKY_INICIAL: FormChunky = {
  raio: '3000',
  centro: CENTRO_SPAWN,
  x: '0',
  z: '0',
}

export interface ErrosChunky {
  raio: string | null
  x: string | null
  z: string | null
}

export function validarChunky(form: FormChunky): ErrosChunky {
  const coordenadas = form.centro === CENTRO_COORDENADAS
  const limite = { min: -LIMITE_HORIZONTAL, max: LIMITE_HORIZONTAL, passo: 1 }
  return {
    raio: validarNumero(form.raio, { min: 1, max: RAIO_CHUNKY_MAXIMO, passo: 1 }),
    x: coordenadas ? validarNumero(form.x, limite) : null,
    z: coordenadas ? validarNumero(form.z, limite) : null,
  }
}

export function temErro(erros: object): boolean {
  return Object.values(erros).some(Boolean)
}

export function centroDoForm(form: FormChunky): CentroChunky {
  if (form.centro === CENTRO_SPAWN) return { tipo: 'spawn' }
  if (form.centro === CENTRO_COORDENADAS) {
    return { tipo: 'coordenadas', x: Number(form.x.trim()), z: Number(form.z.trim()) }
  }
  return { tipo: 'jogador', nome: form.centro }
}

/** Opções de centro/origem: spawn, os jogadores online e, se pedido, coordenadas. */
export function opcoesDeOrigem(jogadores: readonly string[], comCoordenadas: boolean) {
  return [
    { valor: CENTRO_SPAWN, rotulo: 'Spawn' },
    ...jogadores.map((nome) => ({ valor: nome, rotulo: nome })),
    ...(comCoordenadas ? [{ valor: CENTRO_COORDENADAS, rotulo: 'Coordenadas…' }] : []),
  ]
}

/** Um jogador escolhido que saiu volta para o spawn. */
export function origemValida(valor: string, jogadores: readonly string[], extras: string[] = []) {
  return valor === CENTRO_SPAWN || extras.includes(valor) || jogadores.includes(valor)
    ? valor
    : CENTRO_SPAWN
}

/** Situação do BlueMap para o badge e as linhas do cartão. */
export function descreverBlueMap(s: StatusBlueMap): {
  rotulo: string
  tom: TomBadge
  mapas: string
  renderizacao: string
} {
  const renderizacao =
    s.renderizacao === 'renderizando'
      ? `Renderizando${s.tarefas !== null ? ` · ${s.tarefas} tarefas na fila` : ''}`
      : s.renderizacao === 'parado'
        ? 'Em dia'
        : 'Sem informação'
  return {
    rotulo: !s.instalado ? 'Desligado' : s.respondendo ? 'Pronto' : 'Fora do ar',
    tom: !s.instalado ? 'neutral' : s.respondendo ? 'success' : 'danger',
    mapas: s.mapas.length ? s.mapas.map(nomeDoMapa).join(', ') : 'Nenhum',
    renderizacao,
  }
}

/** `world_the_nether` → Nether; `world_the_end` → End; o resto, como veio. */
export function nomeDoMapa(id: string): string {
  if (/the_nether$|nether$/.test(id)) return 'Nether'
  if (/the_end$/.test(id)) return 'End'
  if (id === 'world' || /overworld$/.test(id)) return 'Overworld'
  return id
}

export const TIPOS_LOCALIZAR: { valor: TipoLocalizar; rotulo: string }[] = [
  { valor: 'estrutura', rotulo: 'Estrutura' },
  { valor: 'bioma', rotulo: 'Bioma' },
]

export function origemLocalizar(valor: string): OrigemLocalizar {
  return valor === CENTRO_SPAWN ? { tipo: 'spawn' } : { tipo: 'jogador', nome: valor }
}

/** Texto do último resultado do Localizar. */
export function descreverLocalizar(
  r: ResultadoLocalizar,
  id: string,
  origem: OrigemLocalizar,
): string {
  const de = origem.tipo === 'spawn' ? 'do spawn' : `de ${origem.nome}`
  if (!r.achou || r.x === null || r.z === null) return `Nenhum ${id} encontrado perto ${de}.`
  const y = r.y !== null ? `, Y ${r.y}` : ''
  const distancia = r.distancia !== null ? ` (${formatarNumero(r.distancia, 0)} blocos)` : ''
  return `${id} mais próximo ${de}: X ${r.x}${y}, Z ${r.z}${distancia}`
}

/** Coordenadas para colar no chat (`x y z`, com `~` quando o Minecraft não deu o Y). */
export function coordenadas(r: ResultadoLocalizar): string | null {
  if (!r.achou || r.x === null || r.z === null) return null
  return `${r.x} ${r.y ?? '~'} ${r.z}`
}

export const PERIODOS_LEDGER = [
  { valor: '1', rotulo: '1 h' },
  { valor: '24', rotulo: '24 h' },
  { valor: '168', rotulo: '7 dias' },
  { valor: '720', rotulo: '30 dias' },
]

export const ACOES_LEDGER: { valor: AcaoLedger; rotulo: string }[] = [
  { valor: 'quebrouBloco', rotulo: 'Quebrou bloco' },
  { valor: 'colocouBloco', rotulo: 'Colocou bloco' },
  { valor: 'tirouItem', rotulo: 'Tirou item' },
  { valor: 'posItem', rotulo: 'Pôs item' },
  { valor: 'matouEntidade', rotulo: 'Matou entidade' },
]

export type ModoLedger = 'jogador' | 'area'

export interface FormLedger {
  modo: ModoLedger
  jogador: string
  x: string
  y: string
  z: string
  raio: string
  horas: string
}

export const FORM_LEDGER_INICIAL: FormLedger = {
  modo: 'area',
  jogador: '',
  x: '0',
  y: '64',
  z: '0',
  raio: '10',
  horas: '24',
}

const NOME_JOGADOR = /^[A-Za-z0-9_]{3,16}$/

export interface ErrosLedger {
  jogador: string | null
  x: string | null
  y: string | null
  z: string | null
  raio: string | null
}

export function validarLedger(form: FormLedger): ErrosLedger {
  const area = form.modo === 'area'
  const horizontal = { min: -LIMITE_HORIZONTAL, max: LIMITE_HORIZONTAL, passo: 1 }
  return {
    jogador:
      area || NOME_JOGADOR.test(form.jogador)
        ? null
        : 'Use o nome do jogador: 3 a 16 letras, números ou _.',
    x: area ? validarNumero(form.x, horizontal) : null,
    y: area ? validarNumero(form.y, { min: Y_MINIMO, max: Y_MAXIMO, passo: 1 }) : null,
    z: area ? validarNumero(form.z, horizontal) : null,
    raio: area ? validarNumero(form.raio, { min: 1, max: RAIO_LEDGER_MAXIMO, passo: 1 }) : null,
  }
}

export function filtroDoForm(form: FormLedger): FiltroLedger {
  if (form.modo === 'jogador') return { tipo: 'jogador', nome: form.jogador }
  const n = (t: string) => Number(t.trim())
  return { tipo: 'area', x: n(form.x), y: n(form.y), z: n(form.z), raio: n(form.raio) }
}

/** Linhas do Ledger sem os cabeçalhos `----- ... -----` e sem linhas vazias. */
export function linhasDoLedger(linhas: readonly string[]): string[] {
  return linhas.map((l) => l.trim()).filter((l) => l && !/^-{3,}.*-{3,}$/.test(l))
}

export type ModoSeed = NovaSeed['tipo']

export const MODOS_SEED: { valor: ModoSeed; rotulo: string }[] = [
  { valor: 'manter', rotulo: 'Manter a seed atual' },
  { valor: 'aleatoria', rotulo: 'Seed aleatória' },
  { valor: 'definir', rotulo: 'Digitar uma seed' },
]

/** Mesma regra de `servidor::resetar::validar_seed`. */
export function validarSeed(modo: ModoSeed, seed: string): string | null {
  if (modo !== 'definir') return null
  const limpa = seed.trim()
  if (!limpa) return 'Digite a seed ou escolha uma aleatória.'
  if ([...limpa].length > SEED_MAXIMO) return `A seed pode ter no máximo ${SEED_MAXIMO} caracteres.`
  if (!/^[\p{L}\p{N}_-]+$/u.test(limpa)) return 'A seed só pode ter letras, números, - e _.'
  return null
}

export function novaSeed(modo: ModoSeed, seed: string): NovaSeed {
  if (modo === 'definir') return { tipo: 'definir', valor: seed.trim() }
  return { tipo: modo }
}
