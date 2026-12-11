import { TelaMods } from './TelaMods'
import { useMods } from './useMods'

export function Pagina() {
  const m = useMods()
  return (
    <TelaMods
      situacao={m.situacao}
      servidorDesligado={m.servidorDesligado}
      adicionando={m.adicionando}
      conflito={m.conflito}
      aoAlternar={(p, ligar) => void m.alternar(p, ligar)}
      aoSubstituir={m.substituir}
      aoCancelarSubstituir={m.cancelarSubstituir}
      aoTentarDeNovo={() => void m.recarregar()}
    />
  )
}
