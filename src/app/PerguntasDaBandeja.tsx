import { useEffect, useRef, useState } from 'react'

import { normalizarErro, obterBackend, type Backend, type EscolhaFechar } from '@/shared/api'
import { Button, Modal, Switch, useAcao, useToasts } from '@/shared/ui'

export interface PerguntasDaBandejaProps {
  /** "Parar servidor" na bandeja: abre a mesma confirmação da barra superior. */
  aoPedirParar: () => void
}

type Pergunta = 'fechar' | 'sair' | null

/**
 * Perguntas que o backend pede pela bandeja e pelo X da janela: na primeira vez, se o painel
 * fica na bandeja ou sai; ao sair com o servidor ligado, se ele deve ser parado antes.
 * Fechar a janela nunca derruba o servidor: parar só com o botão "Parar e sair".
 */
export function PerguntasDaBandeja({ aoPedirParar }: PerguntasDaBandejaProps) {
  const { mostrar } = useToasts()
  const [pergunta, setPergunta] = useState<Pergunta>(null)
  const [lembrar, setLembrar] = useState(true)
  const backend = useRef<Backend | null>(null)
  const pedirParar = useRef(aoPedirParar)

  useEffect(() => {
    pedirParar.current = aoPedirParar
  }, [aoPedirParar])

  useEffect(() => {
    let ativo = true
    const cancelar: (() => void)[] = []
    void (async () => {
      let b: Backend
      try {
        b = await obterBackend()
      } catch {
        return
      }
      if (!ativo) return
      backend.current = b
      const ouvir = await Promise.all([
        b.ouvir('painel://fechar', () => setPergunta('fechar')),
        b.ouvir('painel://sair', () => setPergunta('sair')),
        b.ouvir('painel://parar', () => pedirParar.current()),
        b.ouvir('painel://erro', (erro) => mostrar('erro', normalizarErro(erro).message)),
      ]).catch(() => [])
      if (ativo) cancelar.push(...ouvir)
      else ouvir.forEach((c) => c())
    })()
    return () => {
      ativo = false
      cancelar.forEach((c) => c())
    }
  }, [mostrar])

  const escolher = useAcao({
    executar: async (escolha: EscolhaFechar) => {
      if (!backend.current) throw new Error('O painel ainda está carregando.')
      await backend.current.escolherAoFechar(escolha, lembrar)
    },
    sucesso: null,
    falha: 'Não foi possível fechar',
  })

  const sair = useAcao({
    executar: async (pararServidor: boolean) => {
      if (!backend.current) throw new Error('O painel ainda está carregando.')
      await backend.current.sairDoPainel(pararServidor)
    },
    sucesso: null,
    falha: 'Não foi possível sair',
  })

  async function responderFechar(escolha: EscolhaFechar) {
    const resultado = await escolher.rodar(escolha)
    if (resultado.ok) setPergunta(null)
  }

  async function responderSair(pararServidor: boolean) {
    const resultado = await sair.rodar(pararServidor)
    if (resultado.ok) setPergunta(null)
  }

  const ocupado = escolher.carregando || sair.carregando

  return (
    <>
      <Modal
        aberto={pergunta === 'fechar'}
        titulo="Fechar a janela"
        aoFechar={() => setPergunta(null)}
        travado={ocupado}
        acoes={
          <>
            <Button
              variante="ghost"
              motivoDesabilitado={ocupado ? 'Aguarde.' : null}
              onClick={() => void responderFechar('sair')}
            >
              Sair do painel
            </Button>
            <Button
              variante="primary"
              carregando={escolher.carregando}
              onClick={() => void responderFechar('bandeja')}
            >
              Manter na bandeja
            </Button>
          </>
        }
      >
        <p>
          O painel pode continuar aberto na bandeja, perto do relógio do Windows. Fechar a janela
          não desliga o servidor.
        </p>
        <label className="bandeja-lembrar">
          <Switch ligado={lembrar} aoMudar={setLembrar} rotulo="Lembrar minha escolha" />
          <span>Lembrar minha escolha</span>
        </label>
      </Modal>

      <Modal
        aberto={pergunta === 'sair'}
        titulo="O servidor está ligado"
        aoFechar={() => setPergunta(null)}
        travado={ocupado}
        acoes={
          <>
            <Button
              variante="ghost"
              motivoDesabilitado={ocupado ? 'Aguarde.' : null}
              onClick={() => setPergunta(null)}
            >
              Cancelar
            </Button>
            <Button
              motivoDesabilitado={ocupado ? 'Aguarde.' : null}
              onClick={() => void responderSair(false)}
            >
              Sair e deixar ligado
            </Button>
            <Button
              variante="danger"
              carregando={sair.carregando}
              onClick={() => void responderSair(true)}
            >
              Parar e sair
            </Button>
          </>
        }
      >
        <p>
          Parar o servidor antes de sair? Ele salva o mundo e desliga (até 1 minuto). Se ficar
          ligado, o painel volta a acompanhá-lo quando for aberto de novo.
        </p>
      </Modal>
    </>
  )
}
