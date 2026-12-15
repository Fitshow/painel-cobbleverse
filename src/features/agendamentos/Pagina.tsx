import { useEffect, useState } from 'react'

import { TelaAgendamentos } from './TelaAgendamentos'
import { useAgendamentos } from './useAgendamentos'

/** Hora atual, renovada a cada minuto, para o "Hoje, 21:00" não ficar parado. */
function useAgora(): Date {
  const [agora, setAgora] = useState(() => new Date())
  useEffect(() => {
    const relogio = setInterval(() => setAgora(new Date()), 60_000)
    return () => clearInterval(relogio)
  }, [])
  return agora
}

export function Pagina() {
  const agora = useAgora()
  const a = useAgendamentos()
  return (
    <TelaAgendamentos
      situacao={a.situacao}
      agora={agora}
      aoSalvar={a.salvar}
      aoAlternar={(tarefa, ativa) => void a.alternar(tarefa, ativa)}
      aoApagar={a.apagar}
      aoSalvarVigia={a.salvarVigia}
      aoValidarComando={a.validarComando}
      aoTentarDeNovo={() => void a.recarregar()}
    />
  )
}
