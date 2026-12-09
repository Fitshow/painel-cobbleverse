import { useCallback, useRef, useState } from 'react'

import { normalizarErro, type ErroApi } from '../api'

import { useToasts } from './toast'

export interface OpcoesAcao<A extends unknown[], R> {
  /** Chamada ao backend. */
  executar: (...args: A) => Promise<R>
  /** Texto do toast de sucesso; `null` para não mostrar. */
  sucesso: string | ((resultado: R, ...args: A) => string) | null
  /** Começo do toast de erro (ex.: "Não foi possível banir"). A mensagem do backend vem depois. */
  falha?: string
}

export type ResultadoAcao<R> = { ok: true; valor: R } | { ok: false; erro: ErroApi | null }

export interface Acao<A extends unknown[], R> {
  /** Roda a ação. Se já houver uma em andamento, não faz nada e devolve `{ ok: false, erro: null }`. */
  rodar: (...args: A) => Promise<ResultadoAcao<R>>
  carregando: boolean
  erro: ErroApi | null
}

/** Roda uma ação do backend: controla o carregando, mostra o toast e devolve o erro tratado, sem chamadas em paralelo. */
export function useAcao<A extends unknown[], R>({
  executar,
  sucesso,
  falha,
}: OpcoesAcao<A, R>): Acao<A, R> {
  const { mostrar } = useToasts()
  const [carregando, setCarregando] = useState(false)
  const [erro, setErro] = useState<ErroApi | null>(null)
  const emAndamento = useRef(false)

  const rodar = useCallback(
    async (...args: A): Promise<ResultadoAcao<R>> => {
      if (emAndamento.current) return { ok: false, erro: null }
      emAndamento.current = true
      setCarregando(true)
      setErro(null)
      try {
        const valor = await executar(...args)
        const texto = typeof sucesso === 'function' ? sucesso(valor, ...args) : sucesso
        if (texto) mostrar('sucesso', texto)
        return { ok: true, valor }
      } catch (e) {
        const tratado = normalizarErro(e)
        setErro(tratado)
        mostrar('erro', falha ? `${falha}: ${tratado.message}` : tratado.message)
        return { ok: false, erro: tratado }
      } finally {
        emAndamento.current = false
        setCarregando(false)
      }
    },
    [executar, sucesso, falha, mostrar],
  )

  return { rodar, carregando, erro }
}
