import { render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'

import { ErroApi, type ProgressoChunky, type StatusBlueMap } from '@/shared/api'
import { ProvedorToasts } from '@/shared/ui'
import { maliciosas } from '@/test/maliciosas'

import { TelaMundo, type TelaMundoProps } from './TelaMundo'

const rodando: ProgressoChunky = {
  situacao: 'rodando',
  dimensao: 'minecraft:overworld',
  chunks: 23040,
  porcentagem: 64,
  velocidade: 142,
  restante: '0:01:32',
}

const blueMap: StatusBlueMap = {
  instalado: true,
  respondendo: true,
  mapas: ['world', 'world_the_nether'],
  renderizacao: 'parado',
  tarefas: null,
  enderecoLocal: 'http://127.0.0.1:8100',
  enderecoAmigos: 'http://26.10.20.30:8100',
}

function montar(props: Partial<TelaMundoProps> = {}) {
  const tudo: TelaMundoProps = {
    mundo: 'world',
    servidorDesligado: false,
    servidorOnline: true,
    jogadores: ['Fulano1'],
    chunky: null,
    blueMap,
    aoIniciarChunky: vi.fn(async () => {}),
    aoAcaoChunky: vi.fn(async () => {}),
    aoAbrirBlueMap: vi.fn(async () => {}),
    catalogo: vi.fn(async () => ['minecraft:village_plains', 'minecraft:village_desert']),
    aoLocalizar: vi.fn(async () => ({
      achou: true,
      x: 10,
      y: null,
      z: -5,
      distancia: 30,
      comando: 'locate structure minecraft:village_plains',
    })),
    aoBuscarLedger: vi.fn(async () => ({
      comando: 'ledger search',
      linhas: ['----- Ledger -----', '5m Fulano1 broke minecraft:stone'],
    })),
    aoResetar: vi.fn(async () => {}),
    ...props,
  }
  render(
    <ProvedorToasts>
      <TelaMundo {...tudo} />
    </ProvedorToasts>,
  )
  return tudo
}

const bloco = (nome: string) => screen.getByRole('region', { name: nome })

describe('registros', () => {
  it('cada bloco tem um registro, que explica o que vai aparecer nele', () => {
    montar({ blueMap: { ...blueMap, instalado: false } })
    expect(screen.getAllByRole('log')).toHaveLength(4)
    expect(screen.getByRole('log', { name: 'Registro do Chunky' })).toHaveTextContent(
      'O progresso da pré-geração aparece aqui.',
    )
    expect(screen.getByRole('log', { name: 'Registro do BlueMap' })).toHaveTextContent(
      'O andamento da renderização aparece aqui.',
    )
    expect(screen.getByRole('log', { name: 'Resultados do Localizar' })).toHaveTextContent(
      'Os resultados aparecem aqui',
    )
    expect(screen.getByRole('log', { name: 'Registro do Ledger' })).toHaveTextContent(
      'O resultado da busca aparece aqui.',
    )
  })

  it('o progresso do Chunky e a renderização do BlueMap vão para o registro', () => {
    montar({ chunky: rodando })
    expect(
      within(screen.getByRole('log', { name: 'Registro do Chunky' })).getByRole('progressbar'),
    ).toBeInTheDocument()
    expect(
      within(screen.getByRole('log', { name: 'Registro do BlueMap' })).getByText('Em dia'),
    ).toBeInTheDocument()
  })
})

describe('Chunky', () => {
  it('inicia com raio e centro escolhidos', async () => {
    const usuario = userEvent.setup()
    const p = montar()
    const chunky = bloco('Pré-gerar mapa (Chunky)')
    const raio = within(chunky).getByLabelText('Raio (blocos)')
    await usuario.clear(raio)
    await usuario.type(raio, '500')
    await usuario.selectOptions(within(chunky).getByLabelText('Centro'), 'Fulano1')
    await usuario.click(within(chunky).getByRole('button', { name: 'Iniciar pré-geração' }))
    expect(p.aoIniciarChunky).toHaveBeenCalledWith({ tipo: 'jogador', nome: 'Fulano1' }, 500)
    expect(await screen.findByText('Pré-geração iniciada.')).toBeInTheDocument()
  })

  it('pede coordenadas válidas e trava com raio errado', async () => {
    const usuario = userEvent.setup()
    const p = montar()
    const chunky = bloco('Pré-gerar mapa (Chunky)')
    await usuario.selectOptions(within(chunky).getByLabelText('Centro'), 'coordenadas')
    const x = within(chunky).getByLabelText('X')
    await usuario.clear(x)
    await usuario.type(x, '-100')
    await usuario.click(within(chunky).getByRole('button', { name: 'Iniciar pré-geração' }))
    expect(p.aoIniciarChunky).toHaveBeenCalledWith({ tipo: 'coordenadas', x: -100, z: 0 }, 3000)
    const raio = within(chunky).getByLabelText('Raio (blocos)')
    await usuario.clear(raio)
    await usuario.type(raio, '99999')
    expect(within(chunky).getByText('Use um valor entre 1 e 30000.')).toBeInTheDocument()
    expect(within(chunky).getByRole('button', { name: 'Iniciar pré-geração' })).toBeDisabled()
  })

  it('mostra o progresso e pausa ou cancela', async () => {
    const usuario = userEvent.setup()
    const p = montar({ chunky: rodando })
    const chunky = bloco('Pré-gerar mapa (Chunky)')
    expect(within(chunky).getByText('Gerando')).toBeInTheDocument()
    expect(within(chunky).getAllByText('64% · 23.040 chunks').length).toBeGreaterThan(0)
    expect(within(chunky).getByText('142 chunks/s · faltam 0:01:32')).toBeInTheDocument()
    expect(within(chunky).getByLabelText('Raio (blocos)')).toBeDisabled()
    await usuario.click(within(chunky).getByRole('button', { name: 'Pausar' }))
    expect(p.aoAcaoChunky).toHaveBeenCalledWith('pausar')
    await usuario.click(within(chunky).getByRole('button', { name: 'Cancelar' }))
    expect(p.aoAcaoChunky).toHaveBeenCalledWith('cancelar')
    expect(await screen.findByText('Pré-geração cancelada.')).toBeInTheDocument()
  })

  it('pausado oferece continuar; concluído volta a iniciar', async () => {
    const usuario = userEvent.setup()
    const p = montar({ chunky: { ...rodando, situacao: 'pausado' } })
    await usuario.click(screen.getByRole('button', { name: 'Continuar' }))
    expect(p.aoAcaoChunky).toHaveBeenCalledWith('continuar')
    expect(await screen.findByText('Pré-geração retomada.')).toBeInTheDocument()
  })

  it('concluído mostra o badge e o botão de iniciar', () => {
    montar({ chunky: { ...rodando, situacao: 'concluido', porcentagem: 100 } })
    expect(screen.getByText('Concluído')).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Iniciar pré-geração' })).toBeEnabled()
  })

  it('com o servidor desligado, não inicia', () => {
    montar({ servidorOnline: false, servidorDesligado: true })
    expect(screen.getByRole('button', { name: 'Iniciar pré-geração' })).toBeDisabled()
  })

  it('erro do backend vira toast', async () => {
    const usuario = userEvent.setup()
    montar({
      aoIniciarChunky: vi.fn(async () => {
        throw new ErroApi('backend', 'O Chunky não está instalado.')
      }),
    })
    await usuario.click(screen.getByRole('button', { name: 'Iniciar pré-geração' }))
    expect(
      await screen.findByText('Não foi possível iniciar o Chunky: O Chunky não está instalado.'),
    ).toBeInTheDocument()
  })
})

describe('BlueMap', () => {
  it('pronto: endereço dos amigos, mapas e abrir', async () => {
    const usuario = userEvent.setup()
    const p = montar()
    const mapa = bloco('Mapa 3D (BlueMap)')
    expect(within(mapa).getByText('Pronto')).toBeInTheDocument()
    expect(within(mapa).getByText('http://26.10.20.30:8100')).toBeInTheDocument()
    expect(within(mapa).getByText('Overworld, Nether')).toBeInTheDocument()
    expect(within(mapa).getByText('Em dia')).toBeInTheDocument()
    await usuario.click(within(mapa).getByRole('button', { name: 'Abrir mapa' }))
    expect(p.aoAbrirBlueMap).toHaveBeenCalled()
    expect(within(mapa).getByRole('button', { name: 'Copiar link' })).toBeInTheDocument()
  })

  it('fora do ar não abre; sem status avisa', () => {
    montar({ blueMap: { ...blueMap, respondendo: false, enderecoAmigos: null } })
    expect(screen.getByText('Fora do ar')).toBeInTheDocument()
    expect(screen.getByText('Endereço')).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Abrir mapa' })).toBeDisabled()
  })

  it('mod desligado explica e não oferece link', () => {
    montar({ blueMap: { ...blueMap, instalado: false, respondendo: false, mapas: [] } })
    expect(screen.getByText('Desligado')).toBeInTheDocument()
    expect(screen.getByText(/O mod BlueMap está desligado/)).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Abrir mapa' })).toBeDisabled()
    expect(screen.queryByRole('button', { name: 'Copiar link' })).not.toBeInTheDocument()
  })

  it('sem status', () => {
    montar({ blueMap: null })
    expect(screen.getByText('Não foi possível consultar o BlueMap.')).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'Copiar link' })).not.toBeInTheDocument()
  })
})

