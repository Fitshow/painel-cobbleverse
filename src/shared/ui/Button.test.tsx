import { render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'

import { Button } from './Button'

describe('Button', () => {
  it.each(['primary', 'secondary', 'ghost', 'danger'] as const)(
    'aplica a variante %s',
    (variante) => {
      render(<Button variante={variante}>Salvar</Button>)
      expect(screen.getByRole('button', { name: 'Salvar' })).toHaveClass('btn', `btn-${variante}`)
    },
  )

  it('usa secondary e tamanho normal por padrão, e type="button"', () => {
    render(<Button>Ok</Button>)
    const botao = screen.getByRole('button', { name: 'Ok' })
    expect(botao).toHaveClass('btn-secondary')
    expect(botao).not.toHaveClass('btn-sm')
    expect(botao).toHaveAttribute('type', 'button')
  })

  it('aplica o tamanho pequeno e mantém classes extras', () => {
    render(
      <Button tamanho="sm" className="extra">
        Ok
      </Button>,
    )
    expect(screen.getByRole('button')).toHaveClass('btn-sm', 'extra')
  })

  it('ocupa toda a largura quando pedido', () => {
    const { rerender } = render(<Button>Ok</Button>)
    expect(screen.getByRole('button')).not.toHaveClass('btn-total')
    rerender(<Button larguraTotal>Ok</Button>)
    expect(screen.getByRole('button')).toHaveClass('btn-total')
  })

  it('dispara o clique quando habilitado', async () => {
    const aoClicar = vi.fn()
    render(<Button onClick={aoClicar}>Iniciar</Button>)
    await userEvent.click(screen.getByRole('button'))
    expect(aoClicar).toHaveBeenCalledTimes(1)
  })

  it('desabilitado não dispara o clique', async () => {
    const aoClicar = vi.fn()
    render(
      <Button desabilitado onClick={aoClicar}>
        Iniciar
      </Button>,
    )
    await userEvent.click(screen.getByRole('button'))
    expect(screen.getByRole('button')).toBeDisabled()
    expect(aoClicar).not.toHaveBeenCalled()
  })

  it('carregando mostra o indicador, marca aria-busy e não dispara o clique', async () => {
    const aoClicar = vi.fn()
    const { container } = render(
      <Button carregando icone={<svg data-testid="icone" />} onClick={aoClicar}>
        Salvando
      </Button>,
    )
    const botao = screen.getByRole('button', { name: 'Salvando' })
    expect(botao).toHaveAttribute('aria-busy', 'true')
    expect(container.querySelector('.btn-spinner')).toBeInTheDocument()
    expect(screen.queryByTestId('icone')).toBeNull()
    await userEvent.click(botao)
    expect(aoClicar).not.toHaveBeenCalled()
  })

  it('mostra o ícone quando não está carregando', () => {
    render(<Button icone={<svg data-testid="icone" />}>Copiar</Button>)
    expect(screen.getByTestId('icone')).toBeInTheDocument()
  })

  it('explica por que está desabilitado (dica e descrição acessível)', async () => {
    const aoClicar = vi.fn()
    render(
      <Button motivoDesabilitado="Restaurar backup exige o servidor desligado" onClick={aoClicar}>
        Restaurar
      </Button>,
    )
    const botao = screen.getByRole('button', { name: 'Restaurar' })
    expect(botao).toBeDisabled()
    expect(botao).toHaveAttribute('title', 'Restaurar backup exige o servidor desligado')
    expect(botao).toHaveAccessibleDescription('Restaurar backup exige o servidor desligado')
    await userEvent.click(botao)
    expect(aoClicar).not.toHaveBeenCalled()
  })

  it('sem motivo, não cria descrição', () => {
    render(<Button motivoDesabilitado={null}>Ok</Button>)
    expect(screen.getByRole('button')).not.toHaveAttribute('aria-describedby')
    expect(screen.getByRole('button')).toBeEnabled()
  })

  it('mostra o motivo como texto, mesmo com HTML', () => {
    const { container } = render(
      <Button motivoDesabilitado={'<img src=x onerror=alert(1)>'}>Ok</Button>,
    )
    expect(container.querySelector('img')).toBeNull()
    expect(screen.getByRole('button')).toHaveAccessibleDescription('<img src=x onerror=alert(1)>')
  })
})
