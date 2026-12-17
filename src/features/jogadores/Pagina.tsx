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
  acaoJogador: async (acao, jogador, motivo) =>
    (await obterBackend()).acaoJogador(acao, jogador, motivo),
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

  /** Até a #46, o resultado do Kick e do Ban também muda só na memória. */
  function concluir(acao: 'kick' | 'ban', jogador: string, motivo: string | null) {
    setDados((d) => {
      const online = d.online.filter((j) => j.nome !== jogador)
      if (acao === 'kick' || d.listas.banidos.some((b) => b.nome === jogador)) {
        return { ...d, online }
      }
      // Banido perde os privilégios: deixa de ser operador e sai da whitelist.
      const banidos = [...d.listas.banidos, { nome: jogador, motivo, desde: null }]
      const ops = d.listas.ops.filter((j) => j.nome !== jogador)
      const whitelist = d.listas.whitelist.filter((j) => j.nome !== jogador)
      return { ...d, online, listas: { ...d.listas, banidos, ops, whitelist } }
    })
  }

  return (
    <>
      <TelaJogadores
        dados={dados}
        aoAbrirAcao={(acao, jogador) => setAberto({ acao, jogador })}
        aoAlternarWhitelist={(ligada) => setDados((d) => ({ ...d, whitelistLigada: ligada }))}
        aoAdicionar={(lista, nome) => {
          mudarLista(lista, (nomes) => (nomes.includes(nome) ? nomes : [...nomes, nome]))
          // Quem entra na whitelist aparece no histórico, ainda sem tempo jogado.
          if (lista === 'whitelist') {
            setDados((d) =>
              d.historico.some((h) => h.nome === nome)
                ? d
                : { ...d, historico: [...d.historico, { nome, minutosSemana: 0 }] },
            )
          }
        }}
        aoRemover={(lista, nome) => {
          mudarLista(lista, (nomes) => nomes.filter((n) => n !== nome))
          // Desbanido volta para a whitelist.
          if (lista === 'banidos') {
            mudarLista('whitelist', (nomes) => (nomes.includes(nome) ? nomes : [...nomes, nome]))
          }
        }}
      />
      <ModalAcaoJogador
        aberto={aberto}
        online={dados.online.map((j) => j.nome)}
        acoes={acoes}
        aoFechar={() => setAberto(null)}
        aoConcluir={concluir}
      />
    </>
  )
}
