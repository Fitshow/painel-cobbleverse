import { useState } from 'react'

import { obterBackend } from '@/shared/api'

import type { AcoesJogador } from './acoes'
import { dadosExemplo } from './exemplo'
import { ModalAcaoJogador } from './ModalAcaoJogador'
import { TelaJogadores } from './TelaJogadores'
import type { AcaoNaLinha, DadosJogadores, ListaEditavel } from './tipos'

/** Os modais Teleportar e Dar item falam com o backend (prévia e envio passam pelo Rust). */
const acoes: AcoesJogador = {
  previaTeleporte: async (jogador, destino) =>
    (await obterBackend()).previaTeleporte(jogador, destino),
  teleportar: async (jogador, destino) => (await obterBackend()).teleportar(jogador, destino),
  previaDarItem: async (jogador, item, quantidade) =>
    (await obterBackend()).previaDarItem(jogador, item, quantidade),
  darItem: async (jogador, item, quantidade) =>
    (await obterBackend()).darItem(jogador, item, quantidade),
  itens: async () => (await obterBackend()).catalogo('item'),
}

/** Até a #46, a lista de jogadores vem de exemplo e as listas mudam só na memória. */
export function Pagina() {
  const [dados, setDados] = useState<DadosJogadores>(dadosExemplo)
  const [aberto, setAberto] = useState<{ acao: AcaoNaLinha; jogador: string } | null>(null)

  function mudarLista(lista: ListaEditavel, mudar: (nomes: string[]) => string[]) {
    setDados((d) => {
      const nomes = mudar(d.listas[lista].map((j) => j.nome))
      const listas =
        lista === 'banidos'
          ? { ...d.listas, banidos: nomes.map((nome) => ({ nome, motivo: null, desde: null })) }
          : { ...d.listas, [lista]: nomes.map((nome) => ({ nome, uuid: '' })) }
      return { ...d, listas }
    })
  }

  return (
    <>
      <TelaJogadores
        dados={dados}
        aoAbrirAcao={(acao, jogador) => setAberto({ acao, jogador })}
        aoAlternarWhitelist={(ligada) => setDados((d) => ({ ...d, whitelistLigada: ligada }))}
        aoAdicionar={(lista, nome) =>
          mudarLista(lista, (nomes) => (nomes.includes(nome) ? nomes : [...nomes, nome]))
        }
        aoRemover={(lista, nome) => mudarLista(lista, (nomes) => nomes.filter((n) => n !== nome))}
      />
      <ModalAcaoJogador
        aberto={aberto}
        online={dados.online.map((j) => j.nome)}
        acoes={acoes}
        aoFechar={() => setAberto(null)}
      />
    </>
  )
}
