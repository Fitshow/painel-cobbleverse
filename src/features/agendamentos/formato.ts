import type {
  DiasTarefa,
  ExecucaoTarefa,
  ResultadoExecucao,
  Tarefa,
  TipoTarefa,
} from '@/shared/api'
import type { OpcaoSelect, TomBadge } from '@/shared/ui'

/** Mesmos limites de `servidor::agenda` no Rust. */
export const MAXIMO_NOME = 40
export const MAXIMO_MENSAGEM = 200
export const MAXIMO_COMANDO = 256
/** Faixa do máximo de reinícios automáticos por hora (`servidor::vigia`). */
export const TENTATIVAS_MINIMO = 1
export const TENTATIVAS_MAXIMO = 10

export type Tipo = TipoTarefa['tipo']
export type ModoDias = DiasTarefa['modo']

export const TIPOS: readonly (OpcaoSelect & { valor: Tipo })[] = [
  { valor: 'reiniciar', rotulo: 'Reiniciar servidor' },
  { valor: 'backup', rotulo: 'Backup' },
  { valor: 'mensagem', rotulo: 'Mensagem no chat' },
  { valor: 'comando', rotulo: 'Comando' },
]

export const MODOS_DIAS: readonly (OpcaoSelect & { valor: ModoDias })[] = [
  { valor: 'todos', rotulo: 'Todos' },
  { valor: 'uteis', rotulo: 'Dias úteis' },
  { valor: 'fimDeSemana', rotulo: 'Fins de semana' },
  { valor: 'escolhidos', rotulo: 'Escolher dias…' },
]

/** 0 = domingo … 6 = sábado, como no Rust. */
export const DIAS_SEMANA = ['Dom', 'Seg', 'Ter', 'Qua', 'Qui', 'Sex', 'Sáb'] as const

const dois = (n: number) => String(n).padStart(2, '0')

export function horario(tarefa: Pick<Tarefa, 'hora' | 'minuto'>): string {
  return `${dois(tarefa.hora)}:${dois(tarefa.minuto)}`
}

/** Linha de baixo do nome: o tipo, com o comando quando houver. */
export function descreverTipo(tarefa: Tarefa): string {
  if (tarefa.tipo === 'comando') return `Comando: ${tarefa.comando}`
  return TIPOS.find((t) => t.valor === tarefa.tipo)?.rotulo ?? ''
}

export function descreverDias(dias: DiasTarefa): string {
  switch (dias.modo) {
    case 'todos':
      return 'Todo dia'
    case 'uteis':
      return 'Dias úteis'
    case 'fimDeSemana':
      return 'Fins de semana'
    case 'escolhidos':
      return dias.dias.map((d) => DIAS_SEMANA[d] ?? '?').join(', ')
  }
}

/** Coluna Quando: "Todo dia, 06:00". */
export function descreverQuando(tarefa: Tarefa): string {
  return `${descreverDias(tarefa.dias)}, ${horario(tarefa)}`
}

/** `AAAA-MM-DDTHH:MM` local, sem fuso. */
function lerLocal(iso: string): Date | null {
  const m = /^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2})$/.exec(iso)
  if (!m) return null
  const [ano, mes, dia, hora, minuto] = m.slice(1).map(Number)
  return new Date(ano, mes - 1, dia, hora, minuto)
}

function inicioDoDia(data: Date): number {
  return new Date(data.getFullYear(), data.getMonth(), data.getDate()).getTime()
}

/** Coluna Próxima: "Hoje, 21:00", "Amanhã, 06:00", "Sáb, 20:00" ou "20/12, 06:00". */
export function descreverMomento(iso: string | null, agora: Date): string {
  if (!iso) return '—'
  const data = lerLocal(iso)
  if (!data) return '—'
  const hora = `${dois(data.getHours())}:${dois(data.getMinutes())}`
  const dias = Math.round((inicioDoDia(data) - inicioDoDia(agora)) / 86_400_000)
  if (dias === 0) return `Hoje, ${hora}`
  if (dias === 1) return `Amanhã, ${hora}`
  if (dias === -1) return `Ontem, ${hora}`
  if (dias > 1 && dias < 7) return `${DIAS_SEMANA[data.getDay()]}, ${hora}`
  return `${dois(data.getDate())}/${dois(data.getMonth() + 1)}, ${hora}`
}

/** Coluna Regras. */
export function descreverRegras(tarefa: Tarefa): string {
  const regras: string[] = []
  if (tarefa.avisar) regras.push('Avisa 5 e 1 min antes')
  if (tarefa.pularComJogadores) regras.push('Pula com jogadores online')
  if (tarefa.tipo === 'mensagem') regras.push(`say ${tarefa.texto}`)
  return regras.join(' · ') || '—'
}

export const ROTULO_RESULTADO: Record<ResultadoExecucao, string> = {
  concluida: 'Concluída',
  pulada: 'Pulada',
  erro: 'Erro',
}

export const TOM_RESULTADO: Record<ResultadoExecucao, TomBadge> = {
  concluida: 'success',
  pulada: 'neutral',
  erro: 'danger',
}

