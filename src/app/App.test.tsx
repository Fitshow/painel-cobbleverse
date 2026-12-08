import { render, screen } from '@testing-library/react'

import { App } from './App'

describe('App', () => {
  it('mostra a navegação e o bloco de configuração', () => {
    render(<App />)
    expect(screen.getByRole('navigation', { name: 'Navegação principal' })).toBeInTheDocument()
    expect(screen.getByRole('heading', { name: 'Configuração do servidor' })).toBeInTheDocument()
  })
})
