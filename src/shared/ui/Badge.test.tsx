import { render, screen } from '@testing-library/react'

import { Badge } from './Badge'
import { ROTULO_RARIDADE, type Raridade } from './raridades'

describe('Badge', () => {
  it.each(['success', 'warning', 'danger', 'info', 'brand', 'neutral'] as const)(
    'aplica o tom %s',
    (tom) => {
      render(<Badge tom={tom}>Online</Badge>)
      expect(screen.getByText('Online')).toHaveClass('badge', `b-${tom}`)
    },
  )

  it('usa o tom neutro por padrão', () => {
    render(<Badge>Automático</Badge>)
    expect(screen.getByText('Automático')).toHaveClass('b-neutral')
  })

  it.each(Object.entries(ROTULO_RARIDADE) as [Raridade, string][])(
    'raridade %s usa o rótulo do chat (%s)',
    (raridade, rotulo) => {
      const { container } = render(<Badge raridade={raridade} />)
      expect(container.firstChild).toHaveClass('badge', `b-${raridade}`)
      expect(container.firstChild).toHaveTextContent(rotulo)
    },
  )

  it('Shiny tem o texto em arco-íris', () => {
    render(<Badge raridade="shiny" />)
    expect(screen.getByText('Shiny')).toHaveClass('arco-iris')
  })

  it('aceita texto próprio na raridade', () => {
    render(<Badge raridade="lendario">Lendário · Mewtwo</Badge>)
    expect(screen.getByText('Lendário · Mewtwo')).toHaveClass('b-lendario')
  })

  it('esconde o ponto quando pedido', () => {
    render(
      <Badge tom="info" semPonto className="x">
        Info
      </Badge>,
    )
    expect(screen.getByText('Info')).toHaveClass('plain', 'x')
  })

  it('mostra HTML como texto', () => {
    const { container } = render(<Badge tom="danger">{'<script>alert(1)</script>'}</Badge>)
    expect(container.querySelector('script')).toBeNull()
    expect(screen.getByText('<script>alert(1)</script>')).toBeInTheDocument()
  })
})
