import { invoke, isTauri } from '@tauri-apps/api/core'

import { lerPropriedades, validarComando } from './servidorApi'

vi.mock('@tauri-apps/api/core', () => ({ invoke: vi.fn(), isTauri: vi.fn() }))

describe('servidorApi', () => {
  beforeEach(() => vi.clearAllMocks())

  it('recusa ler arquivos fora do aplicativo', async () => {
    vi.mocked(isTauri).mockReturnValue(false)
    await expect(lerPropriedades('D:/Server Mine')).rejects.toThrow('aplicativo')
    expect(invoke).not.toHaveBeenCalled()
  })

  it('chama o backend para ler as propriedades', async () => {
    vi.mocked(isTauri).mockReturnValue(true)
    vi.mocked(invoke).mockResolvedValue({ motd: 'Oi' })
    await expect(lerPropriedades('D:/Server Mine')).resolves.toEqual({ motd: 'Oi' })
    expect(invoke).toHaveBeenCalledWith('ler_propriedades', { pasta: 'D:/Server Mine' })
  })

  it('recusa validar comandos fora do aplicativo', async () => {
    vi.mocked(isTauri).mockReturnValue(false)
    await expect(validarComando('list')).rejects.toThrow('aplicativo')
  })

  it('chama o backend para validar comandos', async () => {
    vi.mocked(isTauri).mockReturnValue(true)
    vi.mocked(invoke).mockResolvedValue('list')
    await expect(validarComando('/list')).resolves.toBe('list')
    expect(invoke).toHaveBeenCalledWith('validar_comando', { comando: '/list' })
  })
})
