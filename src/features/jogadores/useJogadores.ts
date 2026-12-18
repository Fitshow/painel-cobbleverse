import { useCallback, useEffect, useRef, useState } from 'react'

import {
  obterBackend,
  type AcaoJogador,
  type EstadoServidor,
  type Jogador,
  type ListasJogadores,
  type ModoJogo,
  type ResumoSessoes,
} from '@/shared/api'
import { useAcao, useToasts } from '@/shared/ui'

import { acaoDaLista, historicoComWhitelist, textoSucesso } from './dados'
import { textoModoMudou } from './modos'
import type { DadosJogadores, ListaEditavel } from './tipos'

export type SituacaoJogadores =
  | { tipo: 'carregando' }
  | { tipo: 'erro'; erro: unknown }
  | { tipo: 'pronto'; dados: DadosJogadores }

interface Lido {
  listas: ListasJogadores
  online: Jogador[]
  semana: ResumoSessoes[]
  whitelistLigada: boolean
}

/** Listas, online, semana e whitelist do backend, as mudanças de lista e o interruptor. */
export function useJogadores() {
  const { mostrar } = useToasts()
  const [lido, setLido] = useState<Lido | null>(null)
  const [estado, setEstado] = useState<EstadoServidor>('desligado')
  const [erro, setErro] = useState<unknown>(null)
  const ativo = useRef(true)

  const recarregar = useCallback(async () => {
    try {
      const b = await obterBackend()
      const [listas, online, semana, status, propriedades] = await Promise.all([
        b.listasJogadores(),
        b.jogadoresOnline(),
        b.historicoSessoes(),
        b.estadoServidor(),
        b.obterConfig().then((c) => b.lerPropriedades(c.pastaServidor)),
      ])
      if (!ativo.current) return
      setLido({
        listas,
        online: online.jogadores,
        semana,
        whitelistLigada: propriedades['white-list'] === 'true',
      })
      setEstado(status.estado)
      setErro(null)
    } catch (e) {
      if (ativo.current) setErro(e)
    }
  }, [])

  useEffect(() => {
    ativo.current = true
    const cancelar: (() => void)[] = []
    void (async () => {
      await recarregar()
      try {
        const b = await obterBackend()
        const ouvir = await Promise.all([
          b.ouvir('jogadores://mudou', (online) => setLido((l) => l && { ...l, online })),
          b.ouvir('servidor://estado', (novo) => {
            setEstado(novo)
            void recarregar()
          }),
        ])
        if (!ativo.current) return ouvir.forEach((c) => c())
        cancelar.push(...ouvir)
      } catch {
        // Sem backend, a tela já mostra o erro.
      }
    })()
    return () => {
      ativo.current = false
      cancelar.forEach((c) => c())
    }
  }, [recarregar])

  /** Muda uma lista e relê tudo. Lança o erro para o modal de confirmação mostrar. */
  const mudarLista = useCallback(
    async (lista: ListaEditavel, jogador: string, adicionar: boolean) => {
      const acao = acaoDaLista(lista, adicionar)
      if (!acao) return
      await (await obterBackend()).acaoJogador(acao, jogador)
      mostrar('sucesso', textoSucesso(acao, jogador))
      await recarregar()
    },
    [mostrar, recarregar],
  )

  /** Adicionar pelo campo (sem modal): o erro vira toast, e cliques seguidos não repetem. */
  const executarAdicao = useCallback(
    async (acao: AcaoJogador, jogador: string) => (await obterBackend()).acaoJogador(acao, jogador),
    [],
  )
  const adicao = useAcao({
    executar: executarAdicao,
    sucesso: (_r, acao, jogador) => textoSucesso(acao, jogador),
    falha: 'Não foi possível mudar a lista',
  })
  const adicionar = useCallback(
    async (lista: ListaEditavel, jogador: string) => {
      const acao = acaoDaLista(lista, true)
      if (!acao) return
      if ((await adicao.rodar(acao, jogador)).ok) await recarregar()
    },
    [adicao, recarregar],
  )

  const executarWhitelist = useCallback(
    async (ligada: boolean) => (await obterBackend()).definirWhitelist(ligada),
    [],
  )
  const interruptor = useAcao({
    executar: executarWhitelist,
    sucesso: (texto, ligada) => texto.trim() || `Whitelist ${ligada ? 'ligada' : 'desligada'}.`,
    falha: 'Não foi possível mudar a whitelist',
  })
  const alternarWhitelist = useCallback(
    async (ligada: boolean) => {
      if ((await interruptor.rodar(ligada)).ok) await recarregar()
    },
    [interruptor, recarregar],
  )

  /** Botões de modo de jogo: um envio por vez, com o resultado em toast. */
  const executarModo = useCallback(
    async (jogador: string, modo: ModoJogo) =>
      (await obterBackend()).definirModoJogo(jogador, modo),
    [],
  )
  const modoJogo = useAcao({
    executar: executarModo,
    sucesso: (_r, jogador, modo) => textoModoMudou(jogador, modo),
    falha: 'Não foi possível mudar o modo de jogo',
  })
  const mudarModo = useCallback(
    (jogador: string, modo: ModoJogo) => void modoJogo.rodar(jogador, modo),
    [modoJogo],
  )

  const verSessoes = useCallback(
    async (jogador: string) => (await obterBackend()).sessoesJogador(jogador),
    [],
  )

  const situacao: SituacaoJogadores = lido
    ? {
        tipo: 'pronto',
        dados: {
          estado,
          online: estado === 'online' ? lido.online : [],
          listas: lido.listas,
          whitelistLigada: lido.whitelistLigada,
          historico: historicoComWhitelist(lido.semana, lido.listas),
        },
      }
    : erro
      ? { tipo: 'erro', erro }
      : { tipo: 'carregando' }

  return {
    situacao,
    recarregar,
    mudarLista,
    adicionar,
    alternarWhitelist,
    mudandoWhitelist: interruptor.carregando,
    mudarModo,
    mudandoModo: modoJogo.carregando,
    verSessoes,
  }
}
