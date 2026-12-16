import {
  useEffect,
  useId,
  useRef,
  useState,
  type KeyboardEvent,
  type ReactNode,
  type RefObject,
} from 'react'
import { createPortal } from 'react-dom'

export interface ModalProps {
  aberto: boolean
  titulo: ReactNode
  /** Chamado por Esc ou pelo botão de fechar. Não é chamado enquanto `travado`. */
  aoFechar: () => void
  children?: ReactNode
  /** Botões do rodapé. */
  acoes?: ReactNode
  /** Durante uma ação: Esc e o botão de fechar são ignorados. */
  travado?: boolean
  tamanho?: 'md' | 'lg' | 'xl'
  /** Elemento que recebe o foco ao abrir (padrão: o primeiro focável). */
  focoInicial?: RefObject<HTMLElement | null>
}

const FOCAVEIS =
  'a[href], button:not([disabled]), input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])'

function focaveis(raiz: HTMLElement): HTMLElement[] {
  return Array.from(raiz.querySelectorAll<HTMLElement>(FOCAVEIS))
}

/** Deixa o resto da página inerte (sem foco, clique ou leitor de tela) enquanto o modal está aberto. */
function isolar(container: HTMLElement): () => void {
  const irmaos = Array.from(document.body.children).filter(
    (el): el is HTMLElement =>
      el !== container && el instanceof HTMLElement && !el.hasAttribute('inert'),
  )
  irmaos.forEach((el) => el.setAttribute('inert', ''))
  const overflow = document.body.style.overflow
  document.body.style.overflow = 'hidden'
  return () => {
    irmaos.forEach((el) => el.removeAttribute('inert'))
    document.body.style.overflow = overflow
  }
}

/** Diálogo com `aria-modal`: prende o foco, fecha com Esc e devolve o foco a quem abriu. */
export function Modal({ aberto, ...resto }: ModalProps) {
  return aberto ? <ModalAberto {...resto} /> : null
}

function ModalAberto({
  titulo,
  aoFechar,
  children,
  acoes,
  travado = false,
  tamanho = 'md',
  focoInicial,
}: Omit<ModalProps, 'aberto'>) {
  const id = useId()
  const caixa = useRef<HTMLDivElement>(null)
  const [container] = useState(() => document.createElement('div'))

  useEffect(() => {
    const el = container
    const anterior = document.activeElement as HTMLElement | null
    document.body.appendChild(el)
    const restaurar = isolar(el)
    const alvo = focoInicial?.current ?? focaveis(caixa.current as HTMLElement)[0] ?? caixa.current
    alvo?.focus()
    return () => {
      restaurar()
      el.remove()
      anterior?.focus?.()
    }
    // Só ao abrir e fechar.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  // Durante a ação os botões travam: o foco fica no próprio diálogo e volta aos botões depois.
  useEffect(() => {
    const el = caixa.current as HTMLDivElement
    if (travado) el.focus()
    else if (document.activeElement === el) focaveis(el)[0]?.focus()
  }, [travado])

  function aoTeclar(e: KeyboardEvent) {
    if (e.key === 'Escape') {
      e.stopPropagation()
      if (!travado) aoFechar()
      return
    }
    if (e.key !== 'Tab') return
    const lista = focaveis(caixa.current as HTMLElement)
    if (lista.length === 0) {
      e.preventDefault()
      return
    }
    const primeiro = lista[0]
    const ultimo = lista[lista.length - 1]
    const atual = document.activeElement
    if (e.shiftKey && (atual === primeiro || !caixa.current?.contains(atual))) {
      e.preventDefault()
      ultimo.focus()
    } else if (!e.shiftKey && (atual === ultimo || !caixa.current?.contains(atual))) {
      e.preventDefault()
      primeiro.focus()
    }
  }

  return createPortal(
    <div className="modal-fundo">
      <div
        ref={caixa}
        role="dialog"
        aria-modal="true"
        aria-labelledby={`${id}-titulo`}
        aria-describedby={`${id}-corpo`}
        aria-busy={travado || undefined}
        tabIndex={-1}
        className={['modal', tamanho !== 'md' && `modal-${tamanho}`].filter(Boolean).join(' ')}
        onKeyDown={aoTeclar}
      >
        <div className="modal-head">
          <h2 id={`${id}-titulo`} className="heading">
            {titulo}
          </h2>
          <button
            type="button"
            className="modal-fechar"
            aria-label="Fechar"
            disabled={travado}
            onClick={aoFechar}
          >
            <svg
              viewBox="0 0 24 24"
              fill="none"
              stroke="currentColor"
              strokeWidth="2"
              aria-hidden="true"
            >
              <path d="M18 6 6 18M6 6l12 12" />
            </svg>
          </button>
        </div>
        <div id={`${id}-corpo`} className="modal-corpo">
          {children}
        </div>
        {acoes && <div className="modal-acoes">{acoes}</div>}
      </div>
    </div>,
    container,
  )
}
