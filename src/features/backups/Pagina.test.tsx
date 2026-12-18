import { act, render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import type { MockInstance } from 'vitest'

import { ErroApi, obterBackend } from '@/shared/api'
import { criarBackendSimulado, type BackendSimulado } from '@/shared/api/simulado'
import { ProvedorToasts } from '@/shared/ui'

import { Pagina } from './Pagina'
import { AVISO_DISCO, INTERVALO_BACKUP } from './useBackups'

vi.mock('@/shared/api', async (original) => ({
  ...(await original<typeof import('@/shared/api')>()),
  obterBackend: vi.fn(),
}))

let backend: BackendSimulado

beforeEach(() => {
  backend = criarBackendSimulado()
  vi.mocked(obterBackend).mockResolvedValue(backend)
})

afterEach(() => vi.useRealTimers())

/**
 * Avança o intervalo de 2 s até a tela consultar o backup de novo. O botão "Fazendo backup…"
 * aparece antes de o React criar o setInterval (o efeito roda depois da renderização); avançar o
 * relógio uma vez só podia cair antes disso, e aí a consulta esperava 2 s de verdade, mais que o
 * findByText aguenta (#153).
 */
async function avancarAteConsultar(estado: MockInstance) {
  const antes = estado.mock.calls.length
  await vi.waitFor(async () => {
    await act(async () => {
      vi.advanceTimersByTime(INTERVALO_BACKUP)
    })
    expect(estado.mock.calls.length).toBeGreaterThan(antes)
  })
}

function montar() {
  render(
    <ProvedorToasts>
      <Pagina />
    </ProvedorToasts>,
  )
}

describe('Página Backups', () => {
  it('carrega a lista, o espaço e a configuração do Textile', async () => {
    montar()
    expect(await screen.findByRole('heading', { name: 'Backups salvos (12)' })).toBeInTheDocument()
    expect(screen.getByLabelText('Intervalo entre backups')).toHaveValue('3600')
    expect(screen.getByLabelText('Quantos manter')).toHaveValue('10')
  })

  it('restaurar só com o servidor desligado, com toast no fim', async () => {
    const usuario = userEvent.setup()
    montar()
    await screen.findByRole('heading', { name: 'Backups salvos (12)' })
    const [primeiro] = screen.getAllByRole('button', { name: 'Restaurar' })
    await waitFor(() => expect(primeiro).toBeEnabled())
    await usuario.click(primeiro)
    await usuario.type(screen.getByLabelText(/Digite RESTAURAR/), 'RESTAURAR')
    await usuario.click(screen.getByRole('button', { name: 'Restaurar backup' }))
    expect(
      await screen.findByText(
        /Backup restaurado. O mundo anterior ficou em backups\/mundos-antigos\/antes-de-restaurar\/world_antes_restaurar_simulado/,
      ),
    ).toBeInTheDocument()
    await act(async () => backend.iniciarServidor())
    await waitFor(() =>
      expect(screen.getAllByRole('button', { name: 'Restaurar' })[0]).toBeDisabled(),
    )
  })

  it('fazer backup agora: acompanha até concluir e recarrega a lista', async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true, toFake: ['Date', 'setInterval', 'clearInterval'] })
    vi.setSystemTime(new Date('2026-12-11T12:00:00Z'))
    await backend.iniciarServidor()
    const usuario = userEvent.setup({ advanceTimers: vi.advanceTimersByTime })
    const estado = vi.spyOn(backend, 'estadoBackup')
    montar()
    await screen.findByRole('heading', { name: 'Backups salvos (12)' })
    await usuario.click(screen.getByRole('button', { name: 'Fazer backup agora' }))
    await usuario.type(screen.getByLabelText('Comentário (opcional)'), 'antes da raid')
    await usuario.click(screen.getByRole('button', { name: 'Fazer backup' }))
    expect(await screen.findByRole('button', { name: /Fazendo backup…/ })).toBeDisabled()
    vi.setSystemTime(new Date('2026-12-11T12:00:06Z'))
    await avancarAteConsultar(estado)
    expect(await screen.findByText('Backup concluído.')).toBeInTheDocument()
    expect(await screen.findByRole('heading', { name: 'Backups salvos (13)' })).toBeInTheDocument()
  })

  it('toast de aviso quando o backup falha', async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true, toFake: ['setInterval', 'clearInterval'] })
    const estado = vi
      .spyOn(backend, 'estadoBackup')
      .mockResolvedValueOnce({ estado: 'emAndamento', desde: 1 })
      .mockResolvedValue({ estado: 'erro', mensagem: 'O Textile Backup não conseguiu terminar.' })
    montar()
    expect(await screen.findByRole('button', { name: /Fazendo backup…/ })).toBeInTheDocument()
    await avancarAteConsultar(estado)
    expect(
      await screen.findByText(/O backup falhou: O Textile Backup não conseguiu terminar./),
    ).toBeInTheDocument()
  })

  it('toast de aviso quando o disco está abaixo de 10 GB (uma vez)', async () => {
    vi.spyOn(backend, 'espacoBackups').mockResolvedValue({
      livreBytes: 5 * 1024 ** 3,
      totalBytes: 100 * 1024 ** 3,
      usadoBytes: 1,
      poucoEspaco: true,
    })
    montar()
    expect(await screen.findByText(AVISO_DISCO)).toBeInTheDocument()
  })

  it('apagar e salvar configuração avisam e recarregam', async () => {
    const usuario = userEvent.setup()
    montar()
    await screen.findByRole('heading', { name: 'Backups salvos (12)' })
    await usuario.click(screen.getAllByRole('button', { name: 'Apagar' })[0])
    await usuario.click(screen.getByRole('button', { name: 'Apagar backup' }))
    expect(await screen.findByText('Backup apagado.')).toBeInTheDocument()
    expect(await screen.findByRole('heading', { name: 'Backups salvos (11)' })).toBeInTheDocument()
    await usuario.selectOptions(screen.getByLabelText('Intervalo entre backups'), 'A cada 6 horas')
    await usuario.click(screen.getByRole('button', { name: 'Salvar configuração' }))
    expect(await screen.findByText(/Vale a partir do próximo início/)).toBeInTheDocument()
    await waitFor(() =>
      expect(screen.getByLabelText('Intervalo entre backups')).toHaveValue('21600'),
    )
  })

  it('erros viram estado de erro ou toast', async () => {
    const usuario = userEvent.setup()
    vi.spyOn(backend, 'listarBackups').mockRejectedValueOnce(
      new ErroApi('backend', 'Configure a pasta.'),
    )
    vi.spyOn(backend, 'abrirPastaBackups').mockRejectedValue(
      new ErroApi('backend', 'A pasta não existe.'),
    )
    vi.spyOn(backend, 'salvarConfigTextile').mockRejectedValue(
      new ErroApi('backend', 'Disco cheio.'),
    )
    montar()
    expect(await screen.findByText('Não foi possível ler os backups')).toBeInTheDocument()
    await usuario.click(screen.getByRole('button', { name: 'Tentar de novo' }))
    await screen.findByRole('heading', { name: 'Backups salvos (12)' })
    await usuario.click(screen.getByRole('button', { name: 'Abrir pasta' }))
    expect(await screen.findByText('A pasta não existe.')).toBeInTheDocument()
    await usuario.selectOptions(screen.getByLabelText('Quantos manter'), '24 backups')
    await usuario.click(screen.getByRole('button', { name: 'Salvar configuração' }))
    expect(
      await screen.findByText(/Não foi possível salvar a configuração: Disco cheio./),
    ).toBeInTheDocument()
  })
})
