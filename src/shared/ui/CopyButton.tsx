import { useEffect, useRef, useState } from 'react'

import { Button, type ButtonProps } from './Button'

export const TEMPO_COPIADO = 2000

export interface CopyButtonProps extends Pick<ButtonProps, 'variante' | 'tamanho' | 'className'> {
  /** Texto copiado (IP, coordenadas, comando…). */
  texto: string
  rotulo?: string
  /** Nome acessível mais completo (ex.: "Copiar IP do Radmin"). */
  descricao?: string
}

type Estado = 'parado' | 'copiado' | 'erro'

/** Copia para a área de transferência e mostra "Copiado" por 2 s (anunciado ao leitor de tela). */
export function CopyButton({
  texto,
  rotulo = 'Copiar',
  descricao,
  variante = 'ghost',
  tamanho = 'sm',
  className,
}: CopyButtonProps) {
  const [estado, setEstado] = useState<Estado>('parado')
  const timer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined)

  useEffect(() => () => clearTimeout(timer.current), [])

  async function copiar() {
    clearTimeout(timer.current)
    try {
      if (!navigator.clipboard) throw new Error('sem área de transferência')
      await navigator.clipboard.writeText(texto)
      setEstado('copiado')
    } catch {
      setEstado('erro')
    }
    timer.current = setTimeout(() => setEstado('parado'), TEMPO_COPIADO)
  }

  const rotuloAtual = estado === 'copiado' ? 'Copiado' : estado === 'erro' ? 'Não copiou' : rotulo
  return (
    <>
      <Button
        variante={variante}
        tamanho={tamanho}
        className={className}
        aria-label={estado === 'parado' ? descricao : undefined}
        onClick={copiar}
      >
        {rotuloAtual}
      </Button>
      <span className="visually-hidden" aria-live="polite">
        {estado === 'copiado'
          ? 'Copiado para a área de transferência'
          : estado === 'erro'
            ? 'Não foi possível copiar'
            : ''}
      </span>
    </>
  )
}
