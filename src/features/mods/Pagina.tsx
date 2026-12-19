import { TelaMods } from './TelaMods'
import { useMods } from './useMods'

export function Pagina() {
  const m = useMods()
  return (
    <TelaMods
      situacao={m.situacao}
      servidorDesligado={m.servidorDesligado}
      adicionando={m.adicionando}
      pendente={m.pendente}
      aoAlternar={(p, ligar) => void m.alternar(p, ligar)}
      aoConfirmar={m.confirmar}
      aoCancelar={m.cancelar}
      aoTentarDeNovo={() => void m.recarregar()}
    />
  )
}
