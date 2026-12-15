import { act, fireEvent, render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'

import { obterBackend, type LinhaLog } from '@/shared/api'
import { criarBackendSimulado, type BackendSimulado } from '@/shared/api/simulado'
import { maliciosas } from '@/test/maliciosas'

import { Pagina } from './Pagina'
import { MAXIMO_LINHAS } from './useLogAoVivo'
import { ALTURA_LINHA, VisualizadorLog } from './VisualizadorLog'

vi.mock('@/shared/api', async (original) => ({
  ...(await original<typeof import('@/shared/api')>()),
  obterBackend: vi.fn(),
}))

const l = (tipo: LinhaLog['tipo'], texto: string): LinhaLog => ({ hora: '18:00:00', tipo, texto })

const LINHAS: LinhaLog[] = [
  l('info', 'Backup concluído'),
  l('entrada', 'Fulano1 joined the game'),
  l('chat', '<Visitante> corre aqui, shiny!'),
  l('spawn', 'A shiny Eevee has spawned'),
  l('error', 'No data fixer registered'),
]

const caixaDoLog = () => screen.getByRole('log', { name: 'Log do servidor' })
const textosNaTela = () =>
  [...caixaDoLog().querySelectorAll('.console-texto')].map((e) => e.textContent)

/** Simula as medidas da caixa do log (o jsdom não calcula layout). */
function medir(
  el: HTMLElement,
  { topo, total, visivel }: { topo: number; total: number; visivel: number },
) {
  Object.defineProperty(el, 'scrollHeight', { configurable: true, value: total })
  Object.defineProperty(el, 'clientHeight', { configurable: true, value: visivel })
  el.scrollTop = topo
  fireEvent.scroll(el)
}

describe('visualizador do log', () => {
  it('mostra as linhas com a etiqueta do tipo', () => {
    render(<VisualizadorLog linhas={LINHAS} />)
    expect(textosNaTela()).toHaveLength(5)
    const erro = caixaDoLog().querySelector('.console-error')!
    expect(erro).toHaveTextContent('ERROR')
    expect(caixaDoLog().querySelector('.console-entrada')).toHaveTextContent('JOIN')
  })

  it('usa as cores do tema escuro também no tema claro, porque o fundo é sempre escuro', () => {
    render(<VisualizadorLog linhas={LINHAS} />)
    expect(screen.getByRole('log')).toHaveAttribute('data-theme', 'dark')
  })

  it('filtra e busca com destaque em <mark>', async () => {
    const usuario = userEvent.setup()
    render(<VisualizadorLog linhas={LINHAS} />)
    await usuario.click(screen.getByRole('button', { name: 'Chat' }))
    expect(textosNaTela()).toEqual(['<Visitante> corre aqui, shiny!'])
    await usuario.click(screen.getByRole('button', { name: 'Tudo' }))
    await usuario.type(screen.getByLabelText('Buscar no log'), 'shiny')
    expect(textosNaTela()).toHaveLength(2)
    expect([...caixaDoLog().querySelectorAll('mark')].map((m) => m.textContent)).toEqual([
      'shiny',
      'shiny',
    ])
    await usuario.click(screen.getByRole('button', { name: 'Erros' }))
    expect(screen.getByText('Nenhuma linha com esse filtro.')).toBeInTheDocument()
  })

  it('pausa a rolagem ao subir e volta ao fim', async () => {
    const usuario = userEvent.setup()
    const { rerender } = render(<VisualizadorLog linhas={LINHAS} />)
    const caixa = caixaDoLog()
    medir(caixa, { topo: 0, total: 10_000, visivel: 300 })
    expect(screen.getByRole('button', { name: 'Voltar ao fim' })).toBeInTheDocument()
    // Linha nova não mexe na rolagem enquanto está pausado.
    rerender(<VisualizadorLog linhas={[...LINHAS, l('info', 'nova')]} />)
    expect(caixa.scrollTop).toBe(0)
    await usuario.click(screen.getByRole('button', { name: 'Voltar ao fim' }))
    expect(caixa.scrollTop).toBe(10_000)
    medir(caixa, { topo: 9_700, total: 10_000, visivel: 300 })
    expect(screen.queryByRole('button', { name: 'Voltar ao fim' })).toBeNull()
  })

  it('5 mil linhas: só desenha as visíveis', () => {
    const muitas = Array.from({ length: MAXIMO_LINHAS }, (_, i) => l('info', `linha ${i}`))
    render(<VisualizadorLog linhas={muitas} />)
    const desenhadas = textosNaTela().length
    expect(desenhadas).toBeGreaterThan(0)
    expect(desenhadas).toBeLessThan(60)
    const caixa = caixaDoLog()
    medir(caixa, { topo: 2_000 * ALTURA_LINHA, total: MAXIMO_LINHAS * ALTURA_LINHA, visivel: 300 })
    expect(textosNaTela()).toContain('linha 2000')
  })

  it('linhas quebradas: usa a altura medida para reservar o espaço da rolagem', () => {
    const altura = vi.spyOn(HTMLElement.prototype, 'offsetHeight', 'get').mockReturnValue(62)
    const muitas = Array.from({ length: 200 }, (_, i) => l('info', `linha ${i}`))
    render(<VisualizadorLog linhas={muitas} />)
    const caixa = caixaDoLog()
    const desenhadas = textosNaTela().length
    medir(caixa, { topo: 5_000, total: 10_000, visivel: 300 })
    const espaco = caixa.firstElementChild as HTMLElement
    const primeira = Number(textosNaTela()[0]!.replace('linha ', ''))
    const reservado = parseFloat(espaco.style.paddingTop)
    expect(primeira).toBeGreaterThan(desenhadas)
    // As que já apareceram contam 62; as outras, a altura de uma linha.
    expect(reservado).toBeGreaterThanOrEqual(
      desenhadas * 62 + (primeira - desenhadas) * ALTURA_LINHA,
    )
    expect(reservado).toBeLessThan(primeira * 62)
    altura.mockRestore()
  })

  it('Limpar tela esconde as linhas atuais, sem apagar o log, e mostra as novas', async () => {
    const usuario = userEvent.setup()
    const { rerender } = render(<VisualizadorLog linhas={LINHAS} />)
    await usuario.click(screen.getByRole('button', { name: 'Limpar tela' }))
    expect(screen.getByText('Nenhuma linha ainda.')).toBeInTheDocument()
    expect(screen.getByRole('status')).toHaveTextContent('O log do servidor continua igual.')
    rerender(<VisualizadorLog linhas={[...LINHAS, l('info', 'depois da limpeza')]} />)
    expect(textosNaTela()).toEqual(['depois da limpeza'])
  })

  it('Copiar seleção copia o texto selecionado', async () => {
    const usuario = userEvent.setup()
    const copiar = vi.fn().mockResolvedValue(undefined)
    render(<VisualizadorLog linhas={LINHAS} copiar={copiar} />)
    await usuario.click(screen.getByRole('button', { name: 'Copiar seleção' }))
    expect(copiar).not.toHaveBeenCalled()
    expect(screen.getByRole('status')).toHaveTextContent('Selecione um trecho')
    const alvo = caixaDoLog().querySelector('.console-texto')!
    const faixa = document.createRange()
    faixa.selectNodeContents(alvo)
    window.getSelection()!.removeAllRanges()
    window.getSelection()!.addRange(faixa)
    await usuario.click(screen.getByRole('button', { name: 'Copiar seleção' }))
    expect(copiar).toHaveBeenCalledWith('Backup concluído')
    expect(screen.getByRole('status')).toHaveTextContent('Seleção copiada.')
    copiar.mockRejectedValueOnce(new Error('negado'))
    await usuario.click(screen.getByRole('button', { name: 'Copiar seleção' }))
    expect(screen.getByRole('status')).toHaveTextContent('Não foi possível copiar.')
    window.getSelection()!.removeAllRanges()
  })

  it('linha de erro tem Copiar trecho e Abrir pasta de logs explica o motivo', async () => {
    const usuario = userEvent.setup()
    render(<VisualizadorLog linhas={LINHAS} />)
    const erro = caixaDoLog().querySelector<HTMLElement>('.console-error')!
    await usuario.click(within(erro).getByRole('button', { name: /Copiar trecho/ }))
    const copiado = await navigator.clipboard.readText()
    expect(copiado.split('\n')).toHaveLength(5)
    expect(copiado.split('\n').at(-1)).toBe('[18:00:00] ERROR No data fixer registered')
    expect(screen.getByRole('button', { name: 'Abrir pasta de logs' })).toBeDisabled()
  })

  it('linha com <img onerror> ou <script> aparece como texto, inclusive na busca', async () => {
    const usuario = userEvent.setup()
    const linhas = maliciosas('textoServidor').map((t) => l('error', t))
    const { container } = render(<VisualizadorLog linhas={linhas} />)
    await usuario.type(screen.getByLabelText('Buscar no log'), 'img')
    expect(container.querySelector('script, img, svg[onload], b, a[href^="javascript"]')).toBeNull()
    expect(textosNaTela()).toContain('<img src=x onerror=alert(1)>')
  })
})

describe('página do Console', () => {
  let backend: BackendSimulado

  beforeEach(() => {
    backend = criarBackendSimulado()
    vi.mocked(obterBackend).mockResolvedValue(backend)
  })

  it('carrega as linhas recentes e recebe as novas pelo evento', async () => {
    render(<Pagina />)
    expect(await screen.findByText(/Done \(41\.512s\)/)).toBeInTheDocument()
    act(() => backend.emitir('log://linhas', [l('chat', '<Fulano1> chegou linha nova')]))
    expect(await screen.findByText('<Fulano1> chegou linha nova')).toBeInTheDocument()
  })

  it('envia pelo campo: o comando aparece no log e a resposta embaixo', async () => {
    const usuario = userEvent.setup()
    act(() => backend.emitir('jogadores://mudou', []))
    await backend.iniciarServidor()
    render(<Pagina />)
    await screen.findByText(/Done \(41\.512s\)/)
    const campo = screen.getByLabelText('Comando')
    await usuario.type(campo, 'save-all{Enter}')
    expect(await screen.findByText('> save-all')).toBeInTheDocument()
    expect(screen.getByText('Saved the game')).toBeInTheDocument()
    await usuario.type(campo, 'give Vi')
    act(() =>
      backend.emitir('jogadores://mudou', [
        { nome: 'Visitante', sessaoMin: 1, dimensao: null, bioma: null, time: null, pingMs: null },
      ]),
    )
    await usuario.keyboard('{Tab}')
    expect(campo).toHaveValue('give Visitante ')
    await usuario.type(campo, 'cobblemon:po{Tab}')
    expect(campo).toHaveValue('give Visitante cobblemon:poke_ball ')
  })

  it('mostra a tabela Comandos úteis embaixo do campo', async () => {
    render(<Pagina />)
    expect(await screen.findByRole('heading', { name: 'Comandos úteis' })).toBeInTheDocument()
  })

  it('backend fora do ar deixa o console vazio', async () => {
    vi.mocked(obterBackend).mockRejectedValue(new Error('sem backend'))
    render(<Pagina />)
    expect(await screen.findByText('Nenhuma linha ainda.')).toBeInTheDocument()
  })
})
