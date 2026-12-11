import { TelaBackups } from './TelaBackups'
import { useBackups } from './useBackups'

export function Pagina() {
  const b = useBackups()
  return (
    <TelaBackups
      situacao={b.situacao}
      agora={new Date()}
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
