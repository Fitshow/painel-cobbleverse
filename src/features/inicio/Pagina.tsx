import { ErrorState, LoadingState } from '@/shared/ui'

import { TelaInicio } from './TelaInicio'
import { useInicio } from './useInicio'

export const MOTIVO_BACKUP_DESLIGADO = 'Ligue o servidor para fazer backup.'

export function Pagina() {
  const { situacao, backupEmAndamento, fazerBackup, recarregar } = useInicio()
  if (situacao.tipo === 'carregando') {
    return (
      <div className="tela-compacta tela-arejada">
        <LoadingState rotulo="Carregando o Início" />
      </div>
    )
  }
  if (situacao.tipo === 'erro') {
    return (
      <div className="tela-compacta tela-arejada">
        <ErrorState
          erro={situacao.erro}
          titulo="Não foi possível ler o servidor"
          aoTentarDeNovo={() => void recarregar()}
        />
      </div>
    )
  }
  return (
    <TelaInicio
      dados={situacao.dados}
      aoFazerBackup={() => void fazerBackup()}
      backupEmAndamento={backupEmAndamento}
      motivoBackup={situacao.dados.estado === 'online' ? null : MOTIVO_BACKUP_DESLIGADO}
    />
  )
}
