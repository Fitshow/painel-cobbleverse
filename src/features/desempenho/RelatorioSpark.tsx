import { linkSparkValido, type EstadoRelatorioSpark } from '@/shared/api'
import { Button, CopyButton } from '@/shared/ui'

export interface RelatorioSparkProps {
  relatorio: EstadoRelatorioSpark
  /** Segundos que faltam no perfil em andamento. */
  faltam: number | null
  aoGerar: () => void
  aoAbrir: () => void
  /** Motivo para não gerar agora (ex.: servidor desligado). */
  motivoDesabilitado?: string | null
}

/** Botão do relatório do Spark e o que aconteceu com o último: em andamento, pronto ou erro. */
export function RelatorioSpark({
  relatorio,
  faltam,
  aoGerar,
  aoAbrir,
  motivoDesabilitado,
}: RelatorioSparkProps) {
  const emAndamento = relatorio.estado === 'emAndamento'
  // O adaptador já confere o link; a tela confere de novo antes de oferecer abrir.
  const link =
    relatorio.estado === 'pronto' && linkSparkValido(relatorio.link) ? relatorio.link : null

  return (
    <div className="desempenho-relatorio">
      <Button
        variante="primary"
        carregando={emAndamento}
        motivoDesabilitado={emAndamento ? null : motivoDesabilitado}
        onClick={aoGerar}
      >
        {emAndamento
          ? `Gerando relatório… ${faltam ?? relatorio.segundos} s`
          : 'Gerar relatório do Spark (30 s)'}
      </Button>
      <div className="desempenho-relatorio-estado" role="status">
        {link && (
          <>
            <span className="caption subtle">Relatório pronto:</span>
            <Button variante="ghost" tamanho="sm" onClick={aoAbrir}>
              Abrir relatório
            </Button>
            <CopyButton texto={link} rotulo="Copiar link" />
          </>
        )}
        {relatorio.estado === 'erro' && (
          <span className="caption desempenho-relatorio-erro">{relatorio.mensagem}</span>
        )}
      </div>
    </div>
  )
}
