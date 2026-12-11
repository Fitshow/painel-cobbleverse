import { useState } from 'react'

import { dadosExemplo } from './exemplo'
import { ModalAcaoJogador } from './ModalAcaoJogador'
import { TelaJogadores } from './TelaJogadores'
import type { AcaoNaLinha, DadosJogadores, ListaEditavel } from './tipos'

/** Até a #46, a tela usa dados de exemplo e as listas mudam só na memória. */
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
      <ModalAcaoJogador aberto={aberto} aoFechar={() => setAberto(null)} />
    </>
  )
}
