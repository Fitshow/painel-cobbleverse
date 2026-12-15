import { TelaConfiguracoes } from './TelaConfiguracoes'
import { useConfiguracoes } from './useConfiguracoes'

export function Pagina() {
  return <TelaConfiguracoes {...useConfiguracoes()} />
}
