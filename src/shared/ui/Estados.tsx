import { useState, type ReactNode } from 'react'

import { normalizarErro } from '../api'

import { Button } from './Button'

const ICONES = {
  vazio:
    'M22 12h-6l-2 3h-4l-2-3H2M5.45 5.11 2 12v6a2 2 0 0 0 2 2h16a2 2 0 0 0 2-2v-6l-3.45-6.89A2 2 0 0 0 16.76 4H7.24a2 2 0 0 0-1.79 1.11z',
  erro: 'M12 9v4m0 4h.01M10.29 3.86 1.82 18a2 2 0 0 0 1.71 3h16.94a2 2 0 0 0 1.71-3L13.71 3.86a2 2 0 0 0-3.42 0z',
  desligado: 'M18.36 6.64a9 9 0 1 1-12.73 0M12 2v10',
} as const

interface BaseProps {
  icone: keyof typeof ICONES
  titulo: ReactNode
  mensagem?: ReactNode
  acao?: ReactNode
  papel?: 'alert' | 'status'
  className?: string
}

/** Moldura comum: centralizada, ocupa o espaço que sobra no card ou na tabela sem empurrar o layout. */
function Estado({ icone, titulo, mensagem, acao, papel, className }: BaseProps) {
  return (
    <div
      className={['estado', `estado-${icone}`, className].filter(Boolean).join(' ')}
      role={papel}
    >
      <svg
        className="estado-icone"
        viewBox="0 0 24 24"
        fill="none"
        stroke="currentColor"
        strokeWidth="1.75"
        aria-hidden="true"
      >
        <path d={ICONES[icone]} />
      </svg>
      <p className="estado-titulo">{titulo}</p>
      {mensagem && <p className="estado-mensagem">{mensagem}</p>}
      {acao && <div className="estado-acao">{acao}</div>}
    </div>
  )
}

export interface EmptyStateProps {
  titulo: ReactNode
  mensagem?: ReactNode
  /** Botão opcional (ex.: "Fazer backup agora"). */
  acao?: ReactNode
  className?: string
}

/** Lista ou bloco sem nada para mostrar. */
export function EmptyState(props: EmptyStateProps) {
  return <Estado icone="vazio" {...props} />
}

export interface LoadingStateProps {
  /** Quantas linhas de esqueleto desenhar. */
  linhas?: number
  rotulo?: string
  className?: string
}

/** Esqueleto enquanto os dados chegam; anunciado uma vez como "Carregando…". */
export function LoadingState({ linhas = 3, rotulo = 'Carregando…', className }: LoadingStateProps) {
  return (
    <div
      className={['esqueleto', className].filter(Boolean).join(' ')}
      role="status"
      aria-busy="true"
    >
      <span className="visually-hidden">{rotulo}</span>
      {Array.from({ length: Math.max(1, linhas) }, (_, i) => (
        <span key={i} className="esqueleto-linha" aria-hidden="true" />
      ))}
    </div>
  )
}

export interface ErrorStateProps {
  /** Erro vindo do backend (qualquer formato): vira texto curto, sem detalhes internos. */
  erro: unknown
  titulo?: ReactNode
  /** Mostra "Tentar de novo"; se devolver uma promessa, o botão carrega até ela terminar. */
  aoTentarDeNovo?: () => void | Promise<unknown>
  className?: string
}

export function ErrorState({
  erro,
  titulo = 'Não foi possível carregar',
  aoTentarDeNovo,
  className,
}: ErrorStateProps) {
  const [tentando, setTentando] = useState(false)

  async function tentar() {
    if (!aoTentarDeNovo || tentando) return
    setTentando(true)
    try {
      await aoTentarDeNovo()
    } catch {
      // Quem chamou mostra o novo erro; aqui só destrava o botão.
    } finally {
      setTentando(false)
    }
  }

  return (
    <Estado
      icone="erro"
      papel="alert"
      titulo={titulo}
      mensagem={normalizarErro(erro).message}
      className={className}
      acao={
        aoTentarDeNovo && (
          <Button carregando={tentando} onClick={tentar}>
            Tentar de novo
          </Button>
        )
      }
    />
  )
}

export interface ServerOfflineProps {
  /** Liga o servidor. Sem ela, o botão não aparece (ex.: quem só pode ver). */
  aoIniciar?: () => void
  iniciando?: boolean
  /** O que esta tela precisa do servidor (ex.: "Os jogadores online aparecem quando o servidor está ligado."). */
  mensagem?: ReactNode
  /** Botão desabilitado com motivo (ex.: servidor ainda parando). */
  motivoDesabilitado?: string | null
  className?: string
}

/** Aviso para telas que dependem do servidor ligado, com o botão Iniciar. */
export function ServerOffline({
  aoIniciar,
  iniciando = false,
  mensagem = 'Esta tela mostra dados ao vivo e precisa do servidor ligado.',
  motivoDesabilitado,
  className,
}: ServerOfflineProps) {
  return (
    <Estado
      icone="desligado"
      papel="status"
      titulo="O servidor está desligado"
      mensagem={mensagem}
      className={className}
      acao={
        aoIniciar && (
          <Button
            variante="primary"
            carregando={iniciando}
            motivoDesabilitado={motivoDesabilitado}
            onClick={aoIniciar}
          >
            {iniciando ? 'Iniciando…' : 'Iniciar servidor'}
          </Button>
        )
      }
    />
  )
}