describe('Localizar', () => {
  it('autocompleta pelo catálogo e localiza com Enter', async () => {
    const usuario = userEvent.setup()
    const p = montar()
    const localizar = bloco('Localizar')
    const nome = within(localizar).getByLabelText('Nome')
    await usuario.click(nome)
    await usuario.type(nome, 'village_p')
    await waitFor(() => expect(p.catalogo).toHaveBeenCalledWith('estrutura'))
    await usuario.keyboard('{Tab}')
    expect(nome).toHaveValue('minecraft:village_plains')
    await usuario.keyboard('{Enter}')
    await waitFor(() =>
      expect(p.aoLocalizar).toHaveBeenCalledWith('estrutura', 'minecraft:village_plains', {
        tipo: 'spawn',
      }),
    )
    const registro = within(localizar).getByRole('log', { name: 'Resultados do Localizar' })
    const texto = 'minecraft:village_plains mais próximo do spawn: X 10, Z -5 (30 blocos)'
    expect(await within(registro).findByText(texto)).toHaveClass('mundo-registro-novo')
    expect(
      within(localizar).getByRole('button', { name: 'Copiar coordenadas' }),
    ).toBeInTheDocument()

    // Um segundo resultado entra em cima e o anterior continua no registro.
    await usuario.click(within(localizar).getByRole('button', { name: 'Localizar' }))
    await waitFor(() => expect(within(registro).getAllByRole('listitem')).toHaveLength(2))
    const itens = within(registro).getAllByRole('listitem')
    expect(itens[0]).toHaveClass('mundo-registro-novo')
    expect(itens[1]).not.toHaveClass('mundo-registro-novo')
  })

  it('o registro guarda no máximo 20 resultados', async () => {
    const usuario = userEvent.setup()
    montar()
    const localizar = bloco('Localizar')
    await usuario.type(within(localizar).getByLabelText('Nome'), 'minecraft:village_plains')
    const botao = within(localizar).getByRole('button', { name: 'Localizar' })
    for (let i = 0; i < 21; i++) await usuario.click(botao)
    const registro = within(localizar).getByRole('log', { name: 'Resultados do Localizar' })
    await waitFor(() => expect(within(registro).getAllByRole('listitem')).toHaveLength(20))
  })

  it('troca para bioma e de um jogador', async () => {
    const usuario = userEvent.setup()
    const p = montar()
    const localizar = bloco('Localizar')
    await usuario.selectOptions(within(localizar).getByLabelText('Tipo'), 'bioma')
    await usuario.selectOptions(within(localizar).getByLabelText('A partir de'), 'Fulano1')
    await usuario.type(within(localizar).getByLabelText('Nome'), 'minecraft:desert')
    await usuario.click(within(localizar).getByRole('button', { name: 'Localizar' }))
    expect(p.aoLocalizar).toHaveBeenCalledWith('bioma', 'minecraft:desert', {
      tipo: 'jogador',
      nome: 'Fulano1',
    })
  })

  it('sem nome ou com o servidor desligado não localiza', () => {
    montar({ servidorOnline: false })
    expect(screen.getByRole('button', { name: 'Localizar' })).toBeDisabled()
  })
})

