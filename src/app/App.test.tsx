import { render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'

import { reiniciarTemaParaTestes } from '@/shared/tema/tema'

import { App } from './App'

beforeEach(() => {
  localStorage.clear()
  reiniciarTemaParaTestes()
})

describe('App', () => {
  it('mostra a navegação e o bloco de configuração', () => {
    render(<App />)
    expect(screen.getByRole('navigation', { name: 'Navegação principal' })).toBeInTheDocument()
    expect(screen.getByRole('heading', { name: 'Configuração do servidor' })).toBeInTheDocument()
  })

  it('troca o tema sem recarregar a janela', async () => {
    render(<App />)
    await userEvent.click(screen.getByRole('button', { name: 'Tema claro' }))
    expect(document.documentElement.dataset.theme).toBe('light')
    await userEvent.click(screen.getByRole('button', { name: 'Tema escuro' }))
    expect(document.documentElement.dataset.theme).toBe('dark')
  })
})
