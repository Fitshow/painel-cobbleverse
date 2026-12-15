import { useCallback, useEffect, useState } from 'react'

import {
  obterBackend,
  type AcaoChunky,
  type AcaoLedger,
  type CentroChunky,
  type EstadoServidor,
  type FiltroLedger,
  type NovaSeed,
  type OrigemLocalizar,
  type ProgressoChunky,
  type StatusBlueMap,
  type TipoLocalizar,
} from '@/shared/api'
import { useToasts } from '@/shared/ui'

/** Enquanto o Chunky gera, a tela lê o progresso a cada 2 s. */
export const INTERVALO_CHUNKY = 2_000
/** O status do BlueMap é lido de novo a cada 30 s. */
export const INTERVALO_BLUEMAP = 30_000
/** Nome do mundo quando o `server.properties` não diz (o padrão do Minecraft). */
export const MUNDO_PADRAO = 'world'

/** Dados da tela Mundo: nome do mundo, estado do servidor, jogadores, Chunky e BlueMap. */
export function useMundo() {
  const { mostrar } = useToasts()
  const [mundo, setMundo] = useState(MUNDO_PADRAO)
  const [estado, setEstado] = useState<EstadoServidor | null>(null)
  const [jogadores, setJogadores] = useState<string[]>([])
  const [chunky, setChunky] = useState<ProgressoChunky | null>(null)
  const [blueMap, setBlueMap] = useState<StatusBlueMap | null>(null)

  const lerMundo = useCallback(async () => {
    try {
      const b = await obterBackend()
      const config = await b.obterConfig()
      const props = await b.lerPropriedades(config.pastaServidor)
      setMundo(props['level-name']?.trim() || MUNDO_PADRAO)
    } catch {
      setMundo(MUNDO_PADRAO)
    }
  }, [])

  const lerBlueMap = useCallback(async () => {
    try {
      setBlueMap(await (await obterBackend()).statusBlueMap())
    } catch {
      setBlueMap(null)
    }
  }, [])

  useEffect(() => {
    let ativo = true
    const cancelar: (() => void)[] = []
    void (async () => {
      try {
        const b = await obterBackend()
        const ouvir = await Promise.all([
          b.ouvir('servidor://estado', (novo) => setEstado(novo)),
          b.ouvir('jogadores://mudou', (lista) => setJogadores(lista.map((j) => j.nome))),
        ])
        if (!ativo) return ouvir.forEach((c) => c())
        cancelar.push(...ouvir)
        const [status, progresso] = await Promise.all([
          b.estadoServidor(),
          b.estadoChunky().catch(() => null),
        ])
        if (!ativo) return
        setEstado(status.estado)
        setChunky(progresso)
      } catch {
        // Sem backend: a tela mostra cada bloco sem dados.
      }
      await Promise.all([lerMundo(), lerBlueMap()])
    })()
    const timer = setInterval(() => void lerBlueMap(), INTERVALO_BLUEMAP)
    return () => {
      ativo = false
      clearInterval(timer)
      cancelar.forEach((c) => c())
    }
  }, [lerMundo, lerBlueMap])

  const gerando = chunky?.situacao === 'rodando'
  useEffect(() => {
    if (!gerando) return
    let ativo = true
    const timer = setInterval(() => {
      void (async () => {
        try {
          const novo = await (await obterBackend()).estadoChunky()
          if (!ativo) return
          setChunky(novo)
          if (novo.situacao === 'concluido') mostrar('sucesso', 'Pré-geração concluída.')
        } catch {
          // Tenta de novo no próximo intervalo.
        }
      })()
    }, INTERVALO_CHUNKY)
    return () => {
      ativo = false
      clearInterval(timer)
    }
  }, [gerando, mostrar])

  const iniciarChunky = useCallback(async (centro: CentroChunky, raio: number) => {
    setChunky(await (await obterBackend()).chunkyIniciar(centro, raio))
  }, [])

  const acaoChunky = useCallback(async (acao: AcaoChunky) => {
    setChunky(await (await obterBackend()).chunkyAcao(acao))
  }, [])

  const abrirBlueMap = useCallback(async () => {
    await (await obterBackend()).abrirBlueMap()
  }, [])

  const catalogo = useCallback(
    async (tipo: TipoLocalizar) =>
      (await obterBackend()).catalogo(tipo === 'bioma' ? 'bioma' : 'estrutura'),
    [],
  )

  const localizar = useCallback(
    async (tipo: TipoLocalizar, id: string, origem: OrigemLocalizar) =>
      (await obterBackend()).localizar(tipo, id, origem),
    [],
  )

  const buscarLedger = useCallback(
    async (filtro: FiltroLedger, horas: number, acoes: AcaoLedger[]) =>
      (await obterBackend()).buscarLedger(filtro, horas, acoes),
    [],
  )

  const resetar = useCallback(
    async (confirmacao: string, seed: NovaSeed) => {
      const r = await (await obterBackend()).resetarMundo(confirmacao, seed)
      mostrar(
        'sucesso',
        `Mundo resetado. O antigo ficou em ${r.mundoAntigo}; o novo é gerado no próximo início.`,
      )
    },
    [mostrar],
  )

  return {
    mundo,
    servidorDesligado: estado === 'desligado' || estado === 'travou',
    servidorOnline: estado === 'online',
    jogadores,
    chunky,
    blueMap,
    iniciarChunky,
    acaoChunky,
    abrirBlueMap,
    catalogo,
    localizar,
    buscarLedger,
    resetar,
  }
}