describe('Ledger', () => {
  it('busca por área e mostra as linhas sem cabeçalho', async () => {
    const usuario = userEvent.setup()
    const p = montar()
    const ledger = bloco('Quem mexeu aqui? (Ledger)')
    await usuario.click(within(ledger).getByLabelText('Matou entidade'))
    await usuario.click(within(ledger).getByRole('button', { name: 'Buscar' }))
    expect(p.aoBuscarLedger).toHaveBeenCalledWith(
      { tipo: 'area', x: 0, y: 64, z: 0, raio: 10 },
      24,
      ['quebrouBloco', 'colocouBloco', 'tirouItem', 'posItem'],
    )
    const lista = await within(ledger).findByRole('list', { name: 'Resultado do Ledger' })
    expect(within(lista).getAllByRole('listitem')).toHaveLength(1)
    expect(within(lista).getByText('5m Fulano1 broke minecraft:stone')).toBeInTheDocument()
  })

  it('busca por jogador no período escolhido', async () => {
    const usuario = userEvent.setup()
    const p = montar({ aoBuscarLedger: vi.fn(async () => ({ comando: 'x', linhas: [] })) })
    const ledger = bloco('Quem mexeu aqui? (Ledger)')
    await usuario.selectOptions(within(ledger).getByLabelText('Buscar por'), 'jogador')
    await usuario.selectOptions(within(ledger).getByLabelText('Período'), '168')
    const jogador = within(ledger).getByLabelText('Jogador')
    await usuario.type(jogador, 'Fit show')
    expect(within(ledger).getByRole('button', { name: 'Buscar' })).toBeDisabled()
    await usuario.clear(jogador)
    await usuario.type(jogador, 'Fulano1')
    await usuario.click(within(ledger).getByRole('button', { name: 'Buscar' }))
    expect(p.aoBuscarLedger).toHaveBeenCalledWith({ tipo: 'jogador', nome: 'Fulano1' }, 168, [
      'quebrouBloco',
      'colocouBloco',
      'tirouItem',
      'posItem',
      'matouEntidade',
    ])
    expect(await within(ledger).findByText('Nada registrado nesse período.')).toBeInTheDocument()
  })

  it('sem nenhuma ação ou com Y fora do limite não busca', async () => {
    const usuario = userEvent.setup()
    montar()
    const ledger = bloco('Quem mexeu aqui? (Ledger)')
    const y = within(ledger).getByLabelText('Y')
    await usuario.clear(y)
    await usuario.type(y, '999')
    expect(within(ledger).getByRole('button', { name: 'Buscar' })).toBeDisabled()
    await usuario.clear(y)
    await usuario.type(y, '70')
    for (const acao of [
      'Quebrou bloco',
      'Colocou bloco',
      'Tirou item',
      'Pôs item',
      'Matou entidade',
    ]) {
      await usuario.click(within(ledger).getByLabelText(acao))
    }
    expect(within(ledger).getByRole('button', { name: 'Buscar' })).toBeDisabled()
  })
})

