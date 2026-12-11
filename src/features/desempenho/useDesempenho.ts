import { useCallback, useEffect, useState } from 'react'

import {
  normalizarErro,
  obterBackend,
  type EstadoRelatorioSpark,
  type EstadoServidor,
  type PontoMetricas,
  type SerieMetricas,
} from '@/shared/api'
import { useToasts } from '@/shared/ui'

import { periodoDoBackend, recortar, type PeriodoTela } from './dados'
import type { SituacaoDesempenho } from './TelaDesempenho'

/** A coleta do backend é a cada 5 s; a tela pede no mesmo ritmo. */
export const INTERVALO_METRICAS = 5_000
/** Enquanto o relatório roda, a tela confere o estado a cada segundo (contagem regressiva). */
export const INTERVALO_RELATORIO = 1_000

function nucleosDoPc(): number {
  const n = typeof navigator === 'undefined' ? 0 : navigator.hardwareConcurrency
  return Number.isInteger(n) && n > 0 ? n : 1
}

interface Medidas {
  atual: PontoMetricas | null
  serie: SerieMetricas
}

/** Estado do servidor, métricas do período (a cada 5 s) e a memória máxima configurada. */
export function useMetricas(periodo: PeriodoTela) {
  const [estadoServidor, setEstadoServidor] = useState<EstadoServidor | null>(null)
  const [medidas, setMedidas] = useState<Medidas | null>(null)
  const [erro, setErro] = useState<unknown>(null)
  const [memoriaMaximaBytes, setMemoriaMaxima] = useState<number | null>(null)
  const [tentativa, setTentativa] = useState(0)

  useEffect(() => {
    let ativo = true
    let parar: (() => void) | undefined
    void (async () => {
      try {
        const b = await obterBackend()
        const cancelar = await b.ouvir('servidor://estado', (novo) => setEstadoServidor(novo))
        if (!ativo) return cancelar()
        parar = cancelar
        b.resumoInicio()
          .then((r) => ativo && setMemoriaMaxima(r.memoriaMaximaBytes))
          .catch(() => {})
        const status = await b.estadoServidor()
        if (ativo) setEstadoServidor(status.estado)
      } catch (e) {
        if (ativo) setErro(e)
      }
    })()
    return () => {
      ativo = false
      parar?.()
    }
  }, [tentativa])

  const online = estadoServidor === 'online'
  useEffect(() => {
    if (!online) return
    let ativo = true
    async function buscar() {
      try {
        const b = await obterBackend()
        const [atual, serie] = await Promise.all([
          b.metricasAtuais(),
          b.serieMetricas(periodoDoBackend(periodo)),
        ])
        if (!ativo) return
        setMedidas({ atual, serie: recortar(serie, periodo, Date.now() / 1000) })
        setErro(null)
      } catch (e) {
        if (ativo) setErro(e)
      }
    }
    void buscar()
    const timer = setInterval(buscar, INTERVALO_METRICAS)
    return () => {
      ativo = false
      clearInterval(timer)
    }
  }, [online, periodo, tentativa])

  let situacao: SituacaoDesempenho
  if (erro) situacao = { tipo: 'erro', erro }
  else if (estadoServidor === null) situacao = { tipo: 'carregando' }
  else if (!online) situacao = { tipo: 'desligado' }
  else if (!medidas) situacao = { tipo: 'carregando' }
  else
    situacao = { tipo: 'pronto', dados: { ...medidas, memoriaMaximaBytes, nucleos: nucleosDoPc() } }

  const tentarDeNovo = useCallback(() => {
    setErro(null)
    setTentativa((n) => n + 1)
  }, [])

  return { situacao, tentarDeNovo }
}

/** Relatório do Spark: gerar, acompanhar a contagem e abrir o link quando ficar pronto. */
export function useRelatorioSpark() {
  const { mostrar } = useToasts()
  const [relatorio, setRelatorio] = useState<EstadoRelatorioSpark>({ estado: 'ocioso' })
  const [agora, setAgora] = useState(() => Date.now())

  useEffect(() => {
    let ativo = true
    obterBackend()
      .then((b) => b.estadoRelatorioSpark())
      .then((r) => ativo && setRelatorio(r))
      .catch(() => {})
    return () => {
      ativo = false
    }
  }, [])

  const emAndamento = relatorio.estado === 'emAndamento'
  useEffect(() => {
    if (!emAndamento) return
    let ativo = true
    const timer = setInterval(() => {
      setAgora(Date.now())
      obterBackend()
        .then((b) => b.estadoRelatorioSpark())
        .then((r) => ativo && setRelatorio(r))
        .catch(() => {})
    }, INTERVALO_RELATORIO)
    return () => {
      ativo = false
      clearInterval(timer)
    }
  }, [emAndamento])

  const gerar = useCallback(async () => {
    try {
      const novo = await (await obterBackend()).gerarRelatorioSpark()
      setAgora(Date.now())
      setRelatorio(novo)
    } catch (e) {
      mostrar('erro', `Não foi possível gerar o relatório: ${normalizarErro(e).message}`)
    }
  }, [mostrar])

  const abrir = useCallback(async () => {
    try {
      await (await obterBackend()).abrirRelatorioSpark()
    } catch (e) {
      mostrar('erro', `Não foi possível abrir o relatório: ${normalizarErro(e).message}`)
    }
  }, [mostrar])

  const faltam =
    relatorio.estado === 'emAndamento'
      ? Math.max(0, relatorio.desde + relatorio.segundos - Math.floor(agora / 1000))
      : null

  return { relatorio, faltam, gerar, abrir }
}
