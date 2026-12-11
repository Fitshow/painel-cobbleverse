import { useState } from 'react'

import { normalizarErro, obterBackend } from '@/shared/api'
import { useToasts } from '@/shared/ui'

import type { PeriodoTela } from './dados'
import { TelaDesempenho } from './TelaDesempenho'
import { useMetricas, useRelatorioSpark } from './useDesempenho'

export function Pagina() {
  const [periodo, setPeriodo] = useState<PeriodoTela>('1h')
  const { situacao, tentarDeNovo } = useMetricas(periodo)
  const { relatorio, faltam, gerar, abrir } = useRelatorioSpark()
  const { mostrar } = useToasts()

  async function iniciar() {
    try {
      await (await obterBackend()).iniciarServidor()
    } catch (e) {
      mostrar('erro', normalizarErro(e).message)
    }
  }

  return (
    <TelaDesempenho
      situacao={situacao}
      periodo={periodo}
      aoMudarPeriodo={setPeriodo}
      relatorio={relatorio}
      faltam={faltam}
      aoGerarRelatorio={() => void gerar()}
      aoAbrirRelatorio={() => void abrir()}
      aoIniciar={() => void iniciar()}
      aoTentarDeNovo={tentarDeNovo}
    />
  )
}
