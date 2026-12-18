import { useCallback, useEffect, useRef, useState } from 'react'

import {
  obterBackend,
  type Acao,
  type Backend,
  type EstadoServidor,
  type PontoMetricas,
  type ResumoInicio,
  type ResumoOnline,
  type TarefaNaTela,
} from '@/shared/api'
import { useAcao, useToasts } from '@/shared/ui'

import { ACOES_NA_TELA, montarDados } from './dados'
import type { DadosInicio } from './tipos'

/** Jogadores, métricas, agenda e histórico são relidos a cada 5 s (a coleta do backend é de 5 s). */
export const INTERVALO_INICIO = 5_000

/** Enquanto um backup roda, a tela confere o estado a cada 2 s. */
export const INTERVALO_BACKUP_INICIO = 2_000

export type SituacaoInicio =
  { tipo: 'carregando' } | { tipo: 'erro'; erro: unknown } | { tipo: 'pronto'; dados: DadosInicio }

interface Rapidos {
  estado: EstadoServidor
  online: ResumoOnline
  metricas: PontoMetricas | null
  tarefas: TarefaNaTela[]
  historico: Acao[]
}

/** O que muda a toda hora. O resumo (versões, disco, backups) roda o `java -version` e fica fora. */
async function lerRapidos(b: Backend): Promise<Rapidos> {
  const [status, online, tarefas, historico, metricas] = await Promise.all([
    b.estadoServidor(),
    b.jogadoresOnline(),
    b.listarTarefas(),
    b.listarHistorico(ACOES_NA_TELA),
    b.metricasAtuais().catch(() => null),
  ])
  return { estado: status.estado, online, tarefas, historico, metricas }
}

/** Dados da tela Início, atualizados a cada 5 s e pelos eventos, e o Fazer backup agora. */
export function useInicio() {
  const { mostrar } = useToasts()
  const [resumo, setResumo] = useState<ResumoInicio | null>(null)
  const [rapidos, setRapidos] = useState<Rapidos | null>(null)
  const [maximoPropriedades, setMaximoPropriedades] = useState<number | null>(null)
  const [erro, setErro] = useState<unknown>(null)
  const [emAndamento, setEmAndamento] = useState(false)
  const [agora, setAgora] = useState(() => new Date())
  const ativo = useRef(true)

  const atualizarRapidos = useCallback(async () => {
    const novos = await lerRapidos(await obterBackend())
    if (!ativo.current) return
    setRapidos(novos)
    setAgora(new Date())
  }, [])

  const atualizarResumo = useCallback(async () => {
    const novo = await (await obterBackend()).resumoInicio()
    if (ativo.current) setResumo(novo)
  }, [])

  const recarregar = useCallback(async () => {
    try {
      await Promise.all([atualizarResumo(), atualizarRapidos()])
      if (ativo.current) setErro(null)
    } catch (e) {
      if (ativo.current) setErro(e)
    }
  }, [atualizarResumo, atualizarRapidos])

  useEffect(() => {
    ativo.current = true
    const cancelar: (() => void)[] = []
    void (async () => {
      await recarregar()
      try {
        const b = await obterBackend()
        const ouvir = await Promise.all([
          b.ouvir('servidor://estado', () => {
            // Ligou, parou ou travou: jogadores, métricas e memória mudam juntos.
            void atualizarRapidos().catch(() => {})
            void atualizarResumo().catch(() => {})
          }),
          b.ouvir('jogadores://mudou', (jogadores) =>
            setRapidos((r) => r && { ...r, online: { ...r.online, jogadores } }),
          ),
        ])
        if (!ativo.current) return ouvir.forEach((c) => c())
        cancelar.push(...ouvir)
        const andamento = await b.estadoBackup()
        if (ativo.current && andamento.estado === 'emAndamento') setEmAndamento(true)
        const config = await b.obterConfig()
        const n = Number((await b.lerPropriedades(config.pastaServidor))['max-players'])
        if (ativo.current && Number.isInteger(n) && n > 0) setMaximoPropriedades(n)
      } catch {
        // Sem backend, a tela já mostra o erro; sem server.properties, fica o máximo padrão.
      }
    })()
    const timer = setInterval(() => void atualizarRapidos().catch(() => {}), INTERVALO_INICIO)
    return () => {
      ativo.current = false
      clearInterval(timer)
      cancelar.forEach((c) => c())
    }
  }, [recarregar, atualizarRapidos, atualizarResumo])

  useEffect(() => {
    if (!emAndamento) return
    const timer = setInterval(() => {
      void (async () => {
        try {
          const novo = await (await obterBackend()).estadoBackup()
          if (!ativo.current || novo.estado === 'emAndamento') return
          setEmAndamento(false)
          if (novo.estado === 'concluido') {
            mostrar('sucesso', 'Backup concluído.')
            await atualizarResumo()
          } else if (novo.estado === 'erro') {
            mostrar('aviso', `O backup falhou: ${novo.mensagem}`)
          }
        } catch {
          // Tenta de novo no próximo intervalo.
        }
      })()
    }, INTERVALO_BACKUP_INICIO)
    return () => clearInterval(timer)
  }, [emAndamento, mostrar, atualizarResumo])

  const executarBackup = useCallback(async () => (await obterBackend()).fazerBackup(), [])
  const backup = useAcao({
    executar: executarBackup,
    sucesso: 'Backup iniciado.',
    falha: 'Não foi possível fazer o backup',
  })

  const fazerBackup = useCallback(async () => {
    if (emAndamento) return
    const resultado = await backup.rodar()
    if (resultado.ok && resultado.valor.estado === 'emAndamento') setEmAndamento(true)
  }, [backup, emAndamento])

  const situacao: SituacaoInicio =
    resumo && rapidos
      ? {
          tipo: 'pronto',
          dados: montarDados({ ...rapidos, resumo, maximoPropriedades }, agora),
        }
      : erro
        ? { tipo: 'erro', erro }
        : { tipo: 'carregando' }

  return {
    situacao,
    backupEmAndamento: emAndamento || backup.carregando,
    fazerBackup,
    recarregar,
  }
}
