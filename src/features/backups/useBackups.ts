import { useCallback, useEffect, useRef, useState } from 'react'

import {
  normalizarErro,
  obterBackend,
  type ConfigTextile,
  type EstadoBackup,
  type EstadoServidor,
  type ProgressoRestauracao,
} from '@/shared/api'
import { useToasts } from '@/shared/ui'

import type { DadosBackups, SituacaoBackups } from './TelaBackups'

/** Enquanto um backup roda, a tela confere o estado a cada 2 s. */
export const INTERVALO_BACKUP = 2_000

export const AVISO_DISCO =
  'O disco tem menos de 10 GB livres. Apague backups antigos ou libere espaço.'

/** Dados da tela Backups e as ações, com os toasts de sucesso e de aviso. */
export function useBackups() {
  const { mostrar } = useToasts()
  const [dados, setDados] = useState<DadosBackups | null>(null)
  const [erro, setErro] = useState<unknown>(null)
  const [estadoServidor, setEstadoServidor] = useState<EstadoServidor | null>(null)
  const [backup, setBackup] = useState<EstadoBackup>({ estado: 'ocioso' })
  const [progresso, setProgresso] = useState<ProgressoRestauracao | null>(null)
  const avisouDisco = useRef(false)

  const recarregar = useCallback(async () => {
    try {
      const b = await obterBackend()
      const [backups, espaco, textile] = await Promise.all([
        b.listarBackups(),
        b.espacoBackups(),
        b.obterConfigTextile(),
      ])
      setDados({ backups, espaco, textile })
      setErro(null)
      if (espaco.poucoEspaco && !avisouDisco.current) {
        avisouDisco.current = true
        mostrar('aviso', AVISO_DISCO)
      }
    } catch (e) {
      setErro(e)
    }
  }, [mostrar])

  useEffect(() => {
    let ativo = true
    const cancelar: (() => void)[] = []
    void (async () => {
      await recarregar()
      try {
        const b = await obterBackend()
        const ouvir = await Promise.all([
          b.ouvir('servidor://estado', (novo) => setEstadoServidor(novo)),
          b.ouvir('backup://restauracao', (p) => setProgresso(p)),
        ])
        if (!ativo) return ouvir.forEach((c) => c())
        cancelar.push(...ouvir)
        const [status, andamento] = await Promise.all([b.estadoServidor(), b.estadoBackup()])
        if (!ativo) return
        setEstadoServidor(status.estado)
        if (andamento.estado === 'emAndamento') setBackup(andamento)
      } catch {
        // Sem backend, a lista já mostra o erro.
      }
    })()
    return () => {
      ativo = false
      cancelar.forEach((c) => c())
    }
  }, [recarregar])

  const emAndamento = backup.estado === 'emAndamento'
  useEffect(() => {
    if (!emAndamento) return
    let ativo = true
    const timer = setInterval(() => {
      void (async () => {
        try {
          const novo = await (await obterBackend()).estadoBackup()
          if (!ativo || novo.estado === 'emAndamento') return
          setBackup(novo)
          if (novo.estado === 'concluido') {
            mostrar('sucesso', 'Backup concluído.')
            await recarregar()
          } else if (novo.estado === 'erro') {
            mostrar('aviso', `O backup falhou: ${novo.mensagem}`)
          }
        } catch {
          // Tenta de novo no próximo intervalo.
        }
      })()
    }, INTERVALO_BACKUP)
    return () => {
      ativo = false
      clearInterval(timer)
    }
  }, [emAndamento, mostrar, recarregar])

  const fazerBackup = useCallback(async (comentario: string) => {
    const novo = await (await obterBackend()).fazerBackup(comentario || undefined)
    setBackup(novo)
  }, [])

  const apagar = useCallback(
    async (arquivo: string) => {
      await (await obterBackend()).apagarBackup(arquivo)
      mostrar('sucesso', 'Backup apagado.')
      await recarregar()
    },
    [mostrar, recarregar],
  )

  const restaurar = useCallback(
    async (arquivo: string) => {
      setProgresso(null)
      try {
        const resultado = await (await obterBackend()).restaurarBackup(arquivo)
        mostrar(
          'sucesso',
          resultado.mundoAnterior
            ? `Backup restaurado. O mundo anterior ficou em ${resultado.mundoAnterior}.`
            : 'Backup restaurado.',
        )
      } finally {
        setProgresso(null)
      }
      await recarregar()
    },
    [mostrar, recarregar],
  )

  const salvarTextile = useCallback(
    async (config: ConfigTextile) => {
      try {
        mostrar('sucesso', await (await obterBackend()).salvarConfigTextile(config))
        await recarregar()
      } catch (e) {
        mostrar('erro', `Não foi possível salvar a configuração: ${normalizarErro(e).message}`)
      }
    },
    [mostrar, recarregar],
  )

  const abrirPasta = useCallback(async () => {
    try {
      await (await obterBackend()).abrirPastaBackups()
    } catch (e) {
      mostrar('erro', normalizarErro(e).message)
    }
  }, [mostrar])

  const situacao: SituacaoBackups = erro
    ? { tipo: 'erro', erro }
    : dados
      ? { tipo: 'pronto', dados }
      : { tipo: 'carregando' }

  return {
    situacao,
    servidorDesligado: estadoServidor === 'desligado' || estadoServidor === 'travou',
    backupEmAndamento: emAndamento,
    progresso,
    recarregar,
    fazerBackup,
    apagar,
    restaurar,
    salvarTextile,
    abrirPasta,
  }
}
