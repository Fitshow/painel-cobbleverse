import { render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'

import { reiniciarTemaParaTestes } from '@/shared/tema/tema'

import { App } from './App'

beforeEach(() => {
  localStorage.clear()
  reiniciarTemaParaTestes()
})

afterEach(() => {
  window.location.hash = ''
})

describe('App', () => {
  it('usa o hash da URL para abrir a tela', async () => {
    window.location.hash = '#/mundo'
    render(<App />)
    expect(
      await screen.findByRole('heading', { level: 1, name: 'Mundo' }, { timeout: 5000 }),
    ).toBeInTheDocument()
  })

  it('troca o tema sem recarregar a janela', async () => {
    render(<App />)
    await userEvent.click(await screen.findByRole('button', { name: 'Mudar para o tema claro' }))
    expect(document.documentElement.dataset.theme).toBe('light')
    await userEvent.click(screen.getByRole('button', { name: 'Mudar para o tema escuro' }))
    expect(document.documentElement.dataset.theme).toBe('dark')
  })
})
