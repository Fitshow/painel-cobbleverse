import { render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'

import type { EstadoRelatorioSpark, SerieMetricas } from '@/shared/api'
import { ProvedorToasts } from '@/shared/ui'
import { maliciosas } from '@/test/maliciosas'

import { TelaDesempenho, type DadosDesempenho, type TelaDesempenhoProps } from './TelaDesempenho'

const GB = 1024 ** 3

const serie: SerieMetricas = {
  pontos: Array.from({ length: 20 }, (_, i) => ({
    instante: 1_796_900_000 + i * 5,
    tps: 19.8,
    mspt: 31,
    memoriaBytes: 7.2 * GB,
    cpu: 208,
  })),
  marcadores: [{ instante: 1_796_900_050, tipo: 'backup', detalhe: null }],
}

const dados: DadosDesempenho = {
  atual: serie.pontos[19],
  serie,
  memoriaMaximaBytes: 12 * GB,
  nucleos: 8,
}

function montar(props: Partial<TelaDesempenhoProps> = {}) {
  const aoMudarPeriodo = vi.fn()
  const aoGerarRelatorio = vi.fn()
  const aoAbrirRelatorio = vi.fn()
  const aoIniciar = vi.fn()
  render(
    <ProvedorToasts>
      <TelaDesempenho
        situacao={{ tipo: 'pronto', dados }}
        periodo="1h"
        aoMudarPeriodo={aoMudarPeriodo}
        relatorio={{ estado: 'ocioso' }}
        faltam={null}
        aoGerarRelatorio={aoGerarRelatorio}
        aoAbrirRelatorio={aoAbrirRelatorio}
        aoIniciar={aoIniciar}
        larguraGraficos={800}
        {...props}
      />
    </ProvedorToasts>,
  )
  return { aoMudarPeriodo, aoGerarRelatorio, aoAbrirRelatorio, aoIniciar }
}

function kpi(rotulo: string) {
  return screen.getByText(rotulo, { selector: '.kpi *, .kpi' }).closest('.kpi') as HTMLElement
}

describe('TelaDesempenho', () => {
  it('mostra os 6 indicadores', () => {
    montar()
    expect(kpi('TPS')).toHaveTextContent('19,8')
    expect(kpi('MSPT')).toHaveTextContent('31')
    expect(kpi('Memória')).toHaveTextContent('7,2')
    expect(kpi('Memória')).toHaveTextContent('de 12 GB (60%)')
    expect(kpi('CPU (Java)')).toHaveTextContent('26')
    expect(kpi('CPU (Java)')).toHaveTextContent('8 núcleos')
    expect(kpi('Entidades')).toHaveTextContent('Ainda não coletado')
    expect(kpi('Chunks carregados')).toHaveTextContent('Ainda não coletado')
  })

  it('mostra os gráficos de TPS, memória e CPU com o marcador do backup', () => {
    montar()
    for (const nome of ['TPS', 'Memória', 'CPU do processo Java']) {
      expect(screen.getByRole('figure', { name: nome })).toBeInTheDocument()
    }
    expect(screen.getAllByText('Backup').length).toBeGreaterThanOrEqual(3)
    expect(screen.getByText('Limite 12 GB')).toBeInTheDocument()
  })

  it('troca de período', async () => {
    const usuario = userEvent.setup()
    const { aoMudarPeriodo } = montar()
    const grupo = screen.getByRole('group', { name: 'Período dos gráficos' })
    expect(within(grupo).getByRole('button', { name: '1 h' })).toHaveAttribute(
      'aria-pressed',
      'true',
    )
    await usuario.click(within(grupo).getByRole('button', { name: '6 h' }))
    expect(aoMudarPeriodo).toHaveBeenCalledWith('6h')
    await usuario.click(within(grupo).getByRole('button', { name: '15 min' }))
    expect(aoMudarPeriodo).toHaveBeenLastCalledWith('15m')
  })

  it('desligado: aviso com Iniciar e relatório desabilitado', async () => {
    const usuario = userEvent.setup()
    const { aoIniciar, aoGerarRelatorio } = montar({ situacao: { tipo: 'desligado' } })
    expect(screen.queryByText('Entidades')).toBeNull()
    await usuario.click(screen.getByRole('button', { name: 'Iniciar servidor' }))
    expect(aoIniciar).toHaveBeenCalled()
    const gerar = screen.getByRole('button', { name: 'Gerar relatório do Spark (30 s)' })
    expect(gerar).toBeDisabled()
    expect(gerar).toHaveAccessibleDescription('O relatório precisa do servidor ligado.')
    expect(aoGerarRelatorio).not.toHaveBeenCalled()
  })

  it('erro', () => {
    montar({ situacao: { tipo: 'erro', erro: new Error('falhou') } })
    expect(screen.getByText('Não foi possível carregar as métricas')).toBeInTheDocument()
  })

  it('carregando', () => {
    montar({ situacao: { tipo: 'carregando' } })
    expect(screen.getByText('Carregando as métricas')).toBeInTheDocument()
  })

  it('relatório em andamento', () => {
    const emAndamento: EstadoRelatorioSpark = { estado: 'emAndamento', desde: 1, segundos: 30 }
    const { aoGerarRelatorio } = montar({ relatorio: emAndamento, faltam: 12 })
    const botao = screen.getByRole('button', { name: /Gerando relatório… 12 s/ })
    expect(botao).toBeDisabled()
    expect(aoGerarRelatorio).not.toHaveBeenCalled()
  })

  it('relatório pronto oferece abrir e copiar o link', async () => {
    const usuario = userEvent.setup()
    const { aoAbrirRelatorio, aoGerarRelatorio } = montar({
      relatorio: { estado: 'pronto', link: 'https://spark.lucko.me/AbC123', em: 1 },
    })
    await usuario.click(screen.getByRole('button', { name: 'Abrir relatório' }))
    expect(aoAbrirRelatorio).toHaveBeenCalled()
    expect(screen.getByRole('button', { name: 'Copiar link' })).toBeInTheDocument()
    await usuario.click(screen.getByRole('button', { name: 'Gerar relatório do Spark (30 s)' }))
    expect(aoGerarRelatorio).toHaveBeenCalled()
  })

  it('relatório com erro mostra a mensagem como texto', () => {
    const mensagem = maliciosas('textoServidor')[1]
    montar({ relatorio: { estado: 'erro', mensagem } })
    expect(screen.getByText(mensagem)).toBeInTheDocument()
    expect(document.querySelector('img[src="x"]')).toBeNull()
  })

  it('segurança: link do relatório só abre se for do Spark', () => {
    for (const link of [
      'https://evil.com/AbC123',
      'javascript:alert(1)',
      'https://spark.lucko.me.evil.com/x',
      ...maliciosas('urlsWebhook'),
    ]) {
      // Sem os gráficos, que não mudam nada aqui e deixavam o teste lento.
      const { unmount } = render(
        <ProvedorToasts>
          <TelaDesempenho
            situacao={{ tipo: 'carregando' }}
            periodo="1h"
            aoMudarPeriodo={vi.fn()}
            relatorio={{ estado: 'pronto', link, em: 1 }}
            faltam={null}
            aoGerarRelatorio={vi.fn()}
            aoAbrirRelatorio={vi.fn()}
            larguraGraficos={400}
          />
        </ProvedorToasts>,
      )
      expect(screen.queryByRole('button', { name: 'Abrir relatório' }), link).toBeNull()
      expect(screen.queryByRole('button', { name: 'Copiar link' }), link).toBeNull()
      expect(document.querySelector('a[href]')).toBeNull()
      unmount()
    }
  })

  it('segurança: nome de jogador nos marcadores aparece como texto', () => {
    const nome = maliciosas('textoServidor')[0]
    montar({
      situacao: {
        tipo: 'pronto',
        dados: {
          ...dados,
          serie: {
            ...serie,
            marcadores: [{ instante: 1_796_900_050, tipo: 'entrada', detalhe: nome }],
          },
        },
      },
    })
    expect(screen.getAllByText(`${nome} entrou`).length).toBeGreaterThanOrEqual(1)
    expect(document.querySelector('script')).toBeNull()
  })
})
