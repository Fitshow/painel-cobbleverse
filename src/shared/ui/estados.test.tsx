import { act, render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'

import { ErroApi, TAMANHO_MAXIMO_MENSAGEM } from '../api'

import { Button, Card, DataTable, EmptyState, ErrorState, LoadingState, ServerOffline } from '.'

describe('EmptyState', () => {
  it('mostra título, mensagem e ação', async () => {
    const aoClicar = vi.fn()
    render(
      <EmptyState
        titulo="Nenhum backup ainda"
        mensagem="O primeiro backup automático roda às 04:00."
        acao={<Button onClick={aoClicar}>Fazer backup agora</Button>}
      />,
    )
    expect(screen.getByText('Nenhum backup ainda')).toBeInTheDocument()
    expect(screen.getByText('O primeiro backup automático roda às 04:00.')).toBeInTheDocument()
    await userEvent.click(screen.getByRole('button', { name: 'Fazer backup agora' }))
    expect(aoClicar).toHaveBeenCalledTimes(1)
  })

  it('funciona só com o título', () => {
    const { container } = render(<EmptyState titulo="Ninguém online" className="extra" />)
    expect(container.querySelector('.estado')).toHaveClass('estado-vazio', 'extra')
    expect(container.querySelector('.estado-mensagem')).toBeNull()
    expect(screen.queryByRole('button')).toBeNull()
  })
})

describe('LoadingState', () => {
  it('anuncia o carregando e desenha as linhas pedidas', () => {
    const { container } = render(<LoadingState linhas={5} rotulo="Carregando backups…" />)
    const estado = screen.getByRole('status')
    expect(estado).toHaveAttribute('aria-busy', 'true')
    expect(estado).toHaveTextContent('Carregando backups…')
    expect(container.querySelectorAll('.esqueleto-linha')).toHaveLength(5)
  })

  it('usa 3 linhas por padrão e nunca menos de 1', () => {
    const { container, rerender } = render(<LoadingState />)
    expect(container.querySelectorAll('.esqueleto-linha')).toHaveLength(3)
    expect(screen.getByRole('status')).toHaveTextContent('Carregando…')
    rerender(<LoadingState linhas={0} className="extra" />)
    expect(container.querySelectorAll('.esqueleto-linha')).toHaveLength(1)
  })
})

describe('ErrorState', () => {
  it('mostra a mensagem do backend e Tentar de novo chama a função', async () => {
    const aoTentarDeNovo = vi.fn()
    render(<ErrorState erro="O servidor não respondeu." aoTentarDeNovo={aoTentarDeNovo} />)
    const alerta = screen.getByRole('alert')
    expect(alerta).toHaveTextContent('Não foi possível carregar')
    expect(alerta).toHaveTextContent('O servidor não respondeu.')
    await userEvent.click(screen.getByRole('button', { name: 'Tentar de novo' }))
    expect(aoTentarDeNovo).toHaveBeenCalledTimes(1)
  })

  it('carrega até a nova tentativa terminar, mesmo se falhar, e não dispara duas vezes', async () => {
    let falhar!: (e: unknown) => void
    const aoTentarDeNovo = vi.fn(
      () =>
        new Promise((_, rejeitar) => {
          falhar = rejeitar
        }),
    )
    render(
      <ErrorState
        erro={new ErroApi('backend', 'Falhou.')}
        titulo="Erro nos backups"
        aoTentarDeNovo={aoTentarDeNovo}
      />,
    )
    const botao = screen.getByRole('button', { name: 'Tentar de novo' })
    await userEvent.click(botao)
    expect(botao).toHaveAttribute('aria-busy', 'true')
    await userEvent.click(botao)
    expect(aoTentarDeNovo).toHaveBeenCalledTimes(1)
    await act(async () => falhar(new Error('de novo')))
    expect(botao).toBeEnabled()
    expect(screen.getByText('Erro nos backups')).toBeInTheDocument()
  })

  it('sem função não mostra o botão', () => {
    render(<ErrorState erro={null} />)
    expect(screen.queryByRole('button')).toBeNull()
    expect(screen.getByRole('alert')).toHaveTextContent('Algo deu errado. Tente de novo.')
  })

  it('segurança: mensagem do backend como texto, cortada e sem detalhes internos', () => {
    const { container } = render(
      <ErrorState erro={`<script>alert(1)</script><b>x</b>${'y'.repeat(900)}`} />,
    )
    const mensagem = container.querySelector('.estado-mensagem') as HTMLElement
    expect(container.querySelector('script, b')).toBeNull()
    expect(mensagem.textContent?.startsWith('<script>alert(1)</script>')).toBe(true)
    expect(mensagem.textContent).toHaveLength(TAMANHO_MAXIMO_MENSAGEM)
    render(<ErrorState erro={{ stack: 'at main.rs:42' }} />)
    expect(screen.getAllByRole('alert')[1]).not.toHaveTextContent('main.rs')
  })
})

describe('ServerOffline', () => {
  it('mostra o aviso e Iniciar chama a função', async () => {
    const aoIniciar = vi.fn()
    render(
      <ServerOffline
        aoIniciar={aoIniciar}
        mensagem="Os jogadores online aparecem com o servidor ligado."
      />,
    )
    expect(screen.getByRole('status')).toHaveTextContent('O servidor está desligado')
    expect(
      screen.getByText('Os jogadores online aparecem com o servidor ligado.'),
    ).toBeInTheDocument()
    await userEvent.click(screen.getByRole('button', { name: 'Iniciar servidor' }))
    expect(aoIniciar).toHaveBeenCalledTimes(1)
  })

  it('iniciando trava o botão; motivo desabilita e explica', () => {
    const { rerender } = render(<ServerOffline aoIniciar={vi.fn()} iniciando />)
    expect(screen.getByRole('button', { name: 'Iniciando…' })).toBeDisabled()
    rerender(
      <ServerOffline
        aoIniciar={vi.fn()}
        motivoDesabilitado="Aguarde o servidor terminar de parar."
      />,
    )
    const botao = screen.getByRole('button', { name: 'Iniciar servidor' })
    expect(botao).toBeDisabled()
    expect(botao).toHaveAccessibleDescription('Aguarde o servidor terminar de parar.')
  })

  it('sem função mostra só o aviso, com a mensagem padrão', () => {
    render(<ServerOffline />)
    expect(screen.queryByRole('button')).toBeNull()
    expect(screen.getByText(/precisa do servidor ligado/)).toBeInTheDocument()
  })
})

describe('dentro de cards e tabelas', () => {
  it('cabem no Card e nos estados da DataTable', () => {
    render(
      <>
        <Card titulo="Jogadores online">
          <ServerOffline aoIniciar={vi.fn()} />
        </Card>
        <DataTable
          rotulo="Backups"
          colunas={[{ id: 'n', titulo: 'Nome', valor: (l: { n: string }) => l.n }]}
          linhas={[]}
          chave={(l) => l.n}
          vazio={<EmptyState titulo="Nenhum backup ainda" />}
        />
      </>,
    )
    expect(screen.getByRole('region', { name: 'Jogadores online' })).toContainElement(
      screen.getByRole('status'),
    )
    expect(screen.getByRole('cell')).toHaveTextContent('Nenhum backup ainda')
  })
})
