import { render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { createMemoryRouter, RouterProvider } from 'react-router'

import { lerMenuRecolhido, salvarMenuRecolhido } from './menu'
import { ROTAS } from './rotas'
import { Sidebar, type SidebarProps } from './Sidebar'

function montar(caminho = '/', props: SidebarProps = {}) {
  const roteador = createMemoryRouter(
    ROTAS.map((r) => ({ path: r.caminho, element: <Sidebar {...props} /> })),
    { initialEntries: [caminho] },
  )
  render(<RouterProvider router={roteador} />)
  return screen.getByRole('navigation', { name: 'Menu principal' })
}

beforeEach(() => localStorage.clear())

describe('Sidebar', () => {
  it('mostra logo, grupos, os 10 itens com ícone e o rodapé do Radmin', () => {
    const menu = montar('/', { versaoModpack: '1.8.0', enderecoRadmin: '26.10.20.30:25565' })
    expect(within(menu).getByText('Painel')).toBeInTheDocument()
    expect(within(menu).getByText('COBBLEVERSE 1.8.0')).toBeInTheDocument()
    expect(within(menu).getByRole('group', { name: 'Servidor' })).toBeInTheDocument()
    expect(within(menu).getByRole('group', { name: 'Manutenção' })).toBeInTheDocument()
    const links = within(menu).getAllByRole('link')
    expect(links).toHaveLength(10)
    links.forEach((l) => expect(l.querySelector('svg')).not.toBeNull())
    expect(within(menu).getByText('26.10.20.30:25565')).toBeInTheDocument()
  })

  it('sem dados do servidor mostra textos de reserva', () => {
    const menu = montar()
    expect(within(menu).getByText('COBBLEVERSE')).toBeInTheDocument()
    expect(within(menu).getByText('IP do Radmin indisponível')).toBeInTheDocument()
  })

  it.each(ROTAS.map((r) => [r.caminho, r.titulo]))(
    'em %s, o item "%s" tem aria-current="page"',
    (caminho, titulo) => {
      const menu = montar(caminho)
      expect(within(menu).getByRole('link', { name: titulo })).toHaveAttribute(
        'aria-current',
        'page',
      )
      expect(
        within(menu)
          .getAllByRole('link')
          .filter((l) => l.hasAttribute('aria-current')),
      ).toHaveLength(1)
    },
  )

  it('recolhe para só ícones, mantendo o nome acessível e a dica', async () => {
    const menu = montar('/backups')
    const botao = within(menu).getByRole('button', { name: 'Recolher menu' })
    expect(botao).toHaveAttribute('aria-expanded', 'true')
    await userEvent.click(botao)
    expect(menu).toHaveClass('recolhida')
    expect(within(menu).getByRole('button', { name: 'Expandir menu' })).toHaveAttribute(
      'aria-expanded',
      'false',
    )
    for (const r of ROTAS) {
      const link = within(menu).getByRole('link', { name: r.titulo })
      expect(link).toHaveAttribute('title', r.titulo)
    }
    expect(within(menu).getByRole('link', { name: 'Backups' })).toHaveAttribute(
      'aria-current',
      'page',
    )
    expect(within(menu).queryByText('Rede Radmin')).toBeNull()
    expect(within(menu).queryByText('Painel')).toBeNull()
  })

  it('o estado recolhido volta ao reabrir', async () => {
    const menu = montar()
    await userEvent.click(within(menu).getByRole('button', { name: 'Recolher menu' }))
    expect(lerMenuRecolhido()).toBe(true)
    document.body.innerHTML = ''
    const reaberto = montar()
    expect(reaberto).toHaveClass('recolhida')
    await userEvent.click(within(reaberto).getByRole('button', { name: 'Expandir menu' }))
    expect(lerMenuRecolhido()).toBe(false)
  })

  it('todos os itens e o botão são alcançáveis por Tab', async () => {
    const menu = montar()
    const alvos = [within(menu).getByRole('button'), ...within(menu).getAllByRole('link')]
    for (const alvo of alvos) {
      await userEvent.tab()
      expect(alvo).toHaveFocus()
    }
  })

  it('segurança: dados do servidor aparecem como texto', () => {
    const menu = montar('/', {
      versaoModpack: '<b>1.8</b>',
      enderecoRadmin: '<img src=x onerror=alert(1)>',
    })
    expect(menu.querySelector('b, img:not(.sidebar-logo)')).toBeNull()
    expect(within(menu).getByText('<img src=x onerror=alert(1)>')).toBeInTheDocument()
    expect(within(menu).getByText('COBBLEVERSE <b>1.8</b>')).toBeInTheDocument()
  })
})

describe('preferência do menu', () => {
  it('valor estranho vale como aberto', () => {
    localStorage.setItem('painel-cobbleverse:menu-recolhido', 'true; alert(1)')
    expect(lerMenuRecolhido()).toBe(false)
  })

  it('sem storage não quebra', () => {
    const ler = vi.spyOn(Storage.prototype, 'getItem').mockImplementation(() => {
      throw new Error('bloqueado')
    })
    const gravar = vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => {
      throw new Error('bloqueado')
    })
    expect(lerMenuRecolhido()).toBe(false)
    expect(() => salvarMenuRecolhido(true)).not.toThrow()
    ler.mockRestore()
    gravar.mockRestore()
  })
})
