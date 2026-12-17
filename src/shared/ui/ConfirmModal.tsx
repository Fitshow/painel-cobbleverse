import { useRef, useState, type ReactNode } from 'react'

import { Button } from './Button'
import { normalizarMensagem } from './confirmacao'
import { Modal } from './Modal'

export interface ConfirmModalProps {
  aberto: boolean
  titulo: ReactNode
  /** O que vai acontecer, em linguagem simples. */
  descricao: ReactNode
  rotuloConfirmar: string
  /** Pode ser assíncrona: enquanto roda, tudo trava. Ao terminar sem erro o modal chama `aoFechar`. */
  aoConfirmar: () => void | Promise<void>
  aoFechar: () => void
  /** Ação destrutiva (botão vermelho). Padrão: sim. */
  perigoso?: boolean
  /**
   * Cor do botão de confirmar, quando não é a de `perigoso`: `aviso` (laranja, ex.: Expulsar) ou
   * `positivo` (verde, ex.: Promover). Vale mais que `perigoso`.
   */
  tom?: 'aviso' | 'positivo'
  /** Conteúdo extra entre a descrição e os botões (ex.: campo de confirmação). */
  children?: ReactNode
  /** Motivo para o botão de confirmar ainda estar bloqueado. */
  bloqueio?: string | null
}

/** Confirmação com Cancelar focado por padrão; a ação nunca roda duas vezes. */
export function ConfirmModal({
  aberto,
  titulo,
  descricao,
  rotuloConfirmar,
  aoConfirmar,
  aoFechar,
  perigoso = true,
  tom,
  children,
  bloqueio,
}: ConfirmModalProps) {
  const [executando, setExecutando] = useState(false)
  const [erro, setErro] = useState<string | null>(null)
  const emAndamento = useRef(false)
  const cancelar = useRef<HTMLButtonElement>(null)

  async function confirmar() {
    if (emAndamento.current || bloqueio) return
    emAndamento.current = true
    setExecutando(true)
    setErro(null)
    try {
      await aoConfirmar()
      aoFechar()
    } catch (e) {
      setErro(normalizarMensagem(e))
    } finally {
      emAndamento.current = false
      setExecutando(false)
    }
  }

  function fechar() {
    setErro(null)
    aoFechar()
  }

  return (
    <Modal
      aberto={aberto}
      titulo={titulo}
      aoFechar={fechar}
      travado={executando}
      focoInicial={cancelar}
      acoes={
        <>
          <Button ref={cancelar} variante="ghost" desabilitado={executando} onClick={fechar}>
            Cancelar
          </Button>
          <Button
            variante={
              tom === 'positivo'
                ? 'success'
                : tom === 'aviso'
                  ? 'warning'
                  : perigoso
                    ? 'danger'
                    : 'primary'
            }
            carregando={executando}
            motivoDesabilitado={executando ? null : bloqueio}
            onClick={confirmar}
          >
            {rotuloConfirmar}
          </Button>
        </>
      }
    >
      <div className="modal-descricao">{descricao}</div>
      {children}
      {erro && (
        <p className="field-erro" role="alert">
          {erro}
        </p>
      )}
    </Modal>
  )
}
