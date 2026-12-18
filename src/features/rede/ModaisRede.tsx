import { useState, type TextareaHTMLAttributes } from 'react'

import {
  LINHAS_RECADO_AMIGOS,
  LINHAS_TEXTO_AVISO,
  MAXIMO_RECADO_AMIGOS,
  MAXIMO_TEXTO_AVISO,
  MAXIMO_TITULO_AMIGOS,
  type TextosAmigos,
} from '@/shared/api'
import { Button, Field, Input, Modal, useCampo } from '@/shared/ui'

import { montarMensagem } from './mensagem'

/** Caixa de texto de várias linhas ligada ao `Field` em volta. */
function CaixaTexto(props: TextareaHTMLAttributes<HTMLTextAreaElement>) {
  const campo = useCampo()
  return (
    <textarea
      id={campo?.id}
      aria-describedby={campo?.descricao}
      aria-invalid={campo?.invalido || undefined}
      spellCheck
      {...props}
      className="input rede-caixa"
    />
  )
}

/** Erro de tamanho visto na hora; o resto da validação fica com o backend. */
function erroDeLinhas(texto: string, linhas: number): string | null {
  return texto.trim().split('\n').length > linhas ? `Use até ${linhas} linhas.` : null
}

export interface ModalMensagemProps {
  textos: TextosAmigos
  detalhes: string
  ocupado: boolean
  aoSalvar: (textos: TextosAmigos) => Promise<boolean>
  aoFechar: () => void
}

/** Edita o título e o recado; o meio da mensagem aparece como fica, mas não muda aqui. */
export function ModalMensagem({
  textos,
  detalhes,
  ocupado,
  aoSalvar,
  aoFechar,
}: ModalMensagemProps) {
  const [titulo, setTitulo] = useState(textos.titulo)
  const [recado, setRecado] = useState(textos.recado)
  const erroTitulo = titulo.trim() ? null : 'Escreva o título.'
  const erroRecado = erroDeLinhas(recado, LINHAS_RECADO_AMIGOS)
  const invalido = Boolean(erroTitulo || erroRecado)

  async function salvar() {
    if (await aoSalvar({ titulo: titulo.trim(), recado: recado.trim() })) aoFechar()
  }

  return (
    <Modal
      aberto
      titulo="Editar a mensagem para os amigos"
      tamanho="lg"
      travado={ocupado}
      aoFechar={aoFechar}
      acoes={
        <>
          <Button
            variante="ghost"
            motivoDesabilitado={ocupado ? 'Aguarde.' : null}
            onClick={aoFechar}
          >
            Cancelar
          </Button>
          <Button
            variante="primary"
            motivoDesabilitado={ocupado ? 'Aguarde.' : invalido ? 'Corrija os campos.' : null}
            onClick={() => void salvar()}
          >
            Salvar
          </Button>
        </>
      }
    >
      <div className="rede-modal">
        <Field rotulo="Título" erro={erroTitulo}>
          <Input
            value={titulo}
            maxLength={MAXIMO_TITULO_AMIGOS}
            onChange={(e) => setTitulo(e.target.value)}
          />
        </Field>
        <Field
          rotulo="Recado no fim (opcional)"
          dica={`Até ${LINHAS_RECADO_AMIGOS} linhas. Ex.: horário de jogo, regras do grupo.`}
          erro={erroRecado}
        >
          <CaixaTexto
            rows={4}
            value={recado}
            maxLength={MAXIMO_RECADO_AMIGOS}
            onChange={(e) => setRecado(e.target.value)}
          />
        </Field>
        <div className="rede-previa">
          <span className="caption muted">
            Como fica. O endereço, a versão do COBBLEVERSE e os mods se atualizam sozinhos.
          </span>
          <pre className="rede-texto-pronto" aria-label="Prévia da mensagem">
            {montarMensagem({ titulo: titulo.trim() || '…', recado }, detalhes)}
          </pre>
        </div>
      </div>
    </Modal>
  )
}

export interface ModalAvisoProps {
  rotulo: string
  texto: string
  editado: boolean
  ocupado: boolean
  /** `null` volta ao texto padrão. */
  aoSalvar: (texto: string | null) => Promise<boolean>
  aoFechar: () => void
}

/** Edita o texto de um aviso do Discord. */
export function ModalAviso({
  rotulo,
  texto,
  editado,
  ocupado,
  aoSalvar,
  aoFechar,
}: ModalAvisoProps) {
  const [valor, setValor] = useState(texto)
  const erro = valor.trim()
    ? erroDeLinhas(valor, LINHAS_TEXTO_AVISO)
    : 'Escreva a mensagem ou volte ao texto padrão.'

  async function salvar(novo: string | null) {
    if (await aoSalvar(novo)) aoFechar()
  }

  return (
    <Modal
      aberto
      titulo={`Mensagem do aviso: ${rotulo}`}
      travado={ocupado}
      aoFechar={aoFechar}
      acoes={
        <>
          {editado && (
            <Button
              variante="ghost"
              className="rede-padrao"
              motivoDesabilitado={ocupado ? 'Aguarde.' : null}
              onClick={() => void salvar(null)}
            >
              Voltar ao texto padrão
            </Button>
          )}
          <Button
            variante="ghost"
            motivoDesabilitado={ocupado ? 'Aguarde.' : null}
            onClick={aoFechar}
          >
            Cancelar
          </Button>
          <Button
            variante="primary"
            motivoDesabilitado={ocupado ? 'Aguarde.' : erro ? 'Corrija a mensagem.' : null}
            onClick={() => void salvar(valor.trim())}
          >
            Salvar
          </Button>
        </>
      }
    >
      <Field
        rotulo="Mensagem"
        dica={`Até ${MAXIMO_TEXTO_AVISO} caracteres e ${LINHAS_TEXTO_AVISO} linhas. Menções como @everyone não notificam ninguém.`}
        erro={erro}
      >
        <CaixaTexto
          rows={4}
          value={valor}
          maxLength={MAXIMO_TEXTO_AVISO}
          onChange={(e) => setValor(e.target.value)}
        />
      </Field>
    </Modal>
  )
}
