import { ErroApi } from '../erros'
import type { ConfigVigia, DiasTarefa, ExecucaoTarefa, Tarefa, TarefaNaTela } from '../tipos'

/** Mesmos limites de `servidor::agenda` no Rust. */
export const MAXIMO_TAREFAS = 50
const MAXIMO_NOME = 40
const MAXIMO_MENSAGEM = 200

const proibido = (c: string) => {
  const ponto = c.codePointAt(0) ?? 0
  return (
    ponto < 0x20 ||
    (ponto >= 0x7f && ponto <= 0x9f) ||
    c === '§' ||
    (ponto >= 0x200b && ponto <= 0x200f) ||
    (ponto >= 0x202a && ponto <= 0x202e) ||
    (ponto >= 0x2066 && ponto <= 0x2069) ||
    ponto === 0xfeff
  )
}

/** Como `TextoLivre::novo` no Rust. */
function textoLivre(texto: unknown, maximo: number, campo: string): string {
  const limpo = typeof texto === 'string' ? texto.trim() : ''
  if (!limpo) throw new ErroApi('backend', `${campo}: Escreva o texto.`)
  if ([...limpo].length > maximo) {
    throw new ErroApi('backend', `${campo}: O texto passa de ${maximo} caracteres.`)
  }
  if ([...limpo].some(proibido)) {
    throw new ErroApi(
      'backend',
      `${campo}: O texto não pode ter quebras de linha, códigos de cor (§) nem caracteres invisíveis.`,
    )
  }
  return limpo
}

function inteiroEntre(valor: unknown, min: number, max: number): boolean {
  return Number.isInteger(valor) && (valor as number) >= min && (valor as number) <= max
}

function validarDias(dias: DiasTarefa): DiasTarefa {
  switch (dias?.modo) {
    case 'todos':
    case 'uteis':
    case 'fimDeSemana':
      return { modo: dias.modo }
    case 'escolhidos': {
      const lista = Array.isArray(dias.dias) ? dias.dias : []
      if (!lista.length || !lista.every((d) => inteiroEntre(d, 0, 6))) {
        throw new ErroApi('backend', 'Escolha pelo menos um dia da semana.')
      }
      return { modo: 'escolhidos', dias: [...new Set(lista)].sort((a, b) => a - b) }
    }
    default:
      throw new ErroApi('backend', 'Dias inválidos.')
  }
}

/** Valida e normaliza como `servidor::agenda::validar`. */
export function validarTarefa(tarefa: Tarefa, normalizar: (c: string) => string): Tarefa {
  const nome = textoLivre(tarefa.nome, MAXIMO_NOME, 'Nome da tarefa')
  if (!inteiroEntre(tarefa.hora, 0, 23) || !inteiroEntre(tarefa.minuto, 0, 59)) {
    throw new ErroApi('backend', 'O horário precisa ficar entre 00:00 e 23:59.')
  }
  const base = {
    id: tarefa.id,
    nome,
    hora: tarefa.hora,
    minuto: tarefa.minuto,
    dias: validarDias(tarefa.dias),
    avisar: Boolean(tarefa.avisar),
    pularComJogadores: Boolean(tarefa.pularComJogadores),
    ativa: Boolean(tarefa.ativa),
  }
  switch (tarefa.tipo) {
    case 'reiniciar':
    case 'backup':
      return { ...base, tipo: tarefa.tipo }
    case 'mensagem':
      return {
        ...base,
        tipo: 'mensagem',
        texto: textoLivre(tarefa.texto, MAXIMO_MENSAGEM, 'Mensagem'),
      }
    case 'comando':
      return { ...base, tipo: 'comando', comando: normalizar(tarefa.comando) }
    default:
      throw new ErroApi('backend', 'Tipo de tarefa inválido.')
  }
}

function incluiDia(dias: DiasTarefa, diaDaSemana: number): boolean {
  switch (dias.modo) {
    case 'todos':
      return true
    case 'uteis':
      return diaDaSemana >= 1 && diaDaSemana <= 5
    case 'fimDeSemana':
      return diaDaSemana === 0 || diaDaSemana === 6
    case 'escolhidos':
      return dias.dias.includes(diaDaSemana)
  }
}

