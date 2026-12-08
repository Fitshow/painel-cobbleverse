import { invoke } from '@tauri-apps/api/core'
import { listen } from '@tauri-apps/api/event'

import { ErroApi } from './erros'
import { criarBackendTauri } from './tauri'

vi.mock('@tauri-apps/api/core', () => ({ invoke: vi.fn() }))
vi.mock('@tauri-apps/api/event', () => ({ listen: vi.fn() }))

describe('criarBackendTauri', () => {
  const backend = criarBackendTauri()
  beforeEach(() => vi.clearAllMocks())

  it('chama cada comando com os argumentos certos', async () => {
    vi.mocked(invoke)
      .mockResolvedValueOnce({ motd: 'Oi' })
      .mockResolvedValueOnce('list')
      .mockResolvedValueOnce({ tipo: 'pronto' })
    await expect(backend.lerPropriedades('D:/Server Mine')).resolves.toEqual({ motd: 'Oi' })
    await expect(backend.validarComando('/list')).resolves.toBe('list')
    await expect(backend.interpretarLinhaLog('Done')).resolves.toEqual({ tipo: 'pronto' })
    expect(invoke).toHaveBeenNthCalledWith(1, 'ler_propriedades', { pasta: 'D:/Server Mine' })
    expect(invoke).toHaveBeenNthCalledWith(2, 'validar_comando', { comando: '/list' })
    expect(invoke).toHaveBeenNthCalledWith(3, 'interpretar_linha_log', { linha: 'Done' })
  })

  it('normaliza o erro devolvido pelo Rust', async () => {
    vi.mocked(invoke).mockRejectedValue('Pasta não encontrada')
    const erro = await backend.lerPropriedades('X').catch((e) => e)
    expect(erro).toBeInstanceOf(ErroApi)
    expect(erro).toMatchObject({ codigo: 'backend', message: 'Pasta não encontrada' })
  })

  it('repassa o payload dos eventos e devolve o cancelamento', async () => {
    const cancelar = vi.fn()
    vi.mocked(listen).mockImplementation(async (_evento, aoReceber) => {
      aoReceber({ event: 'servidor://estado', id: 1, payload: 'online' })
      return cancelar
    })
    const recebidos: string[] = []
    const fim = await backend.ouvir('servidor://estado', (estado) => recebidos.push(estado))
    expect(recebidos).toEqual(['online'])
    expect(listen).toHaveBeenCalledWith('servidor://estado', expect.any(Function))
    fim()
    expect(cancelar).toHaveBeenCalled()
  })

  it('normaliza falhas ao assinar eventos', async () => {
    vi.mocked(listen).mockRejectedValue(new Error('sem permissão de evento'))
    await expect(backend.ouvir('log://linhas', () => {})).rejects.toMatchObject({
      message: 'sem permissão de evento',
    })
  })
})
