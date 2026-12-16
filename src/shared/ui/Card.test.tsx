import { render, screen } from '@testing-library/react'

import { Badge } from './Badge'
import { Button } from './Button'
import { Card } from './Card'

describe('Card', () => {
  it('nomeia a região pelo título e mostra ações e conteúdo', () => {
    render(
      <Card titulo="Mapa 3D (BlueMap)" acoes={<Badge tom="success">Pronto</Badge>}>
        <p>Endereço para os amigos</p>
      </Card>,
    )
    const regiao = screen.getByRole('region', { name: 'Mapa 3D (BlueMap)' })
    expect(regiao).toHaveClass('card')
    expect(screen.getByRole('heading', { level: 2, name: 'Mapa 3D (BlueMap)' })).toHaveClass(
      'heading',
    )
    expect(screen.getByText('Pronto')).toBeInTheDocument()
    expect(screen.getByText('Endereço para os amigos')).toBeInTheDocument()
  })

  it('mostra a descrição abaixo do título só quando recebe uma', () => {
    const { container, rerender } = render(<Card titulo="Memória">x</Card>)
    expect(container.querySelector('.card-descricao')).toBeNull()
    rerender(
      <Card titulo="Memória" descricao="Quanto de RAM o servidor pode usar.">
        x
      </Card>,
    )
    expect(screen.getByText('Quanto de RAM o servidor pode usar.')).toHaveClass('card-descricao')
    expect(screen.getByRole('heading', { name: 'Memória' })).toBeInTheDocument()
  })

  it('só renderiza o rodapé quando recebe um', () => {
    const { container, rerender } = render(<Card titulo="A">x</Card>)
    expect(container.querySelector('.card-rodape')).toBeNull()
    rerender(
      <Card titulo="A" rodape={<Button>Abrir</Button>}>
        x
      </Card>,
    )
    expect(container.querySelector('.card-rodape')).toContainElement(
      screen.getByRole('button', { name: 'Abrir' }),
    )
  })

  it('sem título, usa o rótulo como nome acessível e não desenha o cabeçalho', () => {
    const { container } = render(<Card rotulo="Em construção">x</Card>)
    expect(screen.getByRole('region', { name: 'Em construção' })).toBeInTheDocument()
    expect(container.querySelector('.card-head')).toBeNull()
  })

  it('mostra só as ações quando não há título', () => {
    const { container } = render(<Card acoes={<Badge>Novo</Badge>}>x</Card>)
    expect(container.querySelector('.card-head')).toBeInTheDocument()
    expect(screen.queryByRole('heading')).toBeNull()
  })

  it('aceita classes extras', () => {
    const { container } = render(<Card className="perigo">x</Card>)
    expect(container.firstChild).toHaveClass('card', 'perigo')
  })

  it('mostra HTML do título como texto', () => {
    const { container } = render(<Card titulo={'<img src=x onerror=alert(1)>'}>x</Card>)
    expect(container.querySelector('img')).toBeNull()
  })
})
