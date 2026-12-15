import { useRef, useState, type ReactNode } from 'react'

import { useTema } from '@/shared/tema'
import {
  Badge,
  Button,
  ConfirmModal,
  FAIXAS_TPS,
  formatarNumero,
  numeroOuNulo,
  tomPorFaixa,
} from '@/shared/ui'

import {
  BOTOES_POR_ESTADO,
  estadoValido,
  formatarJogadores,
  formatarTempoLigado,
  ROTULO_ESTADO,
  type EstadoServidor,
} from './estadoServidor'

type Acao = () => void | Promise<unknown>

export interface TopbarProps {
  estado: EstadoServidor
  /** Segundos desde que o servidor ligou. */
  tempoLigado?: number
  jogadores?: { online: number; maximo: number }
  tps?: unknown
  aoIniciar?: Acao
  aoReiniciar?: Acao
  aoParar?: Acao
  /** Muda a cada "Parar servidor" da bandeja: abre a confirmação de Parar. */
  pedidoParar?: number
}

/** Até a ligação com o backend (Fase 1), os botões ficam desabilitados com este motivo. */
export const SEM_BACKEND = 'O painel ainda não está ligado ao servidor.'

const ICONES = {
  iniciar: <path d="M7 4.5v15l12-7.5z" fill="currentColor" stroke="none" />,
  reiniciar: <path d="M20 11a8 8 0 1 0-2.3 5.7M20 4v7h-7" />,
  parar: <rect x="6" y="6" width="12" height="12" rx="2" fill="currentColor" stroke="none" />,
  sol: (
    <path d="M12 16a4 4 0 1 0 0-8 4 4 0 0 0 0 8M12 2v2M12 20v2M4.9 4.9l1.4 1.4M17.7 17.7l1.4 1.4M2 12h2M20 12h2M4.9 19.1l1.4-1.4M17.7 6.3l1.4-1.4" />
  ),
  lua: <path d="M20 14.5A8 8 0 1 1 9.5 4a6.5 6.5 0 0 0 10.5 10.5" />,
}

function Icone({ children }: { children: ReactNode }) {
  return (
    <svg
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="2"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
    >
      {children}
    </svg>
  )
}

/** Barra superior: estado do servidor, tempo ligado, jogadores, TPS, Iniciar/Reiniciar/Parar e o botão de tema. */
export function Topbar({
  estado: estadoBruto,
  tempoLigado,
  jogadores,
  tps,
  aoIniciar,
  aoReiniciar,
  aoParar,
  pedidoParar = 0,
}: TopbarProps) {
  const estado = estadoValido(estadoBruto)
  const { tema, alternar } = useTema()
  const [confirmar, setConfirmar] = useState<'reiniciar' | 'parar' | null>(null)
  const [iniciando, setIniciando] = useState(false)
  const emAndamento = useRef(false)
  const [pedidoVisto, setPedidoVisto] = useState(pedidoParar)

  const rodando = estado === 'online' || estado === 'iniciando'
  const motivos = BOTOES_POR_ESTADO[estado]
  const numeroTps = estado === 'online' ? numeroOuNulo(tps) : null
  const tomTps = tomPorFaixa(numeroTps, FAIXAS_TPS)
  const online = jogadores?.online ?? 0
  const temaDestino = tema === 'dark' ? 'claro' : 'escuro'

  // Pedido da bandeja: abre a mesma confirmação do botão Parar, se Parar for possível agora.
  if (pedidoParar !== pedidoVisto) {
    setPedidoVisto(pedidoParar)
    if (!motivos.parar && aoParar) setConfirmar('parar')
  }

  async function iniciar() {
    if (!aoIniciar || emAndamento.current) return
    emAndamento.current = true
    setIniciando(true)
    try {
      await aoIniciar()
    } catch {
      // Quem chamou mostra o erro (toast); aqui só destrava o botão.
    } finally {
      emAndamento.current = false
      setIniciando(false)
    }
  }

  const desconecta =
    online > 0
      ? `${online} jogador${online === 1 ? '' : 'es'} online ser${online === 1 ? 'á' : 'ão'} desconectado${online === 1 ? '' : 's'}.`
      : ''

  return (
    <header className="topbar">
      <div className="topbar-info">
        <Badge tom={ROTULO_ESTADO[estado].tom}>{ROTULO_ESTADO[estado].rotulo}</Badge>
        <span className="small muted">
          Ligado há{' '}
          <span className="topbar-valor">{rodando ? formatarTempoLigado(tempoLigado) : '—'}</span>
        </span>
        <span className="small muted">
          Jogadores{' '}
          <span className="topbar-valor">{rodando ? formatarJogadores(jogadores) : '—'}</span>
        </span>
        <span className="small muted">
          TPS{' '}
          <span className={`topbar-valor topbar-tps kpi-${tomTps}`}>
            {numeroTps === null ? '—' : formatarNumero(numeroTps)}
          </span>
        </span>
      </div>
      <div className="topbar-acoes">
        <Button
          variante="primary"
          tamanho="sm"
          icone={<Icone>{ICONES.iniciar}</Icone>}
          carregando={iniciando}
          motivoDesabilitado={motivos.iniciar ?? (aoIniciar ? null : SEM_BACKEND)}
          onClick={iniciar}
        >
          Iniciar
        </Button>
        <Button
          tamanho="sm"
          icone={<Icone>{ICONES.reiniciar}</Icone>}
          motivoDesabilitado={motivos.reiniciar ?? (aoReiniciar ? null : SEM_BACKEND)}
          onClick={() => setConfirmar('reiniciar')}
        >
          Reiniciar
        </Button>
        <Button
          variante="danger"
          tamanho="sm"
          icone={<Icone>{ICONES.parar}</Icone>}
          motivoDesabilitado={motivos.parar ?? (aoParar ? null : SEM_BACKEND)}
          onClick={() => setConfirmar('parar')}
        >
          Parar
        </Button>
        <span className="topbar-separador" aria-hidden="true" />
        <Button
          variante="ghost"
          tamanho="sm"
          className="topbar-tema"
          aria-label={`Mudar para o tema ${temaDestino}`}
          title={`Mudar para o tema ${temaDestino}`}
          onClick={alternar}
        >
          <Icone>{tema === 'dark' ? ICONES.sol : ICONES.lua}</Icone>
        </Button>
      </div>

      <ConfirmModal
        aberto={confirmar === 'parar'}
        titulo="Parar o servidor?"
        descricao={`O mundo é salvo e o servidor desliga. ${desconecta}`.trim()}
        rotuloConfirmar="Parar"
        aoConfirmar={async () => {
          await aoParar?.()
        }}
        aoFechar={() => setConfirmar(null)}
      />
      <ConfirmModal
        aberto={confirmar === 'reiniciar'}
        titulo="Reiniciar o servidor?"
        descricao={`O mundo é salvo, o servidor desliga e liga de novo (cerca de 1 minuto). ${desconecta}`.trim()}
        rotuloConfirmar="Reiniciar"
        perigoso={false}
        aoConfirmar={async () => {
          await aoReiniciar?.()
        }}
        aoFechar={() => setConfirmar(null)}
      />
    </header>
  )
}
