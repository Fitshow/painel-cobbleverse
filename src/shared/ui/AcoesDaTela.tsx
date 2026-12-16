import { useContext, type ReactNode } from 'react'
import { createPortal } from 'react-dom'

import { EncaixeAcoesDaTela } from './encaixeAcoes'

/**
 * Ações da tela (botões, busca, interruptor) na linha do título, à direita, como num cabeçalho de
 * página. Fora do layout (testes de uma tela só), aparecem no próprio lugar.
 */
export function AcoesDaTela({ children }: { children: ReactNode }) {
  const encaixe = useContext(EncaixeAcoesDaTela)
  const conteudo = <div className="acoes-da-tela">{children}</div>
  return encaixe ? createPortal(conteudo, encaixe) : conteudo
}
