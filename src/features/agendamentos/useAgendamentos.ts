import { useCallback, useEffect, useState } from 'react'

import {
  normalizarErro,
  obterBackend,
  type ConfigVigia,
  type ExecucaoTarefa,
  type Tarefa,
  type TarefaNaTela,
} from '@/shared/api'
import { useToasts } from '@/shared/ui'

/** Quantas execuções a tela mostra. */
export const EXECUCOES_NA_TELA = 8
/** De quanto em quanto tempo a tela relê as tarefas e as execuções. */
export const INTERVALO_ATUALIZAR = 15_000

export interface DadosAgendamentos {
  tarefas: TarefaNaTela[]
  execucoes: ExecucaoTarefa[]
  vigia: ConfigVigia
}

export type SituacaoAgendamentos =
  | { tipo: 'carregando' }
  | { tipo: 'erro'; erro: unknown }
  | { tipo: 'pronto'; dados: DadosAgendamentos }

/** Dados da tela Agendamentos e as ações, com os toasts. */
export function useAgendamentos() {
  const { mostrar } = useToasts()
  const [dados, setDados] = useState<DadosAgendamentos | null>(null)
  const [erro, setErro] = useState<unknown>(null)

  const recarregar = useCallback(async () => {
    try {
      const b = await obterBackend()
      const [tarefas, execucoes, vigia] = await Promise.all([
        b.listarTarefas(),
        b.execucoesAgenda(EXECUCOES_NA_TELA),
        b.obterConfigVigia(),
      ])
      setDados({ tarefas, execucoes, vigia })
      setErro(null)
    } catch (e) {
      setErro(e)
    }
  }, [])

  useEffect(() => {
    void (async () => {
      await recarregar()
    })()
    // O agendador roda no Rust; a tela confere de tempos em tempos para mostrar as execuções
    // novas e a próxima de cada tarefa sem precisar sair e voltar.
    const relogio = setInterval(() => void recarregar(), INTERVALO_ATUALIZAR)
    return () => clearInterval(relogio)
  }, [recarregar])

  /** Cria ou altera; o erro volta para o formulário mostrar. */
  const salvar = useCallback(
    async (tarefa: Tarefa) => {
      const salva = await (await obterBackend()).salvarTarefa(tarefa)
      mostrar('sucesso', tarefa.id === 0 ? 'Tarefa criada.' : 'Tarefa salva.')
      await recarregar()
      return salva
    },
    [mostrar, recarregar],
  )

  const alternar = useCallback(
    async (tarefa: TarefaNaTela, ativa: boolean) => {
      const semProxima: Tarefa & { proxima?: string | null } = { ...tarefa, ativa }
      delete semProxima.proxima
      try {
        await (await obterBackend()).salvarTarefa(semProxima)
        mostrar('sucesso', ativa ? `${tarefa.nome} voltou a rodar.` : `${tarefa.nome} pausada.`)
        await recarregar()
      } catch (e) {
        mostrar('erro', normalizarErro(e).message)
      }
    },
    [mostrar, recarregar],
  )

  const apagar = useCallback(
    async (id: number) => {
      await (await obterBackend()).apagarTarefa(id)
      mostrar('sucesso', 'Tarefa apagada.')
      await recarregar()
    },
    [mostrar, recarregar],
  )

  const salvarVigia = useCallback(
    async (config: ConfigVigia) => {
      try {
        await (await obterBackend()).salvarConfigVigia(config)
        mostrar('sucesso', 'Configuração salva. Vale a partir do próximo travamento.')
        await recarregar()
      } catch (e) {
        mostrar('erro', `Não foi possível salvar: ${normalizarErro(e).message}`)
      }
    },
    [mostrar, recarregar],
  )

  /** Como o comando vai ser enviado, depois da mesma normalização do Rust. */
  const validarComando = useCallback(
    async (comando: string) => (await obterBackend()).validarComando(comando),
    [],
  )

  const situacao: SituacaoAgendamentos = erro
    ? { tipo: 'erro', erro }
    : dados
      ? { tipo: 'pronto', dados }
      : { tipo: 'carregando' }

  return { situacao, recarregar, salvar, alternar, apagar, salvarVigia, validarComando }
}