export function descreverResultado(execucao: ExecucaoTarefa): string {
  const rotulo = ROTULO_RESULTADO[execucao.resultado]
  return execucao.detalhe ? `${rotulo} · ${execucao.detalhe}` : rotulo
}

/** O formulário guarda texto; vira `Tarefa` só depois de validado. */
export interface FormTarefa {
  id: number
  nome: string
  tipo: Tipo
  texto: string
  comando: string
  /** `HH:MM`, como o `<input type="time">`. */
  horario: string
  modoDias: ModoDias
  diasEscolhidos: number[]
  avisar: boolean
  pularComJogadores: boolean
  ativa: boolean
}

export function formularioVazio(): FormTarefa {
  return {
    id: 0,
    nome: '',
    tipo: 'reiniciar',
    texto: '',
    comando: '',
    horario: '06:00',
    modoDias: 'todos',
    diasEscolhidos: [],
    avisar: true,
    pularComJogadores: false,
    ativa: true,
  }
}

export function paraFormulario(tarefa: Tarefa): FormTarefa {
  return {
    id: tarefa.id,
    nome: tarefa.nome,
    tipo: tarefa.tipo,
    texto: tarefa.tipo === 'mensagem' ? tarefa.texto : '',
    comando: tarefa.tipo === 'comando' ? tarefa.comando : '',
    horario: horario(tarefa),
    modoDias: tarefa.dias.modo,
    diasEscolhidos: tarefa.dias.modo === 'escolhidos' ? [...tarefa.dias.dias] : [],
    avisar: tarefa.avisar,
    pularComJogadores: tarefa.pularComJogadores,
    ativa: tarefa.ativa,
  }
}

export type CampoForm = 'nome' | 'texto' | 'comando' | 'horario' | 'dias'
export type ErrosForm = Partial<Record<CampoForm, string>>

/** Quebras de linha, códigos de cor e caracteres invisíveis, como `TextoLivre` no Rust. */
export function caractereProibido(c: string): boolean {
  const ponto = c.codePointAt(0) ?? 0
  return (
    ponto < 0x20 ||
    (ponto >= 0x7f && ponto <= 0x9f) ||
    ponto === 0xa7 ||
    (ponto >= 0x200b && ponto <= 0x200f) ||
    (ponto >= 0x202a && ponto <= 0x202e) ||
    (ponto >= 0x2066 && ponto <= 0x2069) ||
    ponto === 0xfeff
  )
}

function conferirTexto(texto: string, maximo: number): string | undefined {
  const limpo = texto.trim()
  if (!limpo) return 'Escreva o texto.'
  if ([...limpo].length > maximo) return `Use até ${maximo} caracteres.`
  if ([...limpo].some(caractereProibido)) {
    return 'Sem quebras de linha, códigos de cor (§) nem caracteres invisíveis.'
  }
  return undefined
}

/**
 * Confere o formulário antes de mandar ao Rust (que valida tudo de novo). O comando ainda passa
 * por `validar_comando` na tela, que mostra como ele vai ser enviado.
 */
export function validarFormulario(form: FormTarefa): { erros: ErrosForm; tarefa: Tarefa | null } {
  const erros: ErrosForm = {}
  const nome = conferirTexto(form.nome, MAXIMO_NOME)
  if (nome) erros.nome = nome
  const m = /^(\d{2}):(\d{2})$/.exec(form.horario)
  const hora = m ? Number(m[1]) : NaN
  const minuto = m ? Number(m[2]) : NaN
  if (!(hora >= 0 && hora <= 23 && minuto >= 0 && minuto <= 59)) {
    erros.horario = 'Use um horário entre 00:00 e 23:59.'
  }
  if (form.modoDias === 'escolhidos' && form.diasEscolhidos.length === 0) {
    erros.dias = 'Escolha pelo menos um dia.'
  }
  if (form.tipo === 'mensagem') {
    const texto = conferirTexto(form.texto, MAXIMO_MENSAGEM)
    if (texto) erros.texto = texto
  }
  if (form.tipo === 'comando') {
    const comando = form.comando.trim()
    if (!comando) erros.comando = 'Escreva o comando.'
    else if ([...comando].length > MAXIMO_COMANDO)
      erros.comando = `Use até ${MAXIMO_COMANDO} caracteres.`
  }
  if (Object.keys(erros).length > 0) return { erros, tarefa: null }

  const dias: DiasTarefa =
    form.modoDias === 'escolhidos'
      ? { modo: 'escolhidos', dias: [...new Set(form.diasEscolhidos)].sort((a, b) => a - b) }
      : { modo: form.modoDias }
  const base = {
    id: form.id,
    nome: form.nome.trim(),
    hora,
    minuto,
    dias,
    avisar: form.avisar,
    pularComJogadores: form.pularComJogadores,
    ativa: form.ativa,
  }
  const tipo: TipoTarefa =
    form.tipo === 'mensagem'
      ? { tipo: 'mensagem', texto: form.texto.trim() }
      : form.tipo === 'comando'
        ? { tipo: 'comando', comando: form.comando.trim() }
        : { tipo: form.tipo }
  return { erros, tarefa: { ...base, ...tipo } }
}
