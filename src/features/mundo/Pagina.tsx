import { TelaMundo } from './TelaMundo'
import { useMundo } from './useMundo'

export function Pagina() {
  const m = useMundo()
  return (
    <TelaMundo
      mundo={m.mundo}
      servidorDesligado={m.servidorDesligado}
      servidorOnline={m.servidorOnline}
      jogadores={m.jogadores}
      chunky={m.chunky}
      blueMap={m.blueMap}
      aoIniciarChunky={m.iniciarChunky}
      aoAcaoChunky={m.acaoChunky}
      aoAbrirBlueMap={m.abrirBlueMap}
      catalogo={m.catalogo}
      aoLocalizar={m.localizar}
      aoBuscarLedger={m.buscarLedger}
      aoResetar={m.resetar}
    />
  )
}
