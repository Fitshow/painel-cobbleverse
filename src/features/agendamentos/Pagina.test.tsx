import { act, render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'

import { ErroApi, obterBackend } from '@/shared/api'
import { criarBackendSimulado, type BackendSimulado } from '@/shared/api/simulado'
import { ProvedorToasts } from '@/shared/ui'

import { Pagina } from './Pagina'
import { EXECUCOES_NA_TELA, INTERVALO_ATUALIZAR } from './useAgendamentos'

vi.mock('@/shared/api', async (original) => ({
  ...(await original<typeof import('@/shared/api')>()),
  obterBackend: vi.fn(),
}))

let backend: BackendSimulado

beforeEach(() => {
  backend = criarBackendSimulado()
  vi.mocked(obterBackend).mockResolvedValue(backend)
})

function montar() {
  render(
    <ProvedorToasts>
      <Pagina />
    </ProvedorToasts>,
  )
}

async function criar(usuario: ReturnType<typeof userEvent.setup>, nome: string) {
  await usuario.click(screen.getByRole('button', { name: 'Nova tarefa' }))
  await usuario.type(screen.getByLabelText('Nome'), nome)
  await usuario.click(screen.getByRole('button', { name: 'Salvar' }))
  await screen.findByRole('button', { name: `Editar ${nome}` })
}

describe('Página Agendamentos', () => {
  it('carrega tarefas, execuções e a configuração do travamento', async () => {
    const execucoes = vi.spyOn(backend, 'execucoesAgenda')
    montar()
    expect(await screen.findByText('Nenhuma tarefa ainda')).toBeInTheDocument()
    expect(screen.getByText(/servidor reiniciado/)).toBeInTheDocument()
    expect(screen.getByRole('switch', { name: 'Reiniciar sozinho' })).toBeChecked()
    expect(execucoes).toHaveBeenCalledWith(EXECUCOES_NA_TELA)
  })

  it('cria, pausa, reativa e apaga uma tarefa', async () => {
    const usuario = userEvent.setup()
    montar()
    await screen.findByText('Nenhuma tarefa ainda')
    await criar(usuario, 'Reinício diário')
    expect(await screen.findByText('Tarefa criada.')).toBeInTheDocument()
    expect(screen.getByRole('row', { name: /Reinício diário/ })).toHaveTextContent(
      'Todo dia, 06:00',
    )

    await usuario.click(screen.getByRole('switch', { name: 'Pausar Reinício diário' }))
    expect(await screen.findByText('Reinício diário pausada.')).toBeInTheDocument()
    expect(await screen.findByRole('switch', { name: 'Ativar Reinício diário' })).not.toBeChecked()
    expect(screen.getByRole('row', { name: /Reinício diário/ })).toHaveTextContent('Pausada')
    await usuario.click(screen.getByRole('switch', { name: 'Ativar Reinício diário' }))
    expect(await screen.findByText('Reinício diário voltou a rodar.')).toBeInTheDocument()

    await usuario.click(screen.getByRole('button', { name: 'Editar Reinício diário' }))
    await usuario.click(screen.getByRole('button', { name: 'Apagar' }))
    await usuario.click(within(screen.getByRole('dialog')).getByRole('button', { name: 'Apagar' }))
    expect(await screen.findByText('Tarefa apagada.')).toBeInTheDocument()
    expect(await screen.findByText('Nenhuma tarefa ainda')).toBeInTheDocument()
  })

  it('edita uma tarefa salva', async () => {
    const usuario = userEvent.setup()
    montar()
    await screen.findByText('Nenhuma tarefa ainda')
    await criar(usuario, 'Backup')
    await usuario.click(screen.getByRole('button', { name: 'Editar Backup' }))
    await usuario.selectOptions(screen.getByLabelText('Tipo'), 'backup')
    await usuario.selectOptions(screen.getByLabelText('Dias'), 'uteis')
    await usuario.click(screen.getByRole('button', { name: 'Salvar' }))
    expect(await screen.findByText('Tarefa salva.')).toBeInTheDocument()
    expect(screen.getByRole('row', { name: /Backup/ })).toHaveTextContent('Dias úteis, 06:00')
  })

  it('segurança: o comando passa pela mesma normalização do Rust antes de salvar', async () => {
    const usuario = userEvent.setup()
    const validar = vi.spyOn(backend, 'validarComando')
    const salvar = vi.spyOn(backend, 'salvarTarefa')
    montar()
    await screen.findByText('Nenhuma tarefa ainda')
    await usuario.click(screen.getByRole('button', { name: 'Nova tarefa' }))
    await usuario.type(screen.getByLabelText('Nome'), 'Pré-gerar')
    await usuario.selectOptions(screen.getByLabelText('Tipo'), 'comando')
    await usuario.type(screen.getByLabelText('Comando'), '/chunky start')
    expect(await screen.findByText('chunky start', { selector: '.code' })).toBeInTheDocument()
    await usuario.click(screen.getByRole('button', { name: 'Salvar' }))
    await screen.findByRole('button', { name: 'Editar Pré-gerar' })
    expect(validar).toHaveBeenCalledWith('/chunky start')
    expect(salvar).toHaveBeenCalledWith(
      expect.objectContaining({ tipo: 'comando', comando: 'chunky start' }),
    )
  })

  it('pausar que falha mostra o erro', async () => {
    const usuario = userEvent.setup()
    montar()
    await screen.findByText('Nenhuma tarefa ainda')
    await criar(usuario, 'Reinício diário')
    vi.spyOn(backend, 'salvarTarefa').mockRejectedValueOnce(
      new ErroApi('backend', 'Essa tarefa não existe mais.'),
    )
    await usuario.click(screen.getByRole('switch', { name: 'Pausar Reinício diário' }))
    expect(await screen.findByText('Essa tarefa não existe mais.')).toBeInTheDocument()
  })

  it('salva o que fazer se o servidor travar, e mostra a recusa', async () => {
    const usuario = userEvent.setup()
    montar()
    const campo = await screen.findByLabelText('Máximo de tentativas por hora')
    await usuario.clear(campo)
    await usuario.type(campo, '5')
    await usuario.click(screen.getByRole('button', { name: 'Salvar configuração' }))
    expect(
      await screen.findByText('Configuração salva. Vale a partir do próximo travamento.'),
    ).toBeInTheDocument()
    await expect(backend.obterConfigVigia()).resolves.toEqual({ reiniciar: true, maximoPorHora: 5 })

    vi.spyOn(backend, 'salvarConfigVigia').mockRejectedValueOnce(
      new ErroApi('backend', 'A pasta de dados do painel não foi encontrada.'),
    )
    await usuario.click(screen.getByRole('switch', { name: 'Reiniciar sozinho' }))
    await usuario.click(screen.getByRole('button', { name: 'Salvar configuração' }))
    expect(
      await screen.findByText(
        'Não foi possível salvar: A pasta de dados do painel não foi encontrada.',
      ),
    ).toBeInTheDocument()
  })

  it('mostra as execuções novas sem sair da tela', async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true, toFake: ['setInterval', 'clearInterval'] })
    try {
      montar()
      await screen.findByText('Nenhuma tarefa ainda')
      vi.spyOn(backend, 'execucoesAgenda').mockResolvedValue([
        {
          quando: '2026-12-15T14:26',
          tarefa: 1,
          nome: 'Teste',
          resultado: 'pulada',
          detalhe: 'servidor desligado',
        },
      ])
      expect(screen.queryByText('Pulada · servidor desligado')).not.toBeInTheDocument()
      await act(async () => {
        vi.advanceTimersByTime(INTERVALO_ATUALIZAR)
      })
      expect(await screen.findByText('Pulada · servidor desligado')).toBeInTheDocument()
    } finally {
      vi.useRealTimers()
    }
  })

  it('erro ao carregar e tentar de novo', async () => {
    const usuario = userEvent.setup()
    vi.spyOn(backend, 'listarTarefas').mockRejectedValueOnce(new ErroApi('backend', 'falhou'))
    montar()
    expect(await screen.findByText('Não foi possível ler os agendamentos')).toBeInTheDocument()
    await usuario.click(screen.getByRole('button', { name: /Tentar de novo/ }))
    await waitFor(() => expect(screen.getByText('Nenhuma tarefa ainda')).toBeInTheDocument())
  })
})