const dois = (n: number) => String(n).padStart(2, '0')

/** Próxima execução depois de `depois`, no horário local, como `servidor::agenda::proxima`. */
export function proximaExecucao(tarefa: Tarefa, depois: Date): string | null {
  for (let dias = 0; dias <= 7; dias++) {
    const quando = new Date(depois)
    quando.setDate(quando.getDate() + dias)
    quando.setHours(tarefa.hora, tarefa.minuto, 0, 0)
    if (quando > depois && incluiDia(tarefa.dias, quando.getDay())) {
      return `${quando.getFullYear()}-${dois(quando.getMonth() + 1)}-${dois(quando.getDate())}T${dois(tarefa.hora)}:${dois(tarefa.minuto)}`
    }
  }
  return null
}

/** Agenda do modo simulado: guarda em memória, sem rodar nada. */
export function criarAgendaSimulada(normalizar: (c: string) => string, agora = () => new Date()) {
  let tarefas: Tarefa[] = []
  let vigia: ConfigVigia = { reiniciar: true, maximoPorHora: 3 }
  const execucoes: ExecucaoTarefa[] = [
    {
      quando: '2026-12-14T06:00',
      tarefa: 1,
      nome: 'Reinício diário',
      resultado: 'concluida',
      detalhe: 'servidor reiniciado',
    },
    {
      quando: '2026-12-14T03:00',
      tarefa: 2,
      nome: 'Backup da madrugada',
      resultado: 'pulada',
      detalhe: 'jogadores online',
    },
  ]
  const naTela = (t: Tarefa): TarefaNaTela => ({
    ...t,
    proxima: t.ativa ? proximaExecucao(t, agora()) : null,
  })
  return {
    listarTarefas: async () => tarefas.map(naTela),
    salvarTarefa: async (tarefa: Tarefa) => {
      const valida = validarTarefa(tarefa, normalizar)
      if (valida.id === 0) {
        if (tarefas.length >= MAXIMO_TAREFAS) {
          throw new ErroApi('backend', `O painel guarda no máximo ${MAXIMO_TAREFAS} tarefas.`)
        }
        const nova = { ...valida, id: Math.max(0, ...tarefas.map((t) => t.id)) + 1 }
        tarefas = [...tarefas, nova]
        return naTela(nova)
      }
      if (!tarefas.some((t) => t.id === valida.id)) {
        throw new ErroApi('backend', 'Essa tarefa não existe mais.')
      }
      tarefas = tarefas.map((t) => (t.id === valida.id ? valida : t))
      return naTela(valida)
    },
    apagarTarefa: async (id: number) => {
      if (!tarefas.some((t) => t.id === id)) {
        throw new ErroApi('backend', 'Essa tarefa não existe mais.')
      }
      tarefas = tarefas.filter((t) => t.id !== id)
    },
    execucoesAgenda: async (limite: number) => {
      const n = Number.isInteger(limite) ? Math.min(Math.max(limite, 1), 500) : 1
      return execucoes.slice(0, n).map((e) => ({ ...e }))
    },
    obterConfigVigia: async () => ({ ...vigia }),
    salvarConfigVigia: async (config: ConfigVigia) => {
      vigia = validarConfigVigia(config)
      return { ...vigia }
    },
  }
}

/** Mesma faixa de `servidor::vigia::validar`. */
export const TENTATIVAS_MINIMO = 1
export const TENTATIVAS_MAXIMO = 10

/** Valida como `servidor::vigia::validar`. */
export function validarConfigVigia(config: ConfigVigia): ConfigVigia {
  if (!inteiroEntre(config?.maximoPorHora, TENTATIVAS_MINIMO, TENTATIVAS_MAXIMO)) {
    throw new ErroApi(
      'backend',
      `O máximo de tentativas por hora vai de ${TENTATIVAS_MINIMO} a ${TENTATIVAS_MAXIMO}.`,
    )
  }
  if (typeof config.reiniciar !== 'boolean') {
    throw new ErroApi('backend', 'Configuração inválida.')
  }
  return { reiniciar: config.reiniciar, maximoPorHora: config.maximoPorHora }
}
