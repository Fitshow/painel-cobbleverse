import { render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'

import { ErroApi, type TarefaNaTela } from '@/shared/api'

import { TelaAgendamentos, type TelaAgendamentosProps } from './TelaAgendamentos'
import type { DadosAgendamentos } from './useAgendamentos'

const agora = new Date(2026, 11, 14, 10, 0)

const reinicio: TarefaNaTela = {
  id: 1,
  nome: 'Reinício diário',
  tipo: 'reiniciar',
  hora: 6,
  minuto: 0,
  dias: { modo: 'todos' },
  avisar: true,
  pularComJogadores: false,
  ativa: true,
  proxima: '2026-12-15T06:00',
}

const chunky: TarefaNaTela = {
  id: 2,
  nome: 'Pré-gerar borda',
  tipo: 'comando',
  comando: 'chunky start',
  hora: 4,
  minuto: 0,
  dias: { modo: 'escolhidos', dias: [0] },
  avisar: false,
  pularComJogadores: true,
  ativa: false,
  proxima: null,
}

const dados: DadosAgendamentos = {
  tarefas: [reinicio, chunky],
  execucoes: [
    {
      quando: '2026-12-14T06:00',
      tarefa: 1,
      nome: 'Reinício diário',
      resultado: 'concluida',
      detalhe: 'servidor reiniciado',
    },
    {
      quando: '2026-12-14T03:00',
      tarefa: 3,
      nome: 'Backup',
      resultado: 'erro',
      detalhe: 'sem resposta',
    },
  ],
  vigia: { reiniciar: true, maximoPorHora: 3 },
}

function montar(props: Partial<TelaAgendamentosProps> = {}) {
  const tudo: TelaAgendamentosProps = {
    situacao: { tipo: 'pronto', dados },
    agora,
    aoSalvar: vi.fn().mockResolvedValue(undefined),
    aoAlternar: vi.fn(),
    aoApagar: vi.fn().mockResolvedValue(undefined),
    aoSalvarVigia: vi.fn().mockResolvedValue(undefined),
    aoValidarComando: vi.fn(async (c: string) => c.trim().replace(/^\//, '')),
    ...props,
  }
  render(<TelaAgendamentos {...tudo} />)
  return tudo
}

describe('Tela Agendamentos', () => {
  it('mostra as tarefas, as execuções e o bloco do travamento', () => {
    montar()
    const tabela = screen.getByRole('table', { name: 'Tarefas agendadas' })
    const [, primeira, segunda] = within(tabela).getAllByRole('row')
    expect(primeira).toHaveTextContent('Reinício diário')
    expect(primeira).toHaveTextContent('Todo dia, 06:00')
    expect(primeira).toHaveTextContent('Amanhã, 06:00')
    expect(primeira).toHaveTextContent('Avisa 5 e 1 min antes')
    expect(segunda).toHaveTextContent('Comando: chunky start')
    expect(segunda).toHaveTextContent('Pausada')
    expect(segunda).toHaveTextContent('Pula com jogadores online')
    expect(screen.getByText('Concluída · servidor reiniciado')).toBeInTheDocument()
    expect(screen.getByText('Erro · sem resposta')).toBeInTheDocument()
    expect(screen.getByRole('switch', { name: 'Reiniciar sozinho' })).toBeChecked()
    expect(screen.getByLabelText('Máximo de tentativas por hora')).toHaveValue('3')
    expect(screen.getByText(/Escolha uma tarefa na lista/)).toBeInTheDocument()
  })

  it('carregando, erro e lista vazia', async () => {
    const aoTentarDeNovo = vi.fn()
    const { unmount } = render(
      <TelaAgendamentos
        {...montarProps({ situacao: { tipo: 'erro', erro: new ErroApi('backend', 'falhou') } })}
        aoTentarDeNovo={aoTentarDeNovo}
      />,
    )
    expect(screen.getByText('Não foi possível ler os agendamentos')).toBeInTheDocument()
    await userEvent.click(screen.getByRole('button', { name: /Tentar de novo/ }))
    expect(aoTentarDeNovo).toHaveBeenCalled()
    unmount()

    const carregando = render(
      <TelaAgendamentos {...montarProps({ situacao: { tipo: 'carregando' } })} />,
    )
    expect(screen.getByRole('button', { name: 'Nova tarefa' })).toBeDisabled()
    carregando.unmount()

    render(
      <TelaAgendamentos
        {...montarProps({
          situacao: { tipo: 'pronto', dados: { ...dados, tarefas: [], execucoes: [] } },
        })}
      />,
    )
    expect(screen.getByText('Nenhuma tarefa ainda')).toBeInTheDocument()
    expect(screen.getByText('Nenhuma tarefa rodou ainda.')).toBeInTheDocument()
  })

  it('cria uma tarefa de mensagem em dias escolhidos', async () => {
    const usuario = userEvent.setup()
    const props = montar()
    await usuario.click(screen.getByRole('button', { name: 'Nova tarefa' }))
    expect(screen.getByRole('heading', { name: 'Nova tarefa' })).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'Apagar' })).not.toBeInTheDocument()

    await usuario.type(screen.getByLabelText('Nome'), 'Lembrete de Raid')
    await usuario.selectOptions(screen.getByLabelText('Tipo'), 'mensagem')
    await usuario.type(screen.getByLabelText('Mensagem'), 'Raid 7 estrelas em 30 min!')
    await usuario.clear(screen.getByLabelText('Horário'))
    await usuario.type(screen.getByLabelText('Horário'), '20:00')
    await usuario.selectOptions(screen.getByLabelText('Dias'), 'escolhidos')
    const dias = screen.getByRole('group', { name: 'Dias da semana' })
    await usuario.click(within(dias).getByRole('button', { name: 'Sáb' }))
    await usuario.click(within(dias).getByRole('button', { name: 'Sex' }))
    await usuario.click(within(dias).getByRole('button', { name: 'Sex' }))
    expect(within(dias).getByRole('button', { name: 'Sex' })).toHaveAttribute(
      'aria-pressed',
      'false',
    )
    await usuario.click(screen.getByRole('switch', { name: 'Avisar no chat 5 min e 1 min antes' }))
    await usuario.click(screen.getByRole('button', { name: 'Salvar' }))

    expect(props.aoSalvar).toHaveBeenCalledWith({
      id: 0,
      nome: 'Lembrete de Raid',
      tipo: 'mensagem',
      texto: 'Raid 7 estrelas em 30 min!',
      hora: 20,
      minuto: 0,
      dias: { modo: 'escolhidos', dias: [6] },
      avisar: false,
      pularComJogadores: false,
      ativa: true,
    })
    await waitFor(() => expect(screen.getByText(/Escolha uma tarefa na lista/)).toBeInTheDocument())
  })

  it('valida o formulário antes de salvar', async () => {
    const usuario = userEvent.setup()
    const props = montar()
    await usuario.click(screen.getByRole('button', { name: 'Nova tarefa' }))
    await usuario.selectOptions(screen.getByLabelText('Dias'), 'escolhidos')
    await usuario.click(screen.getByRole('button', { name: 'Salvar' }))
    expect(screen.getByText('Escreva o texto.')).toBeInTheDocument()
    expect(screen.getByText('Escolha pelo menos um dia.')).toBeInTheDocument()
    expect(props.aoSalvar).not.toHaveBeenCalled()
  })

  it('edita e mostra o erro do Rust sem fechar', async () => {
    const usuario = userEvent.setup()
    const aoSalvar = vi
      .fn()
      .mockRejectedValueOnce(new ErroApi('backend', 'Essa tarefa não existe mais.'))
      .mockResolvedValue(undefined)
    montar({ aoSalvar })
    await usuario.click(screen.getByRole('button', { name: 'Editar Reinício diário' }))
    expect(screen.getByRole('heading', { name: 'Editar · Reinício diário' })).toBeInTheDocument()
    expect(screen.getByLabelText('Horário')).toHaveValue('06:00')
    await usuario.click(screen.getByRole('switch', { name: 'Pular se houver jogadores online' }))
    await usuario.click(screen.getByRole('button', { name: 'Salvar' }))
    expect(await screen.findByRole('alert')).toHaveTextContent('Essa tarefa não existe mais.')
    expect(aoSalvar).toHaveBeenLastCalledWith(
      expect.objectContaining({ id: 1, pularComJogadores: true }),
    )
    await usuario.click(screen.getByRole('button', { name: 'Salvar' }))
    await waitFor(() =>
      expect(
        screen.queryByRole('heading', { name: 'Editar · Reinício diário' }),
      ).not.toBeInTheDocument(),
    )
  })

  it('pausa e reativa pela chave da tabela', async () => {
    const usuario = userEvent.setup()
    const props = montar()
    await usuario.click(screen.getByRole('switch', { name: 'Pausar Reinício diário' }))
    expect(props.aoAlternar).toHaveBeenCalledWith(reinicio, false)
    await usuario.click(screen.getByRole('switch', { name: 'Ativar Pré-gerar borda' }))
    expect(props.aoAlternar).toHaveBeenCalledWith(chunky, true)
  })

  it('apaga com confirmação', async () => {
    const usuario = userEvent.setup()
    const props = montar()
    await usuario.click(screen.getByRole('button', { name: 'Editar Pré-gerar borda' }))
    await usuario.click(screen.getByRole('button', { name: 'Apagar' }))
    const modal = screen.getByRole('dialog')
    expect(modal).toHaveTextContent('A tarefa Pré-gerar borda deixa de rodar')
    await usuario.click(within(modal).getByRole('button', { name: 'Apagar' }))
    expect(props.aoApagar).toHaveBeenCalledWith(2)
    await waitFor(() => expect(screen.getByText(/Escolha uma tarefa na lista/)).toBeInTheDocument())
  })

  it('fecha a edição sem salvar', async () => {
    const usuario = userEvent.setup()
    const props = montar()
    await usuario.click(screen.getByRole('button', { name: 'Nova tarefa' }))
    await usuario.click(screen.getByRole('button', { name: 'Cancelar' }))
    expect(screen.getByText(/Escolha uma tarefa na lista/)).toBeInTheDocument()
    await usuario.click(screen.getByRole('button', { name: 'Nova tarefa' }))
    await usuario.click(screen.getByRole('button', { name: 'Fechar' }))
    expect(screen.getByText(/Escolha uma tarefa na lista/)).toBeInTheDocument()
    expect(props.aoSalvar).not.toHaveBeenCalled()
  })

  it('segurança: mostra o comando validado antes de salvar e envia o normalizado', async () => {
    const usuario = userEvent.setup()
    const props = montar()
    await usuario.click(screen.getByRole('button', { name: 'Editar Pré-gerar borda' }))
    expect(await screen.findByText('chunky start', { selector: '.code' })).toBeInTheDocument()
    const campo = screen.getByLabelText('Comando')
    await usuario.clear(campo)
    await usuario.type(campo, ' /chunky pause ')
    expect(await screen.findByText('chunky pause', { selector: '.code' })).toBeInTheDocument()
    expect(screen.getByText(/Vai enviar:/)).toBeInTheDocument()
    await usuario.click(screen.getByRole('button', { name: 'Salvar' }))
    expect(props.aoSalvar).toHaveBeenCalledWith(
      expect.objectContaining({ id: 2, tipo: 'comando', comando: 'chunky pause' }),
    )
  })

  it('segurança: comando recusado pelo Rust aparece no campo e não salva', async () => {
    const usuario = userEvent.setup()
    const aoValidarComando = vi.fn(async (c: string) => {
      if (c.includes('\n') || c.includes('op ')) {
        throw new ErroApi('backend', 'O comando tem quebra de linha.')
      }
      return c
    })
    const props = montar({ aoValidarComando })
    await usuario.click(screen.getByRole('button', { name: 'Nova tarefa' }))
    await usuario.type(screen.getByLabelText('Nome'), 'Perigosa')
    await usuario.selectOptions(screen.getByLabelText('Tipo'), 'comando')
    await usuario.type(screen.getByLabelText('Comando'), 'op Intruso')
    expect(await screen.findByText('O comando tem quebra de linha.')).toBeInTheDocument()
    expect(screen.queryByText(/Vai enviar:/)).not.toBeInTheDocument()
    await usuario.click(screen.getByRole('button', { name: 'Salvar' }))
    await waitFor(() => expect(aoValidarComando).toHaveBeenLastCalledWith('op Intruso'))
    expect(props.aoSalvar).not.toHaveBeenCalled()
  })

  it('salva o que fazer se o servidor travar', async () => {
    const usuario = userEvent.setup()
    const props = montar()
    const salvar = within(
      screen.getByRole('heading', { name: 'Se o servidor travar' }).closest('section')!,
    ).getByRole('button', { name: 'Salvar configuração' })
    expect(salvar).toBeDisabled()
    const campo = screen.getByLabelText('Máximo de tentativas por hora')
    await usuario.clear(campo)
    await usuario.type(campo, '5')
    await usuario.click(screen.getByRole('switch', { name: 'Reiniciar sozinho' }))
    expect(campo).toBeDisabled()
    await usuario.click(salvar)
    expect(props.aoSalvarVigia).toHaveBeenCalledWith({ reiniciar: false, maximoPorHora: 5 })
  })

  it('segurança: máximo fora de 1 a 10 não chega ao Rust', async () => {
    const usuario = userEvent.setup()
    const props = montar()
    const campo = screen.getByLabelText('Máximo de tentativas por hora')
    for (const valor of ['0', '11', '2.5', 'abc']) {
      await usuario.clear(campo)
      await usuario.type(campo, valor)
    }
    const cartao = screen.getByRole('heading', { name: 'Se o servidor travar' }).closest('section')!
    expect(within(cartao).getByRole('button', { name: 'Salvar configuração' })).toBeDisabled()
    expect(props.aoSalvarVigia).not.toHaveBeenCalled()
  })
})

function montarProps(parcial: Partial<TelaAgendamentosProps>): TelaAgendamentosProps {
  return {
    situacao: { tipo: 'pronto', dados },
    agora,
    aoSalvar: vi.fn(),
    aoAlternar: vi.fn(),
    aoApagar: vi.fn(),
    aoSalvarVigia: vi.fn(),
    aoValidarComando: vi.fn(),
    ...parcial,
  }
}
