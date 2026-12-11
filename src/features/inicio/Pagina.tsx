import { dadosExemplo } from './exemplo'
import { TelaInicio } from './TelaInicio'

/** Até a #35, a tela mostra dados de exemplo e o backup fica desabilitado. */
export function Pagina() {
  return <TelaInicio dados={dadosExemplo} motivoBackup="Os backups chegam com a tela de Backups." />
}
