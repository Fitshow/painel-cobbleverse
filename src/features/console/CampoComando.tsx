import { useId, useState, type FormEvent, type KeyboardEvent } from 'react'

import { ErroApi } from '@/shared/api'
import { Button, ConfirmModal, Input } from '@/shared/ui'

import {
  adicionarAoHistorico,
  completar,
  ehPerigoso,
  lerHistorico,
  salvarHistorico,
  semBarra,
  temControle,
} from './regrasComando'
import './campo-comando.css'

export interface CampoComandoProps {
  /** Envia o comando (no app, `enviar_comando`, que valida no Rust) e devolve a resposta. */
  enviar: (comando: string) => Promise<string>
  /** Nomes e ids para o Tab completar (jogadores online e itens do catálogo). */
  sugestoes: readonly string[]
  /** Avisa o comando enviado, para aparecer no log. */
  aoEnviado?: (comando: string) => void
}

/** Campo de comando do Console: sem barra, com histórico ↑↓, Tab e confirmação nos perigosos. */
export function CampoComando({ enviar, sugestoes, aoEnviado }: CampoComandoProps) {
  const [texto, setTexto] = useState('')
  const [historico, setHistorico] = useState(lerHistorico)
  const [posicao, setPosicao] = useState(-1)
  const [resposta, setResposta] = useState('')
  const [erro, setErro] = useState('')
  const [enviando, setEnviando] = useState(false)
  const [confirmar, setConfirmar] = useState<string | null>(null)
  const id = useId()

  async function mandar(comando: string) {
    setEnviando(true)
    setErro('')
    try {
      const saida = await enviar(comando)
      const novo = adicionarAoHistorico(historico, comando)
      setHistorico(novo)
      salvarHistorico(novo)
      setTexto('')
      setPosicao(-1)
      setResposta(saida)
      aoEnviado?.(comando)
    } catch (e) {
      setErro(e instanceof ErroApi ? e.message : 'Não foi possível enviar o comando.')
    } finally {
      setEnviando(false)
    }
  }

  function aoEnviar(e: FormEvent) {
    e.preventDefault()
    const comando = semBarra(texto).trim()
    if (!comando) return
    if (temControle(comando)) {
      setErro('O comando não pode ter quebra de linha nem caracteres de controle.')
      return
    }
    if (ehPerigoso(comando)) {
      setConfirmar(comando)
      return
    }
    void mandar(comando)
  }

  function aoTeclar(e: KeyboardEvent<HTMLInputElement>) {
    if (e.key === 'ArrowUp' && historico.length > 0) {
      e.preventDefault()
      const nova = Math.min(posicao + 1, historico.length - 1)
      setPosicao(nova)
      setTexto(historico[nova])
    } else if (e.key === 'ArrowDown' && posicao >= 0) {
      e.preventDefault()
      const nova = posicao - 1
      setPosicao(nova)
      setTexto(nova >= 0 ? historico[nova] : '')
    } else if (e.key === 'Tab' && texto) {
      const completado = completar(texto, sugestoes)
      if (completado !== texto) {
        e.preventDefault()
        setTexto(completado)
      }
    }
  }

  return (
    <div className="console-comando">
      <form className="console-comando-linha" onSubmit={aoEnviar}>
        <label htmlFor={id} className="visually-hidden">
          Comando
        </label>
        <Input
          id={id}
          mono
          value={texto}
          maxLength={256}
          placeholder="Comando sem a barra, ex.: list"
          autoComplete="off"
          spellCheck={false}
          onChange={(e) => {
            setTexto(semBarra(e.target.value))
            setPosicao(-1)
          }}
          onKeyDown={aoTeclar}
        />
        <Button variante="primary" type="submit" carregando={enviando}>
          Enviar
        </Button>
      </form>
      <p className="caption subtle">
        ↑ ↓ navegam no histórico de comandos · Tab completa nomes de jogadores e itens
      </p>
      {erro && (
        <p className="field-erro" role="alert">
          {erro}
        </p>
      )}
      {resposta && (
        <p className="console console-resposta" role="status">
          {resposta}
        </p>
      )}
      <ConfirmModal
        aberto={confirmar !== null}
        titulo="Enviar este comando?"
        descricao={`"${confirmar ?? ''}" mexe no servidor ou nos jogadores.`}
        rotuloConfirmar="Enviar"
        aoConfirmar={async () => {
          if (confirmar) await mandar(confirmar)
        }}
        aoFechar={() => setConfirmar(null)}
      />
    </div>
  )
}
