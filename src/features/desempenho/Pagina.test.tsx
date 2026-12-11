import { act, render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'

import { ErroApi, obterBackend } from '@/shared/api'
import { criarBackendSimulado, type BackendSimulado } from '@/shared/api/simulado'
import { ProvedorToasts } from '@/shared/ui'

import { Pagina } from './Pagina'
import { INTERVALO_METRICAS, INTERVALO_RELATORIO } from './useDesempenho'

vi.mock('@/shared/api', async (original) => ({
  ...(await original<typeof import('@/shared/api')>()),
  obterBackend: vi.fn(),
}))

// O gráfico de verdade (720 pontos × 3, com as tabelas "Ver dados") deixa estes testes lentos no
// Windows; aqui só importa a página. O LineChart tem os próprios testes e aparece inteiro nos da
// TelaDesempenho.
vi.mock('@/shared/ui', async (original) => ({
  ...(await original<typeof import('@/shared/ui')>()),
  LineChart: ({ titulo, serie }: { titulo: string; serie: readonly unknown[] }) => (
    <figure aria-label={titulo} data-pontos={serie.length} />
  ),
}))

let backend: BackendSimulado

beforeEach(() => {
  backend = criarBackendSimulado()
  vi.mocked(obterBackend).mockResolvedValue(backend)
})

afterEach(() => vi.useRealTimers())

function montar() {
  render(
    <ProvedorToasts>
      <Pagina />
    </ProvedorToasts>,
  )
}

describe('Página Desempenho', () => {
  it('desligada mostra o aviso; ao ligar, mostra as métricas', async () => {
    const usuario = userEvent.setup()
    montar()
    expect(await screen.findByText('O servidor está desligado')).toBeInTheDocument()
    await usuario.click(screen.getByRole('button', { name: 'Iniciar servidor' }))
    expect(await screen.findByText('Entidades')).toBeInTheDocument()
    expect(screen.getByRole('figure', { name: 'TPS' })).toBeInTheDocument()
  })

  it('troca de período pede a série certa ao backend', async () => {
    const usuario = userEvent.setup()
    await backend.iniciarServidor()
    const serie = vi.spyOn(backend, 'serieMetricas')
    montar()
    await screen.findByText('Entidades')
    expect(serie).toHaveBeenLastCalledWith('1h')
    const grupo = screen.getByRole('group', { name: 'Período dos gráficos' })
    await usuario.click(within(grupo).getByRole('button', { name: '24 h' }))
    await waitFor(() => expect(serie).toHaveBeenLastCalledWith('24h'))
    await usuario.click(within(grupo).getByRole('button', { name: '15 min' }))
    await waitFor(() => expect(serie).toHaveBeenLastCalledWith('1h'))
    expect(within(grupo).getByRole('button', { name: '15 min' })).toHaveAttribute(
      'aria-pressed',
      'true',
    )
  })

  it('atualiza a cada 5 s', async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true })
    await backend.iniciarServidor()
    const atuais = vi.spyOn(backend, 'metricasAtuais')
    montar()
    await screen.findByText('Entidades')
    const antes = atuais.mock.calls.length
    await act(async () => {
      vi.advanceTimersByTime(INTERVALO_METRICAS)
    })
    expect(atuais.mock.calls.length).toBeGreaterThan(antes)
  })

  it('erro ao buscar mostra o estado de erro e tenta de novo', async () => {
    const usuario = userEvent.setup()
    await backend.iniciarServidor()
    vi.spyOn(backend, 'serieMetricas').mockRejectedValueOnce(new ErroApi('backend', 'Falhou.'))
    montar()
    expect(await screen.findByText('Não foi possível carregar as métricas')).toBeInTheDocument()
    await usuario.click(screen.getByRole('button', { name: 'Tentar de novo' }))
    expect(await screen.findByText('Entidades')).toBeInTheDocument()
  })

  it('relatório: em andamento com contagem, pronto e abrir', async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true, toFake: ['Date', 'setInterval', 'clearInterval'] })
    vi.setSystemTime(new Date('2026-12-11T12:00:00Z'))
    await backend.iniciarServidor()
    const abrir = vi.spyOn(backend, 'abrirRelatorioSpark').mockResolvedValue()
    montar()
    await screen.findByText('Entidades')
    await act(async () => {
      screen.getByRole('button', { name: 'Gerar relatório do Spark (30 s)' }).click()
    })
    expect(await screen.findByRole('button', { name: /Gerando relatório… 30 s/ })).toBeDisabled()
    await act(async () => {
      // O intervalo dispara numa fase que o teste não controla: o relógio fica entre 12:00:09 e
      // 12:00:10, então a contagem mostra 20 ou 21 s. O que importa é que ela desceu.
      vi.setSystemTime(new Date('2026-12-11T12:00:09Z'))
      vi.advanceTimersByTime(INTERVALO_RELATORIO)
    })
    expect(
      await screen.findByRole('button', { name: /Gerando relatório… (20|21) s/ }),
    ).toBeInTheDocument()
    await act(async () => {
      vi.setSystemTime(new Date('2026-12-11T12:00:30Z'))
      vi.advanceTimersByTime(INTERVALO_RELATORIO)
    })
    const botao = await screen.findByRole('button', { name: 'Abrir relatório' })
    await act(async () => botao.click())
    expect(abrir).toHaveBeenCalled()
  })

  it('erro ao gerar o relatório vira toast', async () => {
    const usuario = userEvent.setup()
    await backend.iniciarServidor()
    vi.spyOn(backend, 'gerarRelatorioSpark').mockRejectedValue(
      new ErroApi('backend', 'O Spark não está instalado neste servidor.'),
    )
    montar()
    await screen.findByText('Entidades')
    await usuario.click(screen.getByRole('button', { name: 'Gerar relatório do Spark (30 s)' }))
    expect(
      await screen.findByText(/Não foi possível gerar o relatório: O Spark não está instalado/),
    ).toBeInTheDocument()
  })
})
