import { render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'

import type { Pacote, ResultadoNovoMod } from '@/shared/api'

import { TelaMods, type TelaModsProps } from './TelaMods'

const pacotes: Pacote[] = [
  {
    tipo: 'mod',
    arquivo: 'cobblemon.jar',
    nome: 'Cobblemon',
    versao: '1.8.4',
    origem: 'cobbleverse',
    ligado: true,
    clienteTambem: false,
  },
  {
    tipo: 'mod',
    arquivo: 'chunkloaders-1.2.9.jar',
    nome: 'Chunk Loaders',
    versao: '1.2.9',
    origem: 'servidor',
    ligado: true,
    clienteTambem: true,
  },
  {
    tipo: 'datapack',
    arquivo: 'COBBLEVERSE-DP-v32.zip',
    nome: 'COBBLEVERSE-DP',
    versao: null,
    origem: 'cobbleverse',
    ligado: false,
    clienteTambem: false,
  },
]

function montar(props: Partial<TelaModsProps> = {}) {
  const tudo: TelaModsProps = {
    situacao: { tipo: 'pronto', dados: { pacotes, versaoModpack: '1.8.0' } },
    servidorDesligado: true,
    adicionando: false,
    conflito: null,
    aoAlternar: vi.fn(),
    aoSubstituir: vi.fn(async () => {}),
    aoCancelarSubstituir: vi.fn(),
    aoTentarDeNovo: vi.fn(),
    ...props,
  }
  render(<TelaMods {...tudo} />)
  return tudo
}

describe('Tela Mods e Datapacks', () => {
  it('abas trocam a tabela', async () => {
    montar()
    const tabela = screen.getByRole('table', { name: 'Mods' })
    expect(within(tabela).getByText('Cobblemon')).toBeInTheDocument()
    expect(within(tabela).queryByText('COBBLEVERSE-DP')).not.toBeInTheDocument()
    await userEvent.click(screen.getByRole('tab', { name: 'Datapacks' }))
    const dps = screen.getByRole('table', { name: 'Datapacks' })
    expect(within(dps).getByText('COBBLEVERSE-DP')).toBeInTheDocument()
    expect(within(dps).getByText('Editado · IVs perfeitos em lendários')).toBeInTheDocument()
  })

  it('busca filtra por nome', async () => {
    montar()
    await userEvent.type(screen.getByRole('textbox', { name: 'Buscar mod' }), 'chunk')
    expect(screen.queryByText('Cobblemon')).not.toBeInTheDocument()
    expect(screen.getByRole('table', { name: 'Mods' })).toHaveTextContent('Chunk Loaders')
  })

  it('interruptor chama a ação com o pacote', async () => {
    const props = montar()
    await userEvent.click(screen.getByRole('switch', { name: 'Desligar Cobblemon' }))
    expect(props.aoAlternar).toHaveBeenCalledWith(pacotes[0], false)
  })

  it('interruptores desabilitados com o servidor ligado', async () => {
    const props = montar({ servidorDesligado: false })
    for (const s of screen.getAllByRole('switch')) expect(s).toBeDisabled()
    expect(
      screen.getByText('Desligue o servidor para ligar ou desligar mods e datapacks.'),
    ).toBeInTheDocument()
    expect(screen.getByText('Desligue o servidor para adicionar mods.')).toBeInTheDocument()
    await userEvent.click(screen.getByRole('switch', { name: 'Desligar Cobblemon' }))
    expect(props.aoAlternar).not.toHaveBeenCalled()
  })

  it('faixa do cliente e Copiar lista', async () => {
    const escrever = vi.fn(async () => {})
    Object.defineProperty(navigator, 'clipboard', {
      value: { writeText: escrever },
      configurable: true,
    })
    montar()
    const faixa = screen.getByRole('note')
    expect(faixa).toHaveTextContent(
      'Todo jogador precisa ter no próprio perfil: COBBLEVERSE 1.8.0 + Chunk Loaders 1.2.9',
    )
    await userEvent.click(
      within(faixa).getByRole('button', { name: 'Copiar lista para os amigos' }),
    )
    expect(escrever).toHaveBeenCalledWith(
      'Para entrar no servidor, tenha no seu perfil:\n- COBBLEVERSE 1.8.0\n- Chunk Loaders 1.2.9',
    )
  })

  it('área para arrastar e estado de conferência', () => {
    montar({ adicionando: true })
    const area = screen.getByRole('region', { name: 'Adicionar mod' })
    expect(area).toHaveAttribute('aria-busy', 'true')
    expect(area).toHaveTextContent('Conferindo o .jar…')
  })

  it('conflito pede confirmação para substituir', async () => {
    const conflito: ResultadoNovoMod = {
      novo: { id: 'chunkloaders', nome: 'Chunk Loaders', versao: '1.3.0', arquivo: 'cl-1.3.0.jar' },
      conflitos: [
        { tipo: 'mesmoId', arquivo: 'chunkloaders-1.2.9.jar', versao: '1.2.9' },
        { tipo: 'mesmoNome', arquivo: 'cl-1.3.0.jar' },
      ],
      gravado: false,
    }
    const props = montar({ conflito })
    const modal = screen.getByRole('dialog', { name: 'Substituir mod?' })
    expect(modal).toHaveTextContent('chunkloaders-1.2.9.jar (versão 1.2.9), com o mesmo id')
    expect(modal).toHaveTextContent('cl-1.3.0.jar, com o mesmo nome de arquivo')
    await userEvent.click(within(modal).getByRole('button', { name: 'Substituir' }))
    expect(props.aoSubstituir).toHaveBeenCalled()
  })

  it('carregando e erro', async () => {
    const { unmount } = render(
      <TelaMods
        situacao={{ tipo: 'carregando' }}
        servidorDesligado
        adicionando={false}
        conflito={null}
        aoAlternar={vi.fn()}
        aoSubstituir={vi.fn()}
        aoCancelarSubstituir={vi.fn()}
      />,
    )
    expect(screen.getByText('Carregando os mods')).toBeInTheDocument()
    unmount()
    const props = montar({ situacao: { tipo: 'erro', erro: new Error('x') } })
    expect(screen.getByText('Não foi possível ler os mods')).toBeInTheDocument()
    await userEvent.click(screen.getByRole('button', { name: /tentar de novo/i }))
    expect(props.aoTentarDeNovo).toHaveBeenCalled()
  })

  it('segurança: nomes vindos dos arquivos são texto, nunca HTML', () => {
    const nome = '<img src=x onerror=alert(1)>'
    montar({
      situacao: {
        tipo: 'pronto',
        dados: {
          pacotes: [{ ...pacotes[1], nome, arquivo: '<b>x</b>.jar', versao: '<i>1</i>' }],
          versaoModpack: '<script>',
        },
      },
    })
    expect(document.querySelector('img, b, i, script')).toBeNull()
    expect(screen.getAllByText(nome).length).toBeGreaterThan(0)
  })
})
