import { useEffect, useState } from 'react'

import { TelaBackups } from './TelaBackups'
import { useBackups } from './useBackups'

/** Hora atual, renovada a cada minuto, para o "há X min" não ficar parado. */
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
  const b = useBackups()
  return (
    <TelaBackups
      situacao={b.situacao}
      agora={agora}
      servidorDesligado={b.servidorDesligado}
      backupEmAndamento={b.backupEmAndamento}
      progressoRestauracao={b.progresso}
      aoAbrirPasta={() => void b.abrirPasta()}
      aoFazerBackup={b.fazerBackup}
      aoApagar={b.apagar}
      aoRestaurar={b.restaurar}
      aoSalvarTextile={b.salvarTextile}
      aoTentarDeNovo={() => void b.recarregar()}
    />
  )
}
