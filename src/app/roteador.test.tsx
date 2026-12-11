import { render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { RouterProvider } from 'react-router'

import { obterBackend } from '@/shared/api'
import { criarBackendSimulado } from '@/shared/api/simulado'
import { ProvedorToasts } from '@/shared/ui'

import { criarRoteadorDeTeste } from './roteador'

// A primeira carga de cada tela (import sob demanda) pode passar de 1 s numa máquina lenta.
const ESPERA = { timeout: 5000 }
import { ROTAS, tituloDaJanela } from './rotas'

vi.mock('@/shared/api', async (original) => ({
  ...(await original<typeof import('@/shared/api')>()),
  obterBackend: vi.fn(),
}))

const definirTituloJanela = vi.fn().mockResolvedValue(undefined)

beforeEach(() => {
  vi.clearAllMocks()
  vi.mocked(obterBackend).mockResolvedValue({ ...criarBackendSimulado(), definirTituloJanela })
})

function abrir(caminho: string) {
  const roteador = criarRoteadorDeTeste(caminho)
  render(
    <ProvedorToasts>
      <RouterProvider router={roteador} />
    </ProvedorToasts>,
  )
  return roteador
}

describe('rotas', () => {
  it('tem as 10 telas com caminhos fixos e únicos', () => {
    expect(ROTAS.map((r) => r.caminho)).toEqual([
      '/',
      '/console',
      '/jogadores',
      '/desempenho',
      '/backups',
      '/mundo',
      '/mods',
      '/configuracoes',
      '/agendamentos',
      '/rede',
    ])
  })

  it.each(ROTAS.map((r) => [r.caminho, r] as const))(
    '%s abre a tela certa e muda o título da janela',
    async (caminho, rota) => {
      abrir(caminho)
      expect(
        await screen.findByRole('heading', { level: 1, name: rota.titulo }),
      ).toBeInTheDocument()
      expect(screen.getByText(rota.descricao)).toBeInTheDocument()
      await vi.waitFor(() => expect(document.title).toBe(tituloDaJanela(rota)))
      await vi.waitFor(() =>
        expect(definirTituloJanela).toHaveBeenCalledWith(`${rota.titulo} · Painel COBBLEVERSE`),
      )
      const menu = screen.getByRole('navigation', { name: 'Menu principal' })
      expect(within(menu).getByRole('link', { name: rota.titulo })).toHaveAttribute(
        'aria-current',
        'page',
      )
    },
  )

  it('carrega o conteúdo de cada tela (Configurações tem a leitura do server.properties)', async () => {
    abrir('/configuracoes')
    expect(
      await screen.findByRole('heading', { name: 'Configuração do servidor' }, ESPERA),
    ).toBeInTheDocument()
  })

  it('mostra o aviso de tela em construção nas telas vazias', async () => {
    abrir('/mundo')
    expect(await screen.findByRole('region', { name: 'Em construção' }, ESPERA)).toBeInTheDocument()
  })

  it.each(['/nao-existe', '/console/extra', '/CONSOLE', '/../../etc/passwd'])(
    'rota inexistente %s volta para o Início',
    async (caminho) => {
      const roteador = abrir(caminho)
      expect(
        await screen.findByRole('heading', { level: 1, name: 'Início' }, ESPERA),
      ).toBeInTheDocument()
      expect(roteador.state.location.pathname).toBe('/')
    },
  )

  it('navega pelo menu lateral', async () => {
    abrir('/')
    await screen.findByRole('heading', { level: 1, name: 'Início' }, ESPERA)
    await userEvent.click(screen.getByRole('link', { name: 'Backups' }))
    expect(
      await screen.findByRole('heading', { level: 1, name: 'Backups' }, ESPERA),
    ).toBeInTheDocument()
    await vi.waitFor(() => expect(document.title).toBe('Backups · Painel COBBLEVERSE'))
  })

  it('agrupa o menu em Servidor e Manutenção', async () => {
    abrir('/')
    await screen.findByRole('heading', { level: 1, name: 'Início' }, ESPERA)
    expect(screen.getByText('Servidor')).toBeInTheDocument()
    expect(screen.getByText('Manutenção')).toBeInTheDocument()
    expect(within(screen.getByRole('navigation')).getAllByRole('link')).toHaveLength(10)
  })

  it('continua funcionando se a janela nativa recusar o título', async () => {
    definirTituloJanela.mockRejectedValueOnce(new Error('sem permissão'))
    abrir('/rede')
    expect(
      await screen.findByRole('heading', { level: 1, name: 'Rede e Acesso' }, ESPERA),
    ).toBeInTheDocument()
    await vi.waitFor(() => expect(document.title).toBe('Rede e Acesso · Painel COBBLEVERSE'))
  })
})

describe('segurança das rotas', () => {
  it('nenhuma rota tem parâmetro ou curinga: nada da URL vira caminho de arquivo ou comando', () => {
    for (const rota of ROTAS) expect(rota.caminho).toMatch(/^\/[a-z]*$/)
  })

  it('parâmetros na URL não chegam ao título nem ao conteúdo', async () => {
    const { container } = render(
      <ProvedorToasts>
        <RouterProvider
          router={criarRoteadorDeTeste(
            '/console?x=<script>alert(1)</script>#<img src=x onerror=alert(1)>',
          )}
        />
      </ProvedorToasts>,
    )
    expect(
      await screen.findByRole('heading', { level: 1, name: 'Console' }, ESPERA),
    ).toBeInTheDocument()
    await vi.waitFor(() => expect(document.title).toBe('Console · Painel COBBLEVERSE'))
    expect(container.querySelector('script, img:not(.sidebar-logo)')).toBeNull()
    expect(container.textContent).not.toContain('alert')
  })
})
