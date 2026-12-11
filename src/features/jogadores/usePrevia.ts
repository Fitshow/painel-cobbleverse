import { useEffect, useRef, useState } from 'react'

import { normalizarErro, type PreviaComando } from '@/shared/api'

type Resultado =
  | { chave: string; previa: PreviaComando; erro: null }
  | { chave: string; previa: null; erro: string }

export interface EstadoPrevia {
  previa: PreviaComando | null
  erro: string | null
  carregando: boolean
}

/**
 * Pede ao backend a prévia do comando sempre que `chave` muda (`null`: nada a pedir). Uma resposta
 * que chega depois de outra escolha é descartada, então a prévia mostrada é sempre a da escolha atual.
 * Com `esperaMs`, só pede depois que a escolha para de mudar (ex.: enquanto digita o nome do item).
 */
export function usePrevia(
  chave: string | null,
  buscar: () => Promise<PreviaComando>,
  esperaMs = 0,
): EstadoPrevia {
  const [resultado, setResultado] = useState<Resultado | null>(null)
  const buscarAtual = useRef(buscar)
  useEffect(() => {
    buscarAtual.current = buscar
  }, [buscar])

  useEffect(() => {
    if (chave === null) return
    const pedida = chave
    let ativo = true
    function pedir() {
      buscarAtual.current().then(
        (previa) => ativo && setResultado({ chave: pedida, previa, erro: null }),
        (e: unknown) =>
          ativo && setResultado({ chave: pedida, previa: null, erro: normalizarErro(e).message }),
      )
    }
    const timer = esperaMs > 0 ? setTimeout(pedir, esperaMs) : undefined
    if (esperaMs <= 0) pedir()
    return () => {
      ativo = false
      clearTimeout(timer)
    }
  }, [chave, esperaMs])

  if (chave === null) return { previa: null, erro: null, carregando: false }
  if (resultado?.chave !== chave) return { previa: null, erro: null, carregando: true }
  return { previa: resultado.previa, erro: resultado.erro, carregando: false }
}
