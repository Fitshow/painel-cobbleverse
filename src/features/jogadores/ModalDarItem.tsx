import { useState } from 'react'

import { Autocomplete, Badge, Button, Field, Input, Modal, useAcao } from '@/shared/ui'

import type { AcoesJogador } from './acoes'
import { avisoInventario, erroQuantidade } from './regras'
import { TituloModal } from './TituloModal'
import { tituloDaAcao } from './titulos'
import { usePrevia } from './usePrevia'

/** Espera depois da última tecla antes de conferir o item no backend. */
export const ESPERA_PREVIA_MS = 300

export interface ModalDarItemProps {
  jogador: string
  acoes: Pick<AcoesJogador, 'previaDarItem' | 'darItem' | 'itens'>
  aoFechar: () => void
}

/**
 * Dá um item do catálogo. Quando a quantidade passa dos 36 espaços do inventário, avisa e oferece
 * dar só o que cabe ou dar tudo mesmo assim.
 */
export function ModalDarItem({ jogador, acoes, aoFechar }: ModalDarItemProps) {
  const [item, setItem] = useState('')
  const [textoQuantidade, setTextoQuantidade] = useState('1')

  const erroQtd = erroQuantidade(textoQuantidade)
  const quantidade = erroQtd ? null : Number(textoQuantidade.trim())
  const id = item.trim()
  const chave = id && quantidade !== null ? JSON.stringify([id, quantidade]) : null
  const { previa, erro, carregando } = usePrevia(
    chave,
    () => acoes.previaDarItem(jogador, id, quantidade as number),
    ESPERA_PREVIA_MS,
  )
  const acao = useAcao({
    executar: (qtd: number) => acoes.darItem(jogador, id, qtd),
    sucesso: (_r, qtd) => `${qtd} × ${id} para ${jogador}.`,
    falha: 'Não foi possível dar o item',
  })

  const aviso = previa && quantidade !== null ? avisoInventario(id, quantidade, previa) : null
  const motivo = !id
    ? 'Escolha um item.'
    : erroQtd
      ? 'Corrija a quantidade.'
      : erro
        ? 'O backend recusou o item.'
        : carregando
          ? 'Conferindo o item…'
          : null

  async function dar(qtd: number) {
    if (motivo) return
    const resultado = await acao.rodar(qtd)
    if (resultado.ok) aoFechar()
  }

  const bloqueio = acao.carregando ? null : motivo
  return (
    <Modal
      aberto
      titulo={<TituloModal jogador={jogador}>{tituloDaAcao('dar_item', jogador)}</TituloModal>}
      aoFechar={aoFechar}
      travado={acao.carregando}
      acoes={
        <>
          <Button desabilitado={acao.carregando} onClick={aoFechar}>
            Cancelar
          </Button>
          {aviso && quantidade !== null ? (
            <>
              <Button
                desabilitado={acao.carregando}
                motivoDesabilitado={bloqueio}
                onClick={() => dar(aviso.cabem)}
              >
                Dar {aviso.cabem} agora
              </Button>
              <Button
                variante="primary"
                carregando={acao.carregando}
                motivoDesabilitado={bloqueio}
                onClick={() => dar(quantidade)}
              >
                Dar {quantidade} mesmo assim
              </Button>
            </>
          ) : (
            <Button
              variante="primary"
              carregando={acao.carregando}
              motivoDesabilitado={bloqueio}
              onClick={() => quantidade !== null && dar(quantidade)}
            >
              Dar item
            </Button>
          )}
        </>
      }
    >
      <div className="jogadores-modal">
        <Field rotulo="Item" erro={erro}>
          <Autocomplete
            valor={item}
            aoMudar={setItem}
            opcoes={acoes.itens}
            placeholder="minecraft:shears"
          />
        </Field>
        <Field rotulo="Quantidade" erro={erroQtd}>
          <Input
            inputMode="numeric"
            autoComplete="off"
            value={textoQuantidade}
            onChange={(e) => setTextoQuantidade(e.target.value)}
          />
        </Field>
        {aviso && (
          <div role="status">
            <Badge tom="warning" semPonto className="jogadores-aviso">
              {aviso.texto}
            </Badge>
          </div>
        )}
      </div>
    </Modal>
  )
}
