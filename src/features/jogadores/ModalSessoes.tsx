import { useEffect, useState } from 'react'

import { normalizarErro, type SessaoDoDia } from '@/shared/api'
import { EmptyState, ErrorState, LoadingState, Modal } from '@/shared/ui'

import { agruparPorDia, duracao, hora, rotuloDia } from './sessoes'
import { TituloModal } from './TituloModal'

export interface ModalSessoesProps {
  jogador: string
  carregar: (jogador: string) => Promise<SessaoDoDia[]>
  aoFechar: () => void
}

type Situacao =
  | { tipo: 'carregando' }
  | { tipo: 'erro'; erro: unknown }
  | { tipo: 'pronto'; sessoes: SessaoDoDia[] }

/** Entradas e saídas de um jogador nesta semana, por dia (histórico de sessões, #42). */
export function ModalSessoes({ jogador, carregar, aoFechar }: ModalSessoesProps) {
  const [situacao, setSituacao] = useState<Situacao>({ tipo: 'carregando' })
  const [tentativa, setTentativa] = useState(0)

  useEffect(() => {
    let ativo = true
    carregar(jogador).then(
      (sessoes) => ativo && setSituacao({ tipo: 'pronto', sessoes }),
      (erro) => ativo && setSituacao({ tipo: 'erro', erro: normalizarErro(erro) }),
    )
    return () => {
      ativo = false
    }
  }, [jogador, carregar, tentativa])

  return (
    <Modal
      aberto
      titulo={<TituloModal jogador={jogador}>Sessões de {jogador} nesta semana</TituloModal>}
      aoFechar={aoFechar}
    >
      {situacao.tipo === 'carregando' && <LoadingState rotulo="Carregando as sessões" />}
      {situacao.tipo === 'erro' && (
        <ErrorState
          erro={situacao.erro}
          titulo="Não foi possível ler as sessões"
          aoTentarDeNovo={() => {
            setSituacao({ tipo: 'carregando' })
            setTentativa((n) => n + 1)
          }}
        />
      )}
      {situacao.tipo === 'pronto' && situacao.sessoes.length === 0 && (
        <EmptyState titulo="Nenhuma sessão nesta semana." />
      )}
      {situacao.tipo === 'pronto' && situacao.sessoes.length > 0 && (
        <ul className="jogadores-sessoes" aria-label={`Sessões de ${jogador}`}>
          {agruparPorDia(situacao.sessoes).map((d) => (
            <li key={d.dia}>
              <div className="kv">
                <span className="body-strong">{rotuloDia(d.dia)}</span>
                <span className="muted">{duracao(d.total)}</span>
              </div>
              <ul>
                {d.sessoes.map((s) => (
                  <li key={s.entrada} className="kv small">
                    <span>
                      {hora(s.entrada)} – {s.saida === null ? 'agora' : hora(s.saida)}
                    </span>
                    <span className="subtle">{duracao(s.minutos)}</span>
                  </li>
                ))}
              </ul>
            </li>
          ))}
        </ul>
      )}
    </Modal>
  )
}
