import { act, render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'

import { obterBackend } from '@/shared/api'
import { criarBackendSimulado, type BackendSimulado } from '@/shared/api/simulado'
import { ProvedorToasts } from '@/shared/ui'

import { Pagina } from './Pagina'

vi.mock('@/shared/api', async (original) => ({
  ...(await original<typeof import('@/shared/api')>()),
  obterBackend: vi.fn(),
}))

let backend: BackendSimulado

beforeEach(() => {
  backend = criarBackendSimulado()
  vi.mocked(obterBackend).mockResolvedValue(backend)
})

function montar() {
  render(
    <ProvedorToasts>
      <Pagina />
    </ProvedorToasts>,
  )
}

async function soltar(...paths: string[]) {
  await act(async () => backend.emitir('tauri://drag-drop', { paths }))
}

async function pronta() {
  expect(await screen.findByRole('table', { name: 'Mods' })).toHaveTextContent('Cobblemon')
  await waitFor(() => expect(screen.getAllByRole('switch')[0]).toBeEnabled())
}

describe('Página Mods e Datapacks', () => {
  it('carrega os pacotes e a versão do modpack', async () => {
    montar()
    await pronta()
    expect(screen.getByRole('note')).toHaveTextContent('COBBLEVERSE 1.6.2 + Chunk Loaders 1.2.9')
  })

  it('liga e desliga com toast e recarrega', async () => {
    montar()
    await pronta()
    await userEvent.click(screen.getByRole('switch', { name: 'Desligar Chunky' }))
    expect(await screen.findByText('Chunky desligado.')).toBeInTheDocument()
    expect(await screen.findByRole('switch', { name: 'Ligar Chunky' })).toBeInTheDocument()
  })

  it('erro ao alternar vira toast', async () => {
    vi.spyOn(backend, 'alternarPacote').mockRejectedValueOnce(new Error('falhou'))
    montar()
    await pronta()
    await userEvent.click(screen.getByRole('switch', { name: 'Desligar Chunky' }))
    expect(await screen.findByText(/Não foi possível desligar/)).toBeInTheDocument()
  })

  it('interruptores desabilitados quando o servidor liga', async () => {
    montar()
    await pronta()
    await act(async () => backend.emitir('servidor://estado', 'online'))
    for (const s of screen.getAllByRole('switch')) expect(s).toBeDisabled()
  })

  it('arrastar o .jar mostra o SHA-256 e só adiciona depois do sim', async () => {
    const adicionar = vi.spyOn(backend, 'adicionarMod')
    montar()
    await pronta()
    await soltar('/home/eu/Downloads/Waystones-21.1.jar')
    const modal = await screen.findByRole('dialog', { name: 'Adicionar mod?' })
    expect(adicionar).toHaveBeenCalledTimes(1)
    expect(adicionar).toHaveBeenLastCalledWith('/home/eu/Downloads/Waystones-21.1.jar', null)
    const tabela = screen.getByRole('table', { name: 'Mods' })
    expect(within(tabela).queryByText('Waystones-21.1.jar')).not.toBeInTheDocument()
    const hash = (await adicionar.mock.results[0]?.value)?.novo.sha256
    expect(modal).toHaveTextContent(hash)
    await userEvent.click(within(modal).getByRole('button', { name: 'Adicionar' }))
    expect(await screen.findByText('Waystones 21.1 adicionado.')).toBeInTheDocument()
    expect(adicionar).toHaveBeenLastCalledWith('/home/eu/Downloads/Waystones-21.1.jar', hash)
    expect(
      await within(screen.getByRole('table', { name: 'Mods' })).findByText('Waystones-21.1.jar'),
    ).toBeInTheDocument()
  })

  it('segurança: arquivo trocado depois da conferência não é copiado', async () => {
    const adicionar = vi.spyOn(backend, 'adicionarMod')
    montar()
    await pronta()
    await soltar('/home/eu/Downloads/Waystones-21.1.jar')
    const modal = await screen.findByRole('dialog', { name: 'Adicionar mod?' })
    adicionar.mockRejectedValueOnce(
      new Error('O arquivo mudou depois da conferência. Solte o .jar de novo.'),
    )
    await userEvent.click(within(modal).getByRole('button', { name: 'Adicionar' }))
    expect(
      await screen.findByText(
        'Não foi possível adicionar o mod: O arquivo mudou depois da conferência. Solte o .jar de novo.',
      ),
    ).toBeInTheDocument()
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument())
    expect(screen.queryByText('Waystones-21.1.jar')).not.toBeInTheDocument()
  })

  it('conflito pede confirmação e substitui', async () => {
    montar()
    await pronta()
    await soltar('/home/eu/Chunky-1.5.0.jar')
    const modal = await screen.findByRole('dialog', { name: 'Substituir mod?' })
    expect(modal).toHaveTextContent('Chunky-1.4.16.jar')
    await userEvent.click(within(modal).getByRole('button', { name: 'Substituir' }))
    expect(await screen.findByText('Chunky 1.5.0 adicionado.')).toBeInTheDocument()
    expect(screen.queryByText('Chunky-1.4.16.jar')).not.toBeInTheDocument()
  })

  it('cancelar o conflito não grava', async () => {
    montar()
    await pronta()
    await soltar('/home/eu/Chunky-1.5.0.jar')
    const modal = await screen.findByRole('dialog', { name: 'Substituir mod?' })
    await userEvent.click(within(modal).getByRole('button', { name: 'Cancelar' }))
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument())
    expect(screen.getByText('Chunky-1.4.16.jar')).toBeInTheDocument()
    expect(screen.queryByText('Chunky-1.5.0.jar')).not.toBeInTheDocument()
  })

  it('segurança: a área aceita só .jar e os erros viram toast', async () => {
    const adicionar = vi.spyOn(backend, 'adicionarMod')
    montar()
    await pronta()
    await soltar('/home/eu/mundo.zip')
    expect(
      await screen.findByText('Só arquivos .jar podem ser adicionados como mod.'),
    ).toBeInTheDocument()
    await soltar('/a.jar', '/b.jar')
    expect(await screen.findByText('Arraste um arquivo .jar por vez.')).toBeInTheDocument()
    expect(adicionar).not.toHaveBeenCalled()
    adicionar.mockRejectedValueOnce(new Error('Esse mod não é para o Minecraft 1.21.1.'))
    await soltar('/home/eu/velho.jar')
    expect(
      await screen.findByText(
        'Não foi possível adicionar o mod: Esse mod não é para o Minecraft 1.21.1.',
      ),
    ).toBeInTheDocument()
  })

  it('segurança: com o servidor ligado nada é enviado', async () => {
    const adicionar = vi.spyOn(backend, 'adicionarMod')
    montar()
    await pronta()
    await act(async () => backend.emitir('servidor://estado', 'online'))
    await soltar('/home/eu/novo.jar')
    expect(
      await screen.findByText('Desligue o servidor antes de adicionar mods.'),
    ).toBeInTheDocument()
    expect(adicionar).not.toHaveBeenCalled()
  })

  it('erro ao carregar e tentar de novo', async () => {
    vi.spyOn(backend, 'listarPacotes').mockRejectedValueOnce(new Error('sem pasta'))
    montar()
    expect(await screen.findByText('Não foi possível ler os mods')).toBeInTheDocument()
    await userEvent.click(screen.getByRole('button', { name: /tentar de novo/i }))
    await pronta()
  })
})
