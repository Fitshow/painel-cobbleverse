import { TelaRede } from './TelaRede'
import { useRede } from './useRede'

export function Pagina() {
  return <TelaRede dados={useRede()} />
}
