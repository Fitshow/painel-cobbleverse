import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { MemoryRouter, Outlet, Route, Routes } from 'react-router'

import { ErroApi, obterBackend } from '@/shared/api'
import { criarBackendSimulado, type BackendSimulado } from '@/shared/api/simulado'
import { ProvedorToasts } from '@/shared/ui'

import { Pagina } from './Pagina'
import { limparPendentesReinicio } from './useConfiguracoes'

vi.mock('@/shared/api', async (original) => ({
  ...(await original<typeof import('@/shared/api')>()),
  obterBackend: vi.fn(),
}))

let backend: BackendSimulado

beforeEach(() => {
  limparPendentesReinicio()
  backend = criarBackendSimulado()
  vi.mocked(obterBackend).mockResolvedValue(backend)
})

function montar() {
  return render(
    <ProvedorToasts>
      <Pagina />
    </ProvedorToasts>,
  )
}

async function carregada() {
  montar()
  await screen.findByText('Tudo salvo.')
}

function bloco(titulo: string) {
  return screen.getByRole('heading', { name: titulo }).closest('.card') as HTMLElement
}

const salvar = () => screen.getByRole('button', { name: 'Salvar alterações' })
const descartar = () => screen.getByRole('button', { name: 'Descartar' })

describe('Página Configurações', () => {
  it('mostra o que foi lido em cada bloco', async () => {
    await carregada()
    expect(screen.getByLabelText('Dificuldade')).toHaveValue('normal')
    expect(screen.getByLabelText('Modo de jogo')).toHaveValue('survival')
    expect(screen.getByLabelText('PvP')).toHaveAttribute('aria-checked', 'true')
    expect(screen.getByLabelText('Máximo de jogadores')).toHaveValue('20')
    expect(screen.getByLabelText('Mensagem do servidor (MOTD)')).toHaveValue(
      'COBBLEVERSE dos amigos',
    )
    expect(within(bloco('Game rules')).getByText('31 regras · 16 ligadas')).toBeInTheDocument()
    expect(screen.queryByRole('switch', { name: 'Manter inventário ao morrer' })).toBeNull()
    expect(within(bloco('Memória do servidor')).getByText('PC com 16 GB.', { exact: false }))
    expect(screen.getByLabelText('Chance de captura com 7 estrelas (%)')).toHaveValue('15')
    expect(screen.getByLabelText('Cor do aviso Lendário')).toHaveValue('6')
    expect(screen.queryByLabelText('Cor do aviso Shiny')).not.toBeInTheDocument()
    // Aviso desligado: a cor fica travada até ligar.
    expect(screen.getByLabelText('Cor do aviso Ultra raro')).toHaveValue('f')
    expect(screen.getByLabelText('Cor do aviso Ultra raro')).toBeDisabled()
    expect(screen.getByLabelText('Cor do aviso Lendário')).toBeEnabled()
    expect(screen.getByLabelText('Pasta do servidor')).toHaveValue(
      'D:\\Server Cobbleverse\\servidor',
    )
    expect(salvar()).toBeDisabled()
    expect(descartar()).toBeDisabled()
  })

  it('alterado conta as mudanças; descartar volta ao lido', async () => {
    const usuario = userEvent.setup()
    await carregada()
    await usuario.selectOptions(screen.getByLabelText('Dificuldade'), 'hard')
    await usuario.click(screen.getByLabelText('PvP'))
    expect(screen.getByText('2 alterações não salvas.')).toBeInTheDocument()
    const jogadores = screen.getByLabelText('Máximo de jogadores')
    await usuario.clear(jogadores)
    await usuario.type(jogadores, '30')
    expect(screen.getByText('3 alterações não salvas.')).toBeInTheDocument()
    expect(salvar()).toBeEnabled()
    await usuario.click(descartar())
    expect(screen.getByText('Tudo salvo.')).toBeInTheDocument()
    expect(screen.getByLabelText('Dificuldade')).toHaveValue('normal')
    expect(screen.getByLabelText('Máximo de jogadores')).toHaveValue('20')
    expect(screen.getByLabelText('PvP')).toHaveAttribute('aria-checked', 'true')
  })

  it('salva só o que mudou, em cada comando, e fica limpo', async () => {
    const usuario = userEvent.setup()
    const props = vi.spyOn(backend, 'salvarPropriedades')
    const regras = vi.spyOn(backend, 'salvarGameRules')
    const config = vi.spyOn(backend, 'salvarConfig')
    const raids = vi.spyOn(backend, 'salvarRaids')
    const avisos = vi.spyOn(backend, 'salvarAvisosSpawn')
    await carregada()
    await usuario.selectOptions(screen.getByLabelText('Distância de visão'), '12')
    await usuario.click(screen.getByRole('button', { name: 'Ver e editar' }))
    const modal = screen.getByRole('dialog', { name: 'Game rules' })
    await usuario.click(within(modal).getByRole('switch', { name: 'Phantoms' }))
    const dormir = within(modal).getByLabelText('% dormindo para pular a noite')
    await usuario.clear(dormir)
    await usuario.type(dormir, '30')
    await usuario.click(within(modal).getByRole('button', { name: 'Concluir' }))
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument()
    expect(within(bloco('Game rules')).getByText(/2 alteradas/)).toBeInTheDocument()
    const raid = screen.getByLabelText('Chance de captura com 3 estrelas (%)')
    await usuario.clear(raid)
    await usuario.type(raid, '60')
    await usuario.selectOptions(screen.getByLabelText('Cor do aviso Mítico'), 'c')
    await usuario.click(screen.getByRole('switch', { name: 'Avisar Alfa' }))
    fireEvent.change(screen.getByRole('slider', { name: 'Memória máxima' }), {
      target: { value: '9' },
    })
    await usuario.click(salvar())
    expect(await screen.findByText('Configurações salvas.')).toBeInTheDocument()
    expect(props).toHaveBeenCalledWith({ 'view-distance': '12' })
    expect(regras).toHaveBeenCalledWith({ doInsomnia: true, playersSleepingPercentage: 30 })
    expect(config).toHaveBeenCalledWith(expect.objectContaining({ xmxMb: 9216, xmsMb: 4096 }))
    expect(raids).toHaveBeenCalledWith([{ estrelas: 3, porcentagem: 60 }])
    expect(avisos).toHaveBeenCalledWith([
      { id: 'mythical', ligada: true, cor: 'c' },
      { id: 'alpha', ligada: true, cor: 'e' },
    ])
    expect(screen.getByText('Tudo salvo.')).toBeInTheDocument()
    // Servidor desligado: nada fica pendente de reinício.
    expect(screen.queryByText(/alteraç(ão|ões) pendentes?\./)).not.toBeInTheDocument()
  })

  it('salvar as propriedades avisa a Topbar; salvar só as raids não', async () => {
    const usuario = userEvent.setup()
    const propriedadesMudaram = vi.fn()
    const contexto = { reiniciar: vi.fn(), propriedadesMudaram }
    render(
      <ProvedorToasts>
        <MemoryRouter>
          <Routes>
            <Route element={<Outlet context={contexto} />}>
              <Route index element={<Pagina />} />
            </Route>
          </Routes>
        </MemoryRouter>
      </ProvedorToasts>,
    )
    await screen.findByText('Tudo salvo.')
    const raid = screen.getByLabelText('Chance de captura com 7 estrelas (%)')
    await usuario.clear(raid)
    await usuario.type(raid, '20')
    await usuario.click(salvar())
    await screen.findByText('Tudo salvo.')
    expect(propriedadesMudaram).not.toHaveBeenCalled()
    const maximo = screen.getByLabelText('Máximo de jogadores')
    await usuario.clear(maximo)
    await usuario.type(maximo, '5')
    await usuario.click(salvar())
    await screen.findByText('Tudo salvo.')
    expect(propriedadesMudaram).toHaveBeenCalledTimes(1)
    expect((await backend.lerPropriedades('D:\\servidor'))['max-players']).toBe('5')
  })

  it('campos inválidos bloqueiam o salvar e mostram o erro', async () => {
    const usuario = userEvent.setup()
    const props = vi.spyOn(backend, 'salvarPropriedades')
    await carregada()
    const jogadores = screen.getByLabelText('Máximo de jogadores')
    await usuario.clear(jogadores)
    await usuario.type(jogadores, '500')
    expect(screen.getByText('Use um valor entre 1 e 100.')).toBeInTheDocument()
    const raid = screen.getByLabelText('Chance de captura com 1 estrelas (%)')
    await usuario.clear(raid)
    await usuario.type(raid, '1e9')
    expect(screen.getByText(/Chance em %: use só números\./)).toBeInTheDocument()
    const java = screen.getByLabelText('Java 21 (java.exe)')
    await usuario.clear(java)
    expect(screen.getByText('Informe o caminho.')).toBeInTheDocument()
    expect(salvar()).toBeDisabled()
    expect(screen.getByRole('button', { name: 'Testar' })).toBeDisabled()
    await usuario.click(screen.getByRole('button', { name: 'Ver e editar' }))
    const modal = screen.getByRole('dialog', { name: 'Game rules' })
    const dormir = within(modal).getByLabelText('% dormindo para pular a noite')
    await usuario.clear(dormir)
    await usuario.type(dormir, '-5')
    expect(dormir).toHaveAttribute('aria-invalid', 'true')
    expect(within(modal).getByRole('alert')).toHaveTextContent(
      'Números das game rules: use valores inteiros de 0 a 1.000.000.',
    )
    await usuario.keyboard('{Escape}')
    expect(screen.getByText('Corrija os números das game rules.')).toBeInTheDocument()
    expect(props).not.toHaveBeenCalled()
  })

  it('com o servidor ligado: faixa de pendentes e Reiniciar agora com confirmação', async () => {
    const usuario = userEvent.setup()
    await backend.iniciarServidor()
    const parar = vi.spyOn(backend, 'pararServidor')
    const iniciar = vi.spyOn(backend, 'iniciarServidor')
    await carregada()
    await usuario.click(screen.getByLabelText('PvP'))
    await usuario.selectOptions(screen.getByLabelText('Dificuldade'), 'hard')
    await usuario.click(screen.getByRole('switch', { name: 'Avisar Alfa' }))
    await usuario.click(salvar())
    const faixa = (await screen.findByText('2 alterações pendentes.')).closest('.config-pendentes')
    expect(faixa).toHaveTextContent(
      'PvP e avisos de spawn só valem depois de reiniciar o servidor.',
    )
    await usuario.click(screen.getByRole('button', { name: 'Reiniciar agora' }))
    const modal = screen.getByRole('dialog')
    await usuario.click(within(modal).getByRole('button', { name: 'Reiniciar' }))
    await waitFor(() => expect(iniciar).toHaveBeenCalled())
    expect(parar).toHaveBeenCalled()
    await waitFor(() =>
      expect(screen.queryByText('2 alterações pendentes.')).not.toBeInTheDocument(),
    )
  })

  it('a faixa continua ao voltar para a tela e some com o servidor desligado', async () => {
    const usuario = userEvent.setup()
    await backend.iniciarServidor()
    const { unmount } = montar()
    await screen.findByText('Tudo salvo.')
    await usuario.click(screen.getByRole('switch', { name: 'Avisar Alfa' }))
    await usuario.click(salvar())
    await screen.findByText('1 alteração pendente.')
    unmount()
    await carregada()
    expect(screen.getByText('1 alteração pendente.')).toBeInTheDocument()
    await act(async () => {
      await backend.pararServidor()
    })
    await waitFor(() => expect(screen.queryByText('1 alteração pendente.')).not.toBeInTheDocument())
  })

  it('erro ao salvar um grupo mantém ele pendente e avisa', async () => {
    const usuario = userEvent.setup()
    vi.spyOn(backend, 'salvarRaids').mockRejectedValue(
      new ErroApi('backend', 'Não foi possível gravar as raids.'),
    )
    await carregada()
    await usuario.selectOptions(screen.getByLabelText('Dificuldade'), 'easy')
    const raid = screen.getByLabelText('Chance de captura com 2 estrelas (%)')
    await usuario.clear(raid)
    await usuario.type(raid, '10')
    await usuario.click(salvar())
    expect(await screen.findByText('Não foi possível gravar as raids.')).toBeInTheDocument()
    expect(screen.getByText('1 alteração não salva.')).toBeInTheDocument()
  })

  it('Testar mostra se a pasta e o Java estão certos', async () => {
    const usuario = userEvent.setup()
    await carregada()
    const testar = screen.getByRole('button', { name: 'Testar' })
    await usuario.click(testar)
    expect(await screen.findByText(/Tudo certo:/)).toBeInTheDocument()
    const pasta = screen.getByLabelText('Pasta do servidor')
    await usuario.clear(pasta)
    await usuario.type(pasta, 'relativa')
    expect(screen.queryByText(/Tudo certo:/)).not.toBeInTheDocument()
    await usuario.click(testar)
    expect(await screen.findByRole('status')).not.toHaveTextContent('Tudo certo')
  })

  it('bloco que não pôde ser lido mostra o motivo; os outros funcionam', async () => {
    vi.spyOn(backend, 'listarGameRules').mockRejectedValue(
      new ErroApi('backend', 'Não achei o datapack Servidor-Regras.'),
    )
    vi.spyOn(backend, 'obterRaids').mockRejectedValue(new Error('sem raids'))
    vi.spyOn(backend, 'limitesMemoria').mockRejectedValue(new Error('x'))
    await carregada()
    expect(within(bloco('Game rules')).getByRole('alert')).toHaveTextContent(
      'Não achei o datapack Servidor-Regras.',
    )
    expect(within(bloco('Chance de captura nas Raids')).getByRole('alert')).toHaveTextContent(
      'sem raids',
    )
    expect(screen.getByLabelText('Dificuldade')).toHaveValue('normal')
    expect(within(bloco('Memória do servidor')).queryByText(/PC com/)).not.toBeInTheDocument()
  })

  it('sem configuração mostra o erro com Tentar de novo', async () => {
    const usuario = userEvent.setup()
    const obter = vi
      .spyOn(backend, 'obterConfig')
      .mockRejectedValueOnce(new ErroApi('backend', 'Configuração ilegível.'))
    montar()
    expect(await screen.findByText('Não foi possível ler as configurações')).toBeInTheDocument()
    await usuario.click(screen.getByRole('button', { name: 'Tentar de novo' }))
    expect(await screen.findByText('Tudo salvo.')).toBeInTheDocument()
    expect(obter).toHaveBeenCalledTimes(2)
  })

  it('o modal lista todas as game rules com o nome em português', async () => {
    const usuario = userEvent.setup()
    await carregada()
    await usuario.click(screen.getByRole('button', { name: 'Ver e editar' }))
    const modal = screen.getByRole('dialog', { name: 'Game rules' })
    expect(within(modal).getAllByRole('listitem')).toHaveLength(31)
    expect(
      within(modal).getByRole('switch', { name: 'Manter inventário ao morrer' }),
    ).toHaveAttribute('aria-checked', 'true')
    await usuario.click(within(modal).getByRole('switch', { name: 'Wardens' }))
    await usuario.click(within(modal).getByRole('button', { name: 'Concluir' }))
    expect(within(bloco('Game rules')).getByText('31 regras · 15 ligadas')).toBeInTheDocument()
    expect(within(bloco('Game rules')).getByText('1 alterada')).toBeInTheDocument()
    expect(within(bloco('Game rules')).getByRole('img')).toHaveAccessibleName(
      '15 de 31 regras ligadas',
    )
    expect(screen.getByText('1 alteração não salva.')).toBeInTheDocument()
  })

  it('listas vazias', async () => {
    vi.spyOn(backend, 'listarGameRules').mockResolvedValue([])
    vi.spyOn(backend, 'obterRaids').mockResolvedValue([])
    await carregada()
    expect(screen.getByText('Nenhuma game rule no datapack.')).toBeInTheDocument()
    expect(screen.getByText('Nenhuma raid configurada.')).toBeInTheDocument()
  })

  it('cada bloco explica o que controla e o MOTD conta os caracteres', async () => {
    await carregada()
    expect(
      within(bloco('Jogo')).getByText('Dificuldade, modo e combate entre jogadores.'),
    ).toHaveClass('card-descricao')
    expect(within(bloco('Jogo')).getByText('Jogadores podem se atacar.')).toBeInTheDocument()
    const motd = screen.getByLabelText('Mensagem do servidor (MOTD)')
    const tamanho = [...(motd as HTMLInputElement).value].length
    expect(screen.getByText(`${tamanho}/150`)).not.toHaveClass('perto')
    // Uma mudança só, em vez de digitar 140 letras: o teste fica rápido mesmo com a máquina cheia.
    fireEvent.change(motd, { target: { value: 'x'.repeat(140) } })
    expect(screen.getByText('140/150')).toHaveClass('perto')
  })

  it('mostra a amostra da cor de cada aviso e acompanha a troca', async () => {
    const usuario = userEvent.setup()
    await carregada()
    const linha = screen.getByRole('switch', { name: 'Avisar Mítico' }).closest('li') as HTMLElement
    const amostra = () => linha.querySelector('.config-amostra') as HTMLElement
    expect(amostra().style.background).toBe('var(--mc-cor-5)')
    await usuario.selectOptions(screen.getByLabelText('Cor do aviso Mítico'), 'c')
    expect(amostra().style.background).toBe('var(--mc-cor-c)')
    const alfa = screen.getByRole('switch', { name: 'Avisar Alfa' }).closest('li')
    expect(alfa).toHaveClass('desligado')
  })

  it('cor desconhecida vinda do arquivo não vira estilo na tela', async () => {
    const avisos = await backend.obterAvisosSpawn()
    vi.spyOn(backend, 'obterAvisosSpawn').mockResolvedValue(
      avisos.map((a) =>
        a.id === 'legendary' ? { ...a, cor: 'red) url(https://exemplo.invalido/x.png' } : a,
      ),
    )
    await carregada()
    const linha = screen
      .getByRole('switch', { name: 'Avisar Lendário' })
      .closest('li') as HTMLElement
    expect(linha.querySelector('.config-amostra')).toBeNull()
    expect(linha.innerHTML).not.toContain('url(')
  })
  it('a memória segue os limites do PC: mínimo, máximo e marcas só no meio', async () => {
    vi.spyOn(backend, 'limitesMemoria').mockResolvedValue({
      ramTotalMb: 32768,
      minimoMb: 4096,
      maximoMb: 12288,
    })
    await carregada()
    const memoria = bloco('Memória do servidor')
    const slider = within(memoria).getByRole('slider', { name: 'Memória máxima' })
    expect(slider).toHaveAttribute('min', '4')
    expect(slider).toHaveAttribute('max', '12')
    // O Xmx de 8 GB lido aparece no controle, em GB.
    expect(slider).toHaveValue('8')
    // 4 e 12 são as pontas: sobra só a marca do 8, no meio da barra.
    const marcas = memoria.querySelectorAll<HTMLElement>('.slider-marcas span')
    expect([...marcas].map((m) => m.style.left)).toEqual(['50%'])
    expect(within(memoria).getByText('PC com 32 GB.', { exact: false })).toBeInTheDocument()
  })

  it('sem os limites do PC, a memória vai de 2 a 16 GB e não fala da RAM', async () => {
    vi.spyOn(backend, 'limitesMemoria').mockRejectedValue(new ErroApi('backend', 'falhou'))
    await carregada()
    const memoria = bloco('Memória do servidor')
    const slider = within(memoria).getByRole('slider', { name: 'Memória máxima' })
    expect(slider).toHaveAttribute('min', '2')
    expect(slider).toHaveAttribute('max', '16')
    expect(memoria.querySelectorAll('.slider-marcas span')).toHaveLength(3)
    expect(within(memoria).queryByText('PC com', { exact: false })).toBeNull()
  })

  it('o estado de salvo muda de cor junto com o texto', async () => {
    const usuario = userEvent.setup()
    await carregada()
    expect(screen.getByText('Tudo salvo.')).toHaveClass('config-estado', 'config-salvo')
    expect(screen.getByText('Tudo salvo.')).not.toHaveClass('config-nao-salvo')
    await usuario.click(screen.getByLabelText('PvP'))
    const pendente = screen.getByText('1 alteração não salva.')
    expect(pendente).toHaveClass('config-estado', 'config-nao-salvo')
    expect(pendente).not.toHaveClass('config-salvo')
  })

  it('o contador do MOTD só avisa acima de 90% do limite', async () => {
    await carregada()
    const motd = screen.getByLabelText('Mensagem do servidor (MOTD)')
    fireEvent.change(motd, { target: { value: 'x'.repeat(135) } })
    expect(screen.getByText('135/150')).toHaveAttribute('class', 'config-contador')
    fireEvent.change(motd, { target: { value: 'x'.repeat(136) } })
    expect(screen.getByText('136/150')).toHaveAttribute('class', 'config-contador perto')
  })

  it('só o campo com erro fica marcado como inválido', async () => {
    const usuario = userEvent.setup()
    await carregada()
    const raid = screen.getByLabelText('Chance de captura com 1 estrelas (%)')
    const outra = screen.getByLabelText('Chance de captura com 2 estrelas (%)')
    expect(raid).not.toHaveAttribute('aria-invalid')
    await usuario.clear(raid)
    await usuario.type(raid, '1e9')
    expect(raid).toHaveAttribute('aria-invalid', 'true')
    expect(outra).not.toHaveAttribute('aria-invalid')
    await usuario.click(screen.getByRole('button', { name: 'Ver e editar' }))
    const modal = screen.getByRole('dialog', { name: 'Game rules' })
    const dormir = within(modal).getByLabelText('% dormindo para pular a noite')
    expect(dormir).not.toHaveAttribute('aria-invalid')
  })
})
