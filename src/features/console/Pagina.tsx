import { useCallback, useEffect, useState } from 'react'

import { obterBackend } from '@/shared/api'

import { CampoComando } from './CampoComando'
import { ComandosUteis } from './ComandosUteis'
import { useLogAoVivo } from './useLogAoVivo'
import { VisualizadorLog } from './VisualizadorLog'

function horaAgora(): string {
  return new Date().toLocaleTimeString('pt-BR', { hour12: false })
}

/** Jogadores online (pelo evento) e itens do catálogo, para o Tab completar. */
function useSugestoes(): string[] {
  const [jogadores, setJogadores] = useState<string[]>([])
  const [itens, setItens] = useState<string[]>([])
  useEffect(() => {
    let ativo = true
    let cancelar: (() => void) | undefined
    void (async () => {
      try {
        const backend = await obterBackend()
        const parar = await backend.ouvir('jogadores://mudou', (lista) =>
          setJogadores(lista.map((j) => j.nome)),
        )
        if (!ativo) return parar()
        cancelar = parar
        const catalogo = await backend.catalogo('item')
        if (ativo) setItens(catalogo)
      } catch {
        // Sem backend, o Tab não tem sugestões.
      }
    })()
    return () => {
      ativo = false
      cancelar?.()
    }
  }, [])
  return [...jogadores, ...itens]
}

export function Pagina() {
  const { linhas, adicionar } = useLogAoVivo()
  const sugestoes = useSugestoes()
  const enviar = useCallback(
    async (comando: string) => (await obterBackend()).enviarComando(comando),
    [],
  )
  return (
    <div className="console-pagina tela-compacta">
      <VisualizadorLog linhas={linhas} />
      <CampoComando
        enviar={enviar}
        sugestoes={sugestoes}
        aoEnviado={(comando) =>
          adicionar({ hora: horaAgora(), tipo: 'info', texto: `> ${comando}` })
        }
      />
      <ComandosUteis />
    </div>
  )
}
