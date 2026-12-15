import { act, render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'

import { ErroApi, obterBackend } from '@/shared/api'
import { criarBackendSimulado, type BackendSimulado } from '@/shared/api/simulado'
import { ProvedorToasts } from '@/shared/ui'
import { maliciosas } from '@/test/maliciosas'

import { PerguntasDaBandeja } from './PerguntasDaBandeja'

vi.mock('@/shared/api', async (original) => ({
  ...(await original<typeof import('@/shared/api')>()),
  obterBackend: vi.fn(),
}))

let backend: BackendSimulado

beforeEach(() => {
  backend = criarBackendSimulado()
  vi.mocked(obterBackend).mockResolvedValue(backend)
})

async function montar(aoPedirParar = vi.fn()) {
  const ouvir = vi.spyOn(backend, 'ouvir')
  const tela = render(
    <ProvedorToasts>
      <PerguntasDaBandeja aoPedirParar={aoPedirParar} />
    </ProvedorToasts>,
  )
  await vi.waitFor(() => expect(ouvir).toHaveBeenCalledTimes(4))
  // Espera as assinaturas terminarem antes de emitir.
  await act(async () => {})
  return { ...tela, aoPedirParar }
}

function emitir<N extends 'painel://fechar' | 'painel://sair' | 'painel://parar'>(evento: N) {
  act(() => backend.emitir(evento, null))
}

describe('PerguntasDaBandeja', () => {
  it('não mostra nada até o backend pedir', async () => {
    await montar()
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument()
  })

  it('X da janela pela primeira vez: manter na bandeja e lembrar (padrão)', async () => {
    const escolher = vi.spyOn(backend, 'escolherAoFechar')
    await montar()
    emitir('painel://fechar')
    expect(screen.getByRole('dialog', { name: 'Fechar a janela' })).toBeInTheDocument()
    expect(screen.getByText(/não desliga o servidor/)).toBeInTheDocument()
    expect(screen.getByRole('switch', { name: 'Lembrar minha escolha' })).toBeChecked()
    await userEvent.click(screen.getByRole('button', { name: 'Manter na bandeja' }))
    expect(escolher).toHaveBeenCalledWith('bandeja', true)
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument()
  })

  it('pode sair sem lembrar a escolha', async () => {
    const escolher = vi.spyOn(backend, 'escolherAoFechar')
    await montar()
    emitir('painel://fechar')
    await userEvent.click(screen.getByRole('switch', { name: 'Lembrar minha escolha' }))
    await userEvent.click(screen.getByRole('button', { name: 'Sair do painel' }))
    expect(escolher).toHaveBeenCalledWith('sair', false)
  })

  it('Esc fecha a pergunta sem escolher nada', async () => {
    const escolher = vi.spyOn(backend, 'escolherAoFechar')
    await montar()
    emitir('painel://fechar')
    await userEvent.keyboard('{Escape}')
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument()
    expect(escolher).not.toHaveBeenCalled()
  })

  it('erro ao guardar a escolha mostra o toast e mantém a pergunta', async () => {
    vi.spyOn(backend, 'escolherAoFechar').mockRejectedValue(
      new ErroApi('backend', 'Não foi possível guardar a escolha.'),
    )
    await montar()
    emitir('painel://fechar')
    await userEvent.click(screen.getByRole('button', { name: 'Manter na bandeja' }))
    expect(await screen.findByText(/Não foi possível guardar a escolha/)).toBeInTheDocument()
    expect(screen.getByRole('dialog', { name: 'Fechar a janela' })).toBeInTheDocument()
  })

  it('sair com o servidor ligado: Cancelar não faz nada', async () => {
    const sair = vi.spyOn(backend, 'sairDoPainel')
    await montar()
    emitir('painel://sair')
    expect(screen.getByRole('dialog', { name: 'O servidor está ligado' })).toBeInTheDocument()
    await userEvent.click(screen.getByRole('button', { name: 'Cancelar' }))
    expect(sair).not.toHaveBeenCalled()
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument()
  })

  it('sair com o servidor ligado: parar e sair, ou sair e deixar ligado', async () => {
    const sair = vi.spyOn(backend, 'sairDoPainel')
    await montar()
    emitir('painel://sair')
    await userEvent.click(screen.getByRole('button', { name: 'Parar e sair' }))
    expect(sair).toHaveBeenLastCalledWith(true)
    emitir('painel://sair')
    await userEvent.click(screen.getByRole('button', { name: 'Sair e deixar ligado' }))
    expect(sair).toHaveBeenLastCalledWith(false)
  })

  it('se o servidor não parar, avisa e o painel continua', async () => {
    vi.spyOn(backend, 'sairDoPainel').mockRejectedValue(
      new ErroApi('backend', 'O servidor não parou em 60 s; o painel continua aberto.'),
    )
    await montar()
    emitir('painel://sair')
    await userEvent.click(screen.getByRole('button', { name: 'Parar e sair' }))
    expect(await screen.findByText(/não parou em 60 s/)).toBeInTheDocument()
    expect(screen.getByRole('dialog', { name: 'O servidor está ligado' })).toBeInTheDocument()
  })

  it('Parar na bandeja pede a confirmação da barra superior', async () => {
    const { aoPedirParar } = await montar()
    emitir('painel://parar')
    expect(aoPedirParar).toHaveBeenCalledTimes(1)
  })

  it('erro da bandeja vira toast só como texto', async () => {
    await montar()
    for (const texto of maliciosas('textoServidor').slice(0, 3)) {
      act(() => backend.emitir('painel://erro', texto))
    }
    act(() => backend.emitir('painel://erro', 'Não achei o .jar do servidor na pasta configurada.'))
    expect(await screen.findByText(/Não achei o .jar/)).toBeInTheDocument()
    expect(document.querySelector('script, img, iframe')).toBeNull()
  })

  it('cancela as assinaturas ao desmontar', async () => {
    const { unmount } = await montar()
    unmount()
    emitir('painel://fechar')
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument()
  })

  it('sem backend não quebra', async () => {
    vi.mocked(obterBackend).mockRejectedValue(new Error('sem app'))
    render(
      <ProvedorToasts>
        <PerguntasDaBandeja aoPedirParar={vi.fn()} />
      </ProvedorToasts>,
    )
    await act(async () => {})
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument()
  })
})
