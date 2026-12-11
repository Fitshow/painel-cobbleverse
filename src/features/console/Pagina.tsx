import { useLogAoVivo } from './useLogAoVivo'
import { VisualizadorLog } from './VisualizadorLog'

export function Pagina() {
  const linhas = useLogAoVivo()
  return <VisualizadorLog linhas={linhas} />
}
