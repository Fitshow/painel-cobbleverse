import { useState } from 'react'

import { inicial, urlDaCabeca } from './jogador'

export interface PlayerAvatarProps {
  /** Nome do jogador (vem do servidor). */
  nome: unknown
  /** Lado em px (28 nas tabelas, 32 no Início, 36 no detalhe). */
  tamanho?: number
  /** Texto alternativo quando o nome não aparece ao lado. Sem ele, o avatar é decorativo. */
  rotulo?: string
  className?: string
}

function semInternet() {
  return typeof navigator !== 'undefined' && navigator.onLine === false
}

/** Cabeça da skin pelo mc-heads.net; sem internet, com erro ou com nome inválido, mostra a inicial. */
export function PlayerAvatar({ nome, tamanho = 32, rotulo, className }: PlayerAvatarProps) {
  // Guarda a URL que falhou: trocar de jogador tenta de novo sem precisar de efeito.
  const [falhou, setFalhou] = useState<string | null>(null)
  const url = urlDaCabeca(nome, tamanho * 2)
  const usarInicial = !url || falhou === url || semInternet()
  const lado = { width: tamanho, height: tamanho }
  const classes = ['avatar', className].filter(Boolean).join(' ')

  if (usarInicial) {
    return (
      <span
        className={`${classes} avatar-inicial`}
        style={{ ...lado, fontSize: tamanho * 0.45 }}
        role={rotulo ? 'img' : undefined}
        aria-label={rotulo}
        aria-hidden={rotulo ? undefined : true}
      >
        {inicial(nome)}
      </span>
    )
  }

  return (
    <img
      className={classes}
      src={url}
      alt={rotulo ?? ''}
      width={tamanho}
      height={tamanho}
      loading="lazy"
      referrerPolicy="no-referrer"
      draggable={false}
      onError={() => setFalhou(url)}
    />
  )
}
