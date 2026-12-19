import { render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'

import type { Pacote, ResultadoNovoMod } from '@/shared/api'
import { maliciosas } from '@/test/maliciosas'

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

const NOVO: ResultadoNovoMod['novo'] = {
  id: 'waystones',
  nome: 'Waystones',
  versao: '21.1.0',
  arquivo: 'waystones-21.1.0.jar',
  tamanho: 1_572_864,
  sha256: '9f86d081884c7d659a2feaa0c55ad015a3bf4f1b2b0b822cd15d6c15b0f00a08',
}

function montar(props: Partial<TelaModsProps> = {}) {
  const tudo: TelaModsProps = {
    situacao: { tipo: 'pronto', dados: { pacotes, versaoModpack: '1.8.0' } },
    servidorDesligado: true,
    adicionando: false,
    pendente: null,
    aoAlternar: vi.fn(),
    aoConfirmar: vi.fn(async () => {}),
    aoCancelar: vi.fn(),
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
    const pendente: ResultadoNovoMod = {
      novo: { ...NOVO, id: 'chunkloaders', nome: 'Chunk Loaders', arquivo: 'cl-1.3.0.jar' },
      conflitos: [
        { tipo: 'mesmoId', arquivo: 'chunkloaders-1.2.9.jar', versao: '1.2.9' },
        { tipo: 'mesmoNome', arquivo: 'cl-1.3.0.jar' },
      ],
      gravado: false,
    }
    const props = montar({ pendente })
    const modal = screen.getByRole('dialog', { name: 'Substituir mod?' })
    expect(modal).toHaveTextContent('chunkloaders-1.2.9.jar (versão 1.2.9), com o mesmo id')
    expect(modal).toHaveTextContent('cl-1.3.0.jar, com o mesmo nome de arquivo')
    expect(modal).toHaveTextContent('backups/painel')
    expect(modal).toHaveTextContent(NOVO.sha256)
    await userEvent.click(within(modal).getByRole('button', { name: 'Substituir' }))
    expect(props.aoConfirmar).toHaveBeenCalled()
  })

  it('sem conflito também mostra tamanho e SHA-256 antes de copiar', async () => {
    const escrever = vi.fn(async () => {})
    Object.defineProperty(navigator, 'clipboard', {
      value: { writeText: escrever },
      configurable: true,
    })
    const props = montar({ pendente: { novo: NOVO, conflitos: [], gravado: false } })
    const modal = screen.getByRole('dialog', { name: 'Adicionar mod?' })
    expect(modal).toHaveTextContent('Waystones 21.1.0 vai para a pasta mods.')
    expect(modal).toHaveTextContent('waystones-21.1.0.jar')
    expect(modal).toHaveTextContent('1,5 MB')
    expect(modal).toHaveTextContent(NOVO.sha256)
    expect(modal).toHaveTextContent('Compare o SHA-256 com o da página do mod')
    expect(modal).not.toHaveTextContent('backups/painel')
    expect(within(modal).queryByRole('list')).not.toBeInTheDocument()
    await userEvent.click(within(modal).getByRole('button', { name: 'Copiar SHA-256' }))
    expect(escrever).toHaveBeenCalledWith(NOVO.sha256)
    expect(props.aoConfirmar).not.toHaveBeenCalled()
    await userEvent.click(within(modal).getByRole('button', { name: 'Adicionar' }))
    expect(props.aoConfirmar).toHaveBeenCalled()
  })

  it('cancelar a confirmação avisa a tela', async () => {
    const props = montar({ pendente: { novo: NOVO, conflitos: [], gravado: false } })
    await userEvent.click(screen.getByRole('button', { name: 'Cancelar' }))
    expect(props.aoCancelar).toHaveBeenCalled()
    expect(props.aoConfirmar).not.toHaveBeenCalled()
  })

  it('segurança: o que o .jar diz de si aparece só como texto', () => {
    const textos = maliciosas('textoServidor').slice(0, 8)
    const { container } = render(
      <TelaMods
        situacao={{
          tipo: 'pronto',
          dados: {
            pacotes: textos.map((t, i) => ({ ...pacotes[0], nome: t, arquivo: `m${i}.jar` })),
            versaoModpack: textos[0],
          },
        }}
        servidorDesligado
        adicionando={false}
        pendente={{
          novo: { ...NOVO, nome: '<img src=x onerror=alert(1)>', versao: '<b>1</b>' },
          conflitos: [{ tipo: 'mesmoId', arquivo: '<script>x</script>.jar', versao: '<i>2</i>' }],
          gravado: false,
        }}
        aoAlternar={vi.fn()}
        aoConfirmar={vi.fn(async () => {})}
        aoCancelar={vi.fn()}
      />,
    )
    const perigoso = 'script, img[src="x"], svg[onload], b, i, a[href^="javascript"]'
    expect(container.querySelector(perigoso)).toBeNull()
    expect(document.body.querySelector(perigoso)).toBeNull()
    expect(screen.getByRole('dialog')).toHaveTextContent('<img src=x onerror=alert(1)>')
  })

  it('carregando e erro', async () => {
    const { unmount } = render(
      <TelaMods
        situacao={{ tipo: 'carregando' }}
        servidorDesligado
        adicionando={false}
        pendente={null}
        aoAlternar={vi.fn()}
        aoConfirmar={vi.fn(async () => {})}
        aoCancelar={vi.fn()}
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
