import { useState } from 'react'

import { obterBackend } from '@/shared/api'
import { ErrorState, LoadingState } from '@/shared/ui'

import type { AcoesJogador } from './acoes'
import { ModalAcaoJogador } from './ModalAcaoJogador'
import { ModalSessoes } from './ModalSessoes'
import { TelaJogadores } from './TelaJogadores'
import type { AcaoNaLinha } from './tipos'
import { useJogadores } from './useJogadores'

/** Os modais Teleportar, Dar item, Kick e Ban falam com o backend (prévia e envio pelo Rust). */
const acoes: AcoesJogador = {
  previaTeleporte: async (jogador, destino) =>
    (await obterBackend()).previaTeleporte(jogador, destino),
  teleportar: async (jogador, destino) => (await obterBackend()).teleportar(jogador, destino),
  previaDarItem: async (jogador, item, quantidade) =>
    (await obterBackend()).previaDarItem(jogador, item, quantidade),
  darItem: async (jogador, item, quantidade) =>
    (await obterBackend()).darItem(jogador, item, quantidade),
  itens: async () => (await obterBackend()).catalogo('item'),
  acaoJogador: async (acao, jogador, motivo) =>
    (await obterBackend()).acaoJogador(acao, jogador, motivo),
}

export function Pagina() {
  const j = useJogadores()
  const [aberto, setAberto] = useState<{ acao: AcaoNaLinha; jogador: string } | null>(null)
  const [sessoes, setSessoes] = useState<string | null>(null)

  if (j.situacao.tipo === 'carregando') return <LoadingState rotulo="Carregando os jogadores" />
  if (j.situacao.tipo === 'erro') {
    return (
      <ErrorState
        erro={j.situacao.erro}
        titulo="Não foi possível ler os jogadores"
        aoTentarDeNovo={() => void j.recarregar()}
      />
    )
  }
  const dados = j.situacao.dados
  return (
    <>
      <TelaJogadores
        dados={dados}
        mudandoWhitelist={j.mudandoWhitelist}
        aoAbrirAcao={(acao, jogador) => setAberto({ acao, jogador })}
        aoAlternarWhitelist={(ligada) => void j.alternarWhitelist(ligada)}
        aoAdicionar={(lista, nome) => j.adicionar(lista, nome)}
        aoConfirmarMudanca={(lista, nome, adicionar) => j.mudarLista(lista, nome, adicionar)}
        aoVerSessoes={setSessoes}
        aoMudarModo={j.mudarModo}
        mudandoModo={j.mudandoModo}
      />
      <ModalAcaoJogador
        aberto={aberto}
        online={dados.online.map((o) => o.nome)}
        acoes={acoes}
        aoFechar={() => setAberto(null)}
        aoConcluir={() => void j.recarregar()}
      />
      {sessoes && (
        <ModalSessoes jogador={sessoes} carregar={j.verSessoes} aoFechar={() => setSessoes(null)} />
      )}
    </>
  )
}
