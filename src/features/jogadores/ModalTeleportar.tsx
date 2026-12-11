import { useState } from 'react'

import type { DestinoTeleporte } from '@/shared/api'
import { Button, Field, Input, Modal, Select, useAcao } from '@/shared/ui'

import type { AcoesJogador } from './acoes'
import { destinoDasCoordenadas, erroCoordenada, type Eixo, type TextosCoordenadas } from './regras'
import { TituloModal } from './TituloModal'
import { tituloDaAcao } from './titulos'
import { usePrevia } from './usePrevia'

type Modo = 'jogador' | 'coordenadas'

export interface ModalTeleportarProps {
  jogador: string
  /** Outros jogadores online, destinos possíveis. */
  outros: readonly string[]
  acoes: Pick<AcoesJogador, 'previaTeleporte' | 'teleportar'>
  aoFechar: () => void
}

const EXEMPLOS: Record<Eixo, string> = { x: '-2461', y: '64', z: '-4035' }

/** Teleporta até outro jogador ou para coordenadas, mostrando o comando exato montado pelo backend. */
export function ModalTeleportar({ jogador, outros, acoes, aoFechar }: ModalTeleportarProps) {
  const [modo, setModo] = useState<Modo>(outros.length > 0 ? 'jogador' : 'coordenadas')
  const [alvo, setAlvo] = useState(outros[0] ?? '')
  const [textos, setTextos] = useState<TextosCoordenadas>({ x: '', y: '', z: '' })

  const escolha: { destino: DestinoTeleporte } | { motivo: string } =
    modo === 'coordenadas'
      ? destinoDasCoordenadas(textos)
      : alvo
        ? { destino: { tipo: 'jogador', nome: alvo } }
        : { motivo: 'Nenhum outro jogador online.' }
  const destino = 'destino' in escolha ? escolha.destino : null
  const { previa, erro, carregando } = usePrevia(destino && JSON.stringify(destino), () =>
    acoes.previaTeleporte(jogador, destino as DestinoTeleporte),
  )
  const acao = useAcao({
    executar: (d: DestinoTeleporte) => acoes.teleportar(jogador, d),
    sucesso: `${jogador} foi teleportado.`,
    falha: 'Não foi possível teleportar',
  })

  const modelo =
    modo === 'coordenadas' ? `tp ${jogador} <x> <y> <z>` : `tp ${jogador} ${alvo || '<destino>'}`
  const motivo =
    'motivo' in escolha
      ? escolha.motivo
      : erro
        ? 'O backend recusou o destino.'
        : carregando
          ? 'Montando o comando…'
          : null

  async function teleportar() {
    if (!destino || motivo) return
    const resultado = await acao.rodar(destino)
    if (resultado.ok) aoFechar()
  }

  return (
    <Modal
      aberto
      titulo={<TituloModal jogador={jogador}>{tituloDaAcao('teleportar', jogador)}</TituloModal>}
      aoFechar={aoFechar}
      travado={acao.carregando}
      acoes={
        <>
          <Button desabilitado={acao.carregando} onClick={aoFechar}>
            Cancelar
          </Button>
          <Button
            variante="primary"
            carregando={acao.carregando}
            motivoDesabilitado={acao.carregando ? null : motivo}
            onClick={teleportar}
          >
            Teleportar
          </Button>
        </>
      }
    >
      <div className="jogadores-modal">
        <Field rotulo="Destino">
          <Select
            value={modo}
            onChange={(e) => setModo(e.target.value as Modo)}
            opcoes={[
              { valor: 'jogador', rotulo: 'Até outro jogador' },
              { valor: 'coordenadas', rotulo: 'Coordenadas' },
            ]}
          />
        </Field>
        {modo === 'jogador' &&
          (outros.length > 0 ? (
            <Field rotulo="Jogador">
              <Select
                value={alvo}
                onChange={(e) => setAlvo(e.target.value)}
                opcoes={outros.map((nome) => ({ valor: nome, rotulo: nome }))}
              />
            </Field>
          ) : (
            <p className="muted">Nenhum outro jogador online. Use coordenadas.</p>
          ))}
        {modo === 'coordenadas' && (
          <div className="jogadores-coordenadas">
            {(['x', 'y', 'z'] as const).map((eixo) => (
              <Field
                key={eixo}
                rotulo={eixo.toUpperCase()}
                erro={erroCoordenada(textos[eixo], eixo)}
              >
                <Input
                  inputMode="numeric"
                  autoComplete="off"
                  placeholder={EXEMPLOS[eixo]}
                  value={textos[eixo]}
                  onChange={(e) => setTextos((t) => ({ ...t, [eixo]: e.target.value }))}
                />
              </Field>
            ))}
          </div>
        )}
        <p className="caption subtle">
          Comando: <span className="code">{previa?.comando ?? modelo}</span>
        </p>
        {erro && (
          <p className="field-erro" role="alert">
            {erro}
          </p>
        )}
      </div>
    </Modal>
  )
}
