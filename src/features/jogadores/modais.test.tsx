import { render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'

import { ErroApi, type DestinoTeleporte, type PreviaComando } from '@/shared/api'
import { ProvedorToasts } from '@/shared/ui'
import { maliciosas } from '@/test/maliciosas'

import type { AcoesJogador } from './acoes'
import { ModalBan, ModalKick } from './ModaisKickBan'
import { ModalDarItem } from './ModalDarItem'
import { ModalTeleportar } from './ModalTeleportar'
import { avisoInventario, destinoDasCoordenadas, erroCoordenada, erroQuantidade } from './regras'

const ITENS = ['minecraft:diamond', 'minecraft:ender_pearl', 'minecraft:shears']

function previaTp(jogador: string, destino: DestinoTeleporte): PreviaComando {
  const alvo = destino.tipo === 'jogador' ? destino.nome : `${destino.x} ${destino.y} ${destino.z}`
  return { comando: `tp ${jogador} ${alvo}`, pilha: null, espacos: null, passaDoInventario: false }
}

function previaGive(jogador: string, item: string, quantidade: number): PreviaComando {
  if (!ITENS.includes(item))
    throw new ErroApi('backend', 'Esse item não está no catálogo do servidor.')
  const pilha = item.endsWith('shears') ? 1 : item.endsWith('ender_pearl') ? 16 : 64
  const espacos = Math.ceil(quantidade / pilha)
  return {
    comando: `give ${jogador} ${item} ${quantidade}`,
    pilha,
    espacos,
    passaDoInventario: espacos > 36,
  }
}

function criarAcoes(extra: Partial<AcoesJogador> = {}): AcoesJogador {
  return {
    previaTeleporte: vi.fn(async (j: string, d: DestinoTeleporte) => previaTp(j, d)),
    teleportar: vi.fn(async () => 'ok'),
    previaDarItem: vi.fn(async (j: string, i: string, q: number) => previaGive(j, i, q)),
    darItem: vi.fn(async () => 'ok'),
    itens: vi.fn(async () => ITENS),
    acaoJogador: vi.fn(async () => 'ok'),
    ...extra,
  }
}

function comando() {
  return screen.getByText(/^tp /, { selector: '.code' }).textContent
}

function montarTp(outros: string[] = ['Visitante', 'Jacare_'], extra: Partial<AcoesJogador> = {}) {
  const acoes = criarAcoes(extra)
  const aoFechar = vi.fn()
  render(
    <ProvedorToasts>
      <ModalTeleportar jogador="Fulano1" outros={outros} acoes={acoes} aoFechar={aoFechar} />
    </ProvedorToasts>,
  )
  return { acoes, aoFechar }
}

function montarGive(extra: Partial<AcoesJogador> = {}) {
  const acoes = criarAcoes(extra)
  const aoFechar = vi.fn()
  render(
    <ProvedorToasts>
      <ModalDarItem jogador="Fulano1" acoes={acoes} aoFechar={aoFechar} />
    </ProvedorToasts>,
  )
  return { acoes, aoFechar }
}

describe('regras dos modais', () => {
  it('coordenadas respeitam os limites do mundo', () => {
    expect(erroCoordenada('', 'x')).toBeNull()
    expect(erroCoordenada('30000000', 'x')).toBeNull()
    expect(erroCoordenada('-30000000', 'z')).toBeNull()
    expect(erroCoordenada('30000001', 'x')).toMatch(/X vai de/)
    expect(erroCoordenada('-64', 'y')).toBeNull()
    expect(erroCoordenada('320', 'y')).toBeNull()
    expect(erroCoordenada('-65', 'y')).toMatch(/Y vai de/)
    expect(erroCoordenada('321', 'y')).toMatch(/Y vai de/)
    expect(erroCoordenada('1.5', 'x')).toBe('Use um número inteiro.')
  })

  it('o destino só fica pronto com X, Y e Z certos', () => {
    expect(destinoDasCoordenadas({ x: '1', y: '', z: '2' })).toEqual({
      motivo: 'Preencha X, Y e Z.',
    })
    expect(destinoDasCoordenadas({ x: '1', y: '999', z: '' })).toEqual({
      motivo: 'Corrija as coordenadas fora do limite.',
    })
    expect(destinoDasCoordenadas({ x: ' -10 ', y: '70', z: '20' })).toEqual({
      destino: { tipo: 'coordenadas', x: -10, y: 70, z: 20 },
    })
  })

  it('quantidade é um inteiro de 1 a 2304', () => {
    expect(erroQuantidade('1')).toBeNull()
    expect(erroQuantidade('2304')).toBeNull()
    expect(erroQuantidade('0')).toBe('Use de 1 a 2304.')
    expect(erroQuantidade('2305')).toBe('Use de 1 a 2304.')
    expect(erroQuantidade('-3')).toBe('Use de 1 a 2304.')
    expect(erroQuantidade('7,5')).toBe('Use um número inteiro.')
  })

  it('o aviso só aparece quando passa dos 36 espaços', () => {
    const p = (pilha: number, espacos: number, passa: boolean): PreviaComando => ({
      comando: '',
      pilha,
      espacos,
      passaDoInventario: passa,
    })
    expect(avisoInventario('minecraft:diamond', 72, p(64, 2, false))).toBeNull()
    expect(avisoInventario('minecraft:shears', 72, p(1, 72, true))).toEqual({
      cabem: 36,
      texto:
        'minecraft:shears não empilha: 72 itens ocupam 72 espaços e o inventário tem 36. O excesso cai no chão e some em 5 minutos.',
    })
    expect(avisoInventario('minecraft:ender_pearl', 2304, p(16, 144, true))?.texto).toMatch(
      /^minecraft:ender_pearl empilha de 16 em 16: 2304 itens ocupam 144 espaços/,
    )
    expect(
      avisoInventario('x', 1, { comando: '', pilha: null, espacos: null, passaDoInventario: true }),
    ).toBeNull()
  })
})

describe('ModalTeleportar', () => {
  it('mostra o comando conforme o destino escolhido', async () => {
    const usuario = userEvent.setup()
    montarTp()
    expect(screen.getByRole('heading', { name: 'Teleportar Fulano1' })).toBeInTheDocument()
    await waitFor(() => expect(comando()).toBe('tp Fulano1 Visitante'))

    await usuario.selectOptions(screen.getByLabelText('Jogador'), 'Jacare_')
    await waitFor(() => expect(comando()).toBe('tp Fulano1 Jacare_'))

    await usuario.selectOptions(screen.getByLabelText('Destino'), 'coordenadas')
    expect(comando()).toBe('tp Fulano1 <x> <y> <z>')
    expect(screen.getByRole('button', { name: 'Teleportar' })).toBeDisabled()
    await usuario.type(screen.getByLabelText('X'), '-10')
    await usuario.type(screen.getByLabelText('Y'), '70')
    await usuario.type(screen.getByLabelText('Z'), '20')
    await waitFor(() => expect(comando()).toBe('tp Fulano1 -10 70 20'))
  })

  it('teleporta para o destino da prévia e fecha', async () => {
    const usuario = userEvent.setup()
    const { acoes, aoFechar } = montarTp()
    await waitFor(() => expect(screen.getByRole('button', { name: 'Teleportar' })).toBeEnabled())
    await usuario.click(screen.getByRole('button', { name: 'Teleportar' }))
    expect(acoes.teleportar).toHaveBeenCalledWith('Fulano1', { tipo: 'jogador', nome: 'Visitante' })
    await waitFor(() => expect(aoFechar).toHaveBeenCalled())
  })

  it('se o envio falhar, o modal continua aberto e avisa', async () => {
    const usuario = userEvent.setup()
    const { aoFechar } = montarTp(['Visitante'], {
      teleportar: vi.fn(async () => {
        throw new ErroApi('backend', 'Servidor desligado.')
      }),
    })
    await waitFor(() => expect(screen.getByRole('button', { name: 'Teleportar' })).toBeEnabled())
    await usuario.click(screen.getByRole('button', { name: 'Teleportar' }))
    expect(
      await screen.findByText(/Não foi possível teleportar: Servidor desligado\./),
    ).toBeInTheDocument()
    expect(aoFechar).not.toHaveBeenCalled()
    expect(screen.getByRole('dialog')).toBeInTheDocument()
  })

  it('sem outros jogadores, começa em coordenadas e explica', async () => {
    const usuario = userEvent.setup()
    montarTp([])
    expect(screen.getByLabelText('X')).toBeInTheDocument()
    await usuario.selectOptions(screen.getByLabelText('Destino'), 'jogador')
    expect(screen.getByText('Nenhum outro jogador online. Use coordenadas.')).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Teleportar' })).toBeDisabled()
  })

  it('a prévia de uma escolha antiga não substitui a atual', async () => {
    const usuario = userEvent.setup()
    let liberarPrimeira: () => void = () => {}
    const previaTeleporte = vi.fn((j: string, d: DestinoTeleporte) =>
      d.tipo === 'jogador' && d.nome === 'Visitante'
        ? new Promise<PreviaComando>((ok) => {
            liberarPrimeira = () => ok({ ...previaTp(j, d), comando: 'tp antigo' })
          })
        : Promise.resolve(previaTp(j, d)),
    )
    montarTp(['Visitante', 'Jacare_'], { previaTeleporte })
    await usuario.selectOptions(screen.getByLabelText('Jogador'), 'Jacare_')
    await waitFor(() => expect(comando()).toBe('tp Fulano1 Jacare_'))
    liberarPrimeira()
    await new Promise((r) => setTimeout(r, 0))
    expect(comando()).toBe('tp Fulano1 Jacare_')
  })

  it('segurança: coordenadas fora do limite ou inválidas desabilitam o botão', async () => {
    const usuario = userEvent.setup()
    const { acoes } = montarTp([])
    const x = screen.getByLabelText('X')
    await usuario.type(screen.getByLabelText('Y'), '64')
    await usuario.type(screen.getByLabelText('Z'), '0')
    for (const texto of ['30000001', '-30000001', ...maliciosas('numeros')]) {
      await usuario.clear(x)
      if (texto)
        await usuario.type(
          x,
          texto.replace(/[{[]/g, (c) => c + c),
        )
      expect(screen.getByRole('button', { name: 'Teleportar' })).toBeDisabled()
    }
    await usuario.clear(screen.getByLabelText('Y'))
    await usuario.type(screen.getByLabelText('Y'), '321')
    await usuario.clear(x)
    await usuario.type(x, '5')
    expect(screen.getByText('Y vai de -64 a 320.')).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Teleportar' })).toBeDisabled()
    // Valores intermediários da digitação ("3", "30"…) pedem prévia; nenhum fora do limite chega lá.
    for (const [, destino] of vi.mocked(acoes.previaTeleporte).mock.calls) {
      expect(
        destino.tipo === 'coordenadas' &&
          destinoDasCoordenadas({
            x: String(destino.x),
            y: String(destino.y),
            z: String(destino.z),
          }),
      ).toEqual({ destino })
    }
    expect(acoes.teleportar).not.toHaveBeenCalled()
  })

  it('segurança: a recusa do backend aparece como texto e bloqueia o envio', async () => {
    const recusa = maliciosas('textoServidor')[1]
    const { acoes } = montarTp(['Visitante'], {
      previaTeleporte: vi.fn(async () => {
        throw new ErroApi('backend', recusa)
      }),
    })
    expect(await screen.findByRole('alert')).toHaveTextContent(recusa)
    expect(document.querySelector('.modal img[src="x"]')).toBeNull()
    expect(screen.getByRole('button', { name: 'Teleportar' })).toBeDisabled()
    expect(acoes.teleportar).not.toHaveBeenCalled()
  })
})

describe('ModalDarItem', () => {
  async function escolher(usuario: ReturnType<typeof userEvent.setup>, item: string, qtd: string) {
    await usuario.type(screen.getByLabelText('Item'), item)
    await usuario.clear(screen.getByLabelText('Quantidade'))
    await usuario.type(screen.getByLabelText('Quantidade'), qtd)
  }

  it('item que não empilha mostra o aviso e as duas opções', async () => {
    const usuario = userEvent.setup()
    const { acoes, aoFechar } = montarGive()
    expect(screen.getByRole('heading', { name: 'Dar item a Fulano1' })).toBeInTheDocument()
    await escolher(usuario, 'minecraft:shears', '72')
    expect(await screen.findByRole('status')).toHaveTextContent(
      'minecraft:shears não empilha: 72 itens ocupam 72 espaços e o inventário tem 36.',
    )
    await usuario.click(screen.getByRole('button', { name: 'Dar 36 agora' }))
    expect(acoes.darItem).toHaveBeenCalledWith('Fulano1', 'minecraft:shears', 36)
    await waitFor(() => expect(aoFechar).toHaveBeenCalled())
  })

  it('dar mesmo assim envia a quantidade toda', async () => {
    const usuario = userEvent.setup()
    const { acoes } = montarGive()
    await escolher(usuario, 'minecraft:shears', '72')
    await usuario.click(await screen.findByRole('button', { name: 'Dar 72 mesmo assim' }))
    expect(acoes.darItem).toHaveBeenCalledWith('Fulano1', 'minecraft:shears', 72)
  })

  it('item que empilha não mostra aviso', async () => {
    const usuario = userEvent.setup()
    const { acoes } = montarGive()
    await escolher(usuario, 'minecraft:diamond', '72')
    await waitFor(() => expect(screen.getByRole('button', { name: 'Dar item' })).toBeEnabled())
    expect(screen.queryByRole('status')).toBeNull()
    expect(screen.queryByRole('button', { name: /agora/ })).toBeNull()
    await usuario.click(screen.getByRole('button', { name: 'Dar item' }))
    expect(acoes.darItem).toHaveBeenCalledWith('Fulano1', 'minecraft:diamond', 72)
  })

  it('espera o fim da digitação para conferir o item', async () => {
    const usuario = userEvent.setup()
    const { acoes } = montarGive()
    await usuario.type(screen.getByLabelText('Item'), 'minecraft:diamond')
    await waitFor(() => expect(acoes.previaDarItem).toHaveBeenCalled())
    expect(acoes.previaDarItem).toHaveBeenCalledTimes(1)
    expect(acoes.previaDarItem).toHaveBeenCalledWith('Fulano1', 'minecraft:diamond', 1)
    expect(screen.queryByRole('alert')).toBeNull()
  })

  it('pilha de 16 avisa e oferece o que cabe', async () => {
    const usuario = userEvent.setup()
    montarGive()
    await escolher(usuario, 'minecraft:ender_pearl', '2304')
    expect(await screen.findByRole('button', { name: 'Dar 576 agora' })).toBeInTheDocument()
  })

  it('sem item, o botão fica desabilitado', () => {
    const { acoes } = montarGive()
    expect(screen.getByRole('button', { name: 'Dar item' })).toBeDisabled()
    expect(acoes.previaDarItem).not.toHaveBeenCalled()
  })

  it('segurança: quantidade inválida não chega ao backend', async () => {
    const usuario = userEvent.setup()
    const { acoes } = montarGive()
    await usuario.type(screen.getByLabelText('Item'), 'minecraft:diamond')
    await waitFor(() => expect(acoes.previaDarItem).toHaveBeenCalled())
    const campo = screen.getByLabelText('Quantidade')
    for (const texto of ['0', '2305', ...maliciosas('numeros')]) {
      await usuario.clear(campo)
      if (texto) await usuario.type(campo, texto)
      expect(screen.getByRole('button', { name: 'Dar item' })).toBeDisabled()
    }
    for (const [, , quantidade] of vi.mocked(acoes.previaDarItem).mock.calls) {
      expect(erroQuantidade(String(quantidade))).toBeNull()
    }
    expect(acoes.darItem).not.toHaveBeenCalled()
  })

  it('segurança: item recusado pelo backend aparece como texto e bloqueia', async () => {
    const usuario = userEvent.setup()
    const { acoes } = montarGive()
    for (const item of [...maliciosas('idsJogo').slice(0, 3), maliciosas('textoServidor')[1]]) {
      await usuario.clear(screen.getByLabelText('Item'))
      await usuario.type(
        screen.getByLabelText('Item'),
        item.replace(/[{[]/g, (c) => c + c),
      )
      const alerta = await screen.findByRole('alert')
      expect(alerta).toHaveTextContent('Esse item não está no catálogo do servidor.')
      expect(screen.getByRole('button', { name: 'Dar item' })).toBeDisabled()
    }
    const modal = screen.getByRole('dialog')
    expect(within(modal).queryByRole('img')).toBeNull()
    expect(modal.querySelector('script, img[src="x"]')).toBeNull()
    expect(acoes.darItem).not.toHaveBeenCalled()
  })
})

function montarKickBan(
  Modal: typeof ModalKick,
  jogador = 'Fulano1',
  extra: Partial<AcoesJogador> = {},
) {
  const acoes = criarAcoes(extra)
  const aoFechar = vi.fn()
  const aoConcluir = vi.fn()
  render(
    <ProvedorToasts>
      <Modal jogador={jogador} acoes={acoes} aoFechar={aoFechar} aoConcluir={aoConcluir} />
    </ProvedorToasts>,
  )
  return { acoes, aoFechar, aoConcluir }
}

describe('ModalKick', () => {
  it('explica com o nome do jogador e envia o motivo', async () => {
    const usuario = userEvent.setup()
    const { acoes, aoFechar, aoConcluir } = montarKickBan(ModalKick)
    expect(screen.getByRole('heading', { name: 'Expulsar Fulano1?' })).toBeInTheDocument()
    // Expulsar é temporário: o botão é laranja, não vermelho.
    expect(screen.getByRole('button', { name: 'Expulsar Fulano1' })).toHaveClass('btn-warning')
    expect(
      screen.getByText(
        'Fulano1 será desconectado do servidor agora. Ele pode entrar de novo logo em seguida.',
      ),
    ).toBeInTheDocument()
    await usuario.type(
      screen.getByLabelText('Motivo (opcional, aparece para o jogador)'),
      '  reinício em 1 minuto ',
    )
    await usuario.click(screen.getByRole('button', { name: 'Expulsar Fulano1' }))
    expect(acoes.acaoJogador).toHaveBeenCalledWith('kick', 'Fulano1', 'reinício em 1 minuto')
    await waitFor(() => expect(aoFechar).toHaveBeenCalled())
    expect(aoConcluir).toHaveBeenCalledWith('reinício em 1 minuto')
    expect(await screen.findByText('Fulano1 foi expulso.')).toBeInTheDocument()
  })

  it('sem motivo, não manda motivo', async () => {
    const usuario = userEvent.setup()
    const { acoes, aoConcluir } = montarKickBan(ModalKick)
    await usuario.type(screen.getByLabelText(/^Motivo/), '   ')
    await usuario.click(screen.getByRole('button', { name: 'Expulsar Fulano1' }))
    expect(acoes.acaoJogador).toHaveBeenCalledWith('kick', 'Fulano1', undefined)
    await waitFor(() => expect(aoConcluir).toHaveBeenCalledWith(null))
  })

  it('se o backend recusar, o modal continua aberto com o erro', async () => {
    const usuario = userEvent.setup()
    const { aoFechar, aoConcluir } = montarKickBan(ModalKick, 'Fulano1', {
      acaoJogador: vi.fn(async () => {
        throw new ErroApi('backend', 'O motivo tem caracteres não permitidos.')
      }),
    })
    await usuario.click(screen.getByRole('button', { name: 'Expulsar Fulano1' }))
    expect(await screen.findByRole('alert')).toHaveTextContent(
      'O motivo tem caracteres não permitidos.',
    )
    expect(aoFechar).not.toHaveBeenCalled()
    expect(aoConcluir).not.toHaveBeenCalled()
  })

  it('o motivo tem o mesmo limite do Rust', () => {
    montarKickBan(ModalKick)
    expect(screen.getByLabelText(/^Motivo/)).toHaveAttribute('maxLength', '200')
  })
})

describe('ModalBan', () => {
  it('explica com o nome do jogador e envia o motivo depois do CONFIRMAR', async () => {
    const usuario = userEvent.setup()
    const { acoes, aoFechar, aoConcluir } = montarKickBan(ModalBan)
    expect(screen.getByRole('heading', { name: 'Banir Fulano1?' })).toBeInTheDocument()
    expect(
      screen.getByText(
        'Fulano1 será desconectado, perde o operador, sai da whitelist e não poderá mais entrar até receber Unban na Blacklist.',
      ),
    ).toBeInTheDocument()
    await usuario.type(screen.getByLabelText('Motivo'), 'destruiu a base de outro jogador')
    await usuario.type(screen.getByLabelText(/Digite CONFIRMAR/), 'CONFIRMAR')
    await usuario.click(screen.getByRole('button', { name: 'Banir Fulano1' }))
    expect(acoes.acaoJogador).toHaveBeenCalledWith(
      'ban',
      'Fulano1',
      'destruiu a base de outro jogador',
    )
    await waitFor(() => expect(aoFechar).toHaveBeenCalled())
    expect(aoConcluir).toHaveBeenCalledWith('destruiu a base de outro jogador')
  })

  it('segurança: não chama o backend sem CONFIRMAR exato', async () => {
    const usuario = userEvent.setup()
    const { acoes } = montarKickBan(ModalBan)
    const campo = screen.getByLabelText(/Digite CONFIRMAR/)
    for (const texto of [
      '',
      'confirmar',
      'Confirmar',
      'CONFIRMAR ',
      ' CONFIRMAR',
      'CONFIRMA',
      'CONFIRMAR!',
    ]) {
      await usuario.clear(campo)
      if (texto) await usuario.type(campo, texto)
      const botao = screen.getByRole('button', { name: 'Banir Fulano1' })
      expect(botao, texto).toBeDisabled()
      await usuario.click(botao)
    }
    expect(acoes.acaoJogador).not.toHaveBeenCalled()
  })

  it('segurança: Enter no campo não confirma', async () => {
    const usuario = userEvent.setup()
    const { acoes } = montarKickBan(ModalBan)
    await usuario.type(screen.getByLabelText('Motivo'), 'grief{Enter}')
    await usuario.type(screen.getByLabelText(/Digite CONFIRMAR/), 'CONFIRMAR{Enter}')
    expect(acoes.acaoJogador).not.toHaveBeenCalled()
    expect(screen.getByRole('button', { name: 'Banir Fulano1' })).toBeEnabled()
  })

  it('segurança: nome e motivo vindos de fora aparecem como texto', async () => {
    const usuario = userEvent.setup()
    const nome = maliciosas('textoServidor')[1]
    const { acoes } = montarKickBan(ModalBan, nome)
    expect(screen.getByRole('heading', { name: `Banir ${nome}?` })).toBeInTheDocument()
    expect(document.querySelector('.modal img[src="x"]')).toBeNull()
    const motivo = maliciosas('textoServidor')[0]
    await usuario.type(
      screen.getByLabelText('Motivo'),
      motivo.replace(/[{[]/g, (c) => c + c),
    )
    await usuario.type(screen.getByLabelText(/Digite CONFIRMAR/), 'CONFIRMAR')
    await usuario.click(screen.getByRole('button', { name: `Banir ${nome}` }))
    // O texto vai como está; o Rust valida nome e motivo antes de montar o comando.
    expect(acoes.acaoJogador).toHaveBeenCalledWith('ban', nome, motivo)
    expect(document.querySelector('script')).toBeNull()
  })
})
