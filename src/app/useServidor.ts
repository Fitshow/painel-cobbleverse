import { useCallback, useEffect, useRef, useState } from 'react'

import { ErroApi, obterBackend, type Backend, type EstadoServidor } from '@/shared/api'
import { useToasts } from '@/shared/ui'

/** De quanto em quanto tempo o tempo ligado é redesenhado. */
export const INTERVALO_TEMPO_LIGADO = 30_000

/** De quanto em quanto tempo o TPS é atualizado (a coleta do backend é a cada 5 s). */
export const INTERVALO_TPS = 5_000

/** Máximo de jogadores do Minecraft quando o `server.properties` não diz outro. */
const MAXIMO_PADRAO = 20

/** Porta do Minecraft quando o `server.properties` não diz outra. */
const PORTA_PADRAO = 25565

/** Número inteiro positivo de uma propriedade, ou `undefined`. */
function inteiro(texto: string | undefined, maximo: number): number | undefined {
  const n = Number(texto)
  return Number.isInteger(n) && n > 0 && n <= maximo ? n : undefined
}

export interface ServidorNaTela {
  estado: EstadoServidor
  /** Segundos ligado agora (estimado a partir da última resposta do backend). */
  tempoLigado?: number
  jogadores?: { online: number; maximo: number }
  /** TPS da última coleta do Spark, só com o servidor Online. */
  tps?: number
  /** `IP:porta` da Radmin, se o adaptador estiver ligado. */
  enderecoRadmin?: string
  iniciar: () => Promise<void>
  parar: () => Promise<void>
  reiniciar: () => Promise<void>
  /** Lê de novo o `server.properties` (máximo de jogadores e porta), depois de salvar. */
  recarregarPropriedades: () => void
}

function mensagem(erro: unknown): string {
  return erro instanceof ErroApi ? erro.message : 'Algo deu errado ao falar com o servidor.'
}

/** Estado do servidor, jogadores e IP da Radmin vindos do backend, e as ações da Topbar. */
export function useServidor(): ServidorNaTela {
  const { mostrar } = useToasts()
  const [estado, setEstado] = useState<EstadoServidor>('desligado')
  const [ligadoDesde, setLigadoDesde] = useState<number | null>(null)
  const [online, setOnline] = useState(0)
  const [maximo, setMaximo] = useState(MAXIMO_PADRAO)
  const [porta, setPorta] = useState(PORTA_PADRAO)
  const [ipRadmin, setIpRadmin] = useState<string>()
  const [tps, setTps] = useState<number | null>(null)
  const [agora, setAgora] = useState(() => Date.now())
  const backend = useRef<Backend | null>(null)

  const atualizarStatus = useCallback(async (b: Backend) => {
    const status = await b.estadoServidor()
    const momento = Date.now()
    setEstado(status.estado)
    setAgora(momento)
    setLigadoDesde(
      typeof status.segundosLigado === 'number' ? momento - status.segundosLigado * 1000 : null,
    )
  }, [])

  // Lido a cada troca de estado (o servidor pega o arquivo ao iniciar) e depois de salvar.
  const lerPropriedades = useCallback(async (b: Backend) => {
    const props = await b.lerPropriedades((await b.obterConfig()).pastaServidor)
    setMaximo(inteiro(props['max-players'], Number.MAX_SAFE_INTEGER) ?? MAXIMO_PADRAO)
    setPorta(inteiro(props['server-port'], 65535) ?? PORTA_PADRAO)
  }, [])

  const recarregarPropriedades = useCallback(() => {
    if (backend.current) lerPropriedades(backend.current).catch(() => {})
  }, [lerPropriedades])

  useEffect(recarregarPropriedades, [estado, recarregarPropriedades])

  useEffect(() => {
    let ativo = true
    const cancelar: (() => void)[] = []
    void (async () => {
      let b: Backend
      try {
        b = await obterBackend()
      } catch {
        return
      }
      if (!ativo) return
      backend.current = b
      const ouvir = await Promise.all([
        b.ouvir('servidor://estado', (novo) => {
          setEstado(novo)
          if (novo === 'online') {
            const momento = Date.now()
            setAgora(momento)
            setLigadoDesde(momento)
          }
          if (novo === 'desligado' || novo === 'travou') {
            setLigadoDesde(null)
            setOnline(0)
          }
        }),
        b.ouvir('jogadores://mudou', (lista) => setOnline(lista.length)),
      ]).catch(() => [])
      if (!ativo) {
        ouvir.forEach((c) => c())
        return
      }
      cancelar.push(...ouvir)
      await atualizarStatus(b).catch(() => {})
      b.enderecosRede()
        .then((e) => ativo && setIpRadmin(e.radmin ?? undefined))
        .catch(() => {})
      lerPropriedades(b).catch(() => {})
    })()
    const relogio = setInterval(() => setAgora(Date.now()), INTERVALO_TEMPO_LIGADO)
    return () => {
      ativo = false
      clearInterval(relogio)
      cancelar.forEach((c) => c())
    }
  }, [atualizarStatus, lerPropriedades])

  // TPS real na Topbar: a última coleta das métricas, enquanto o servidor estiver Online.
  useEffect(() => {
    if (estado !== 'online') return
    let ativo = true
    const buscar = () => {
      backend.current
        ?.metricasAtuais()
        .then((ponto) => ativo && setTps(ponto?.tps ?? null))
        .catch(() => ativo && setTps(null))
    }
    buscar()
    const timer = setInterval(buscar, INTERVALO_TPS)
    return () => {
      ativo = false
      clearInterval(timer)
    }
  }, [estado])

  const iniciar = useCallback(async () => {
    if (!backend.current) return
    try {
      await backend.current.iniciarServidor()
    } catch (erro) {
      mostrar('erro', mensagem(erro))
    }
  }, [mostrar])

  /** Devolve `true` se o servidor parou. */
  const pararEsperando = useCallback(async () => {
    if (!backend.current) return false
    try {
      const parou = await backend.current.pararServidor()
      if (!parou) {
        mostrar('aviso', 'O servidor não parou em 60 s. Tente de novo ou force a parada.')
      }
      return parou
    } catch (erro) {
      mostrar('erro', mensagem(erro))
      return false
    }
  }, [mostrar])

  const parar = useCallback(async () => {
    await pararEsperando()
  }, [pararEsperando])

  const reiniciar = useCallback(async () => {
    if (await pararEsperando()) await iniciar()
  }, [pararEsperando, iniciar])

  const rodando = estado === 'online' || estado === 'iniciando' || estado === 'parando'
  return {
    estado,
    tempoLigado:
      ligadoDesde === null ? undefined : Math.max(0, Math.floor((agora - ligadoDesde) / 1000)),
    jogadores: rodando ? { online, maximo } : undefined,
    tps: estado === 'online' && tps !== null ? tps : undefined,
    enderecoRadmin: ipRadmin && `${ipRadmin}:${porta}`,
    iniciar,
    parar,
    reiniciar,
    recarregarPropriedades,
  }
}