describe('Zona de perigo', () => {
  it('segurança: com o servidor ligado não abre o reset', () => {
    montar({ servidorDesligado: false })
    expect(screen.getByRole('button', { name: 'Resetar mundo…' })).toBeDisabled()
  })

  it('segurança: só reseta com o nome do mundo digitado exatamente', async () => {
    const usuario = userEvent.setup()
    const p = montar({ mundo: 'Mundo1', servidorDesligado: true, servidorOnline: false })
    await usuario.click(screen.getByRole('button', { name: 'Resetar mundo…' }))
    const modal = screen.getByRole('dialog')
    const confirmar = within(modal).getByRole('button', { name: 'Resetar mundo' })
    const campo = within(modal).getByLabelText(/para confirmar/)
    for (const errado of ['mundo1', 'Mundo1 ', 'world']) {
      await usuario.clear(campo)
      await usuario.type(campo, errado)
      expect(confirmar).toBeDisabled()
    }
    await usuario.clear(campo)
    await usuario.type(campo, 'Mundo1')
    await usuario.selectOptions(within(modal).getByLabelText('Seed do mundo novo'), 'definir')
    const seed = within(modal).getByLabelText('Seed')
    await usuario.type(seed, 'a b')
    expect(
      within(modal).getByText('A seed só pode ter letras, números, - e _.'),
    ).toBeInTheDocument()
    await usuario.click(confirmar)
    expect(p.aoResetar).not.toHaveBeenCalled()
    await usuario.clear(seed)
    await usuario.type(seed, '-42')
    await usuario.click(confirmar)
    expect(p.aoResetar).toHaveBeenCalledWith('Mundo1', { tipo: 'definir', valor: '-42' })
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument())
  })

  it('erro do backend fica no modal', async () => {
    const usuario = userEvent.setup()
    montar({
      servidorDesligado: true,
      aoResetar: vi.fn(async () => {
        throw new ErroApi('backend', 'Desligue o servidor antes de resetar o mundo.')
      }),
    })
    await usuario.click(screen.getByRole('button', { name: 'Resetar mundo…' }))
    const modal = screen.getByRole('dialog')
    await usuario.type(within(modal).getByLabelText(/para confirmar/), 'world')
    await usuario.selectOptions(within(modal).getByLabelText('Seed do mundo novo'), 'aleatoria')
    await usuario.click(within(modal).getByRole('button', { name: 'Resetar mundo' }))
    expect(
      await within(modal).findByText('Desligue o servidor antes de resetar o mundo.'),
    ).toBeInTheDocument()
    await usuario.click(within(modal).getByRole('button', { name: 'Cancelar' }))
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument()
  })

  it('segurança: texto do servidor (Ledger, nomes, mapas) aparece só como texto', async () => {
    const usuario = userEvent.setup()
    const textos = maliciosas('textoServidor').slice(0, 8)
    montar({
      mundo: '<b>mundo</b>',
      jogadores: textos,
      blueMap: { ...blueMap, mapas: textos },
      aoBuscarLedger: vi.fn(async () => ({
        comando: 'ledger search',
        linhas: ['----- Ledger -----', ...textos],
      })),
    })
    const ledger = bloco('Quem mexeu aqui? (Ledger)')
    await usuario.click(within(ledger).getByRole('button', { name: 'Buscar' }))
    const lista = await within(ledger).findByRole('list', { name: 'Resultado do Ledger' })
    expect(within(lista).getAllByRole('listitem')).toHaveLength(textos.length)
    const perigoso = 'script, img[src="x"], svg[onload], b, iframe, a[href^="javascript"]'
    expect(document.body.querySelector(perigoso)).toBeNull()
  })
})
