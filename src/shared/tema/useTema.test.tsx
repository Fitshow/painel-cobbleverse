import { act, renderHook } from '@testing-library/react'

import {
  aplicarTemaSalvo,
  CHAVE_TEMA,
  definirTema,
  reiniciarTemaParaTestes,
  validarTema,
  type Tema,
} from './tema'
import { useTema } from './useTema'

const html = document.documentElement

beforeEach(() => {
  localStorage.clear()
  reiniciarTemaParaTestes()
  delete html.dataset.theme
  vi.restoreAllMocks()
})

describe('useTema', () => {
  it('começa no escuro quando não há preferência salva', () => {
    aplicarTemaSalvo()
    const { result } = renderHook(() => useTema())
    expect(result.current.tema).toBe('dark')
    expect(html.dataset.theme).toBe('dark')
  })

  it('lê a preferência salva', () => {
    localStorage.setItem(CHAVE_TEMA, 'light')
    aplicarTemaSalvo()
    const { result } = renderHook(() => useTema())
    expect(result.current.tema).toBe('light')
    expect(html.dataset.theme).toBe('light')
  })

  it('alterna, aplica no <html>, guarda a escolha e atualiza todos os componentes', () => {
    const a = renderHook(() => useTema())
    const b = renderHook(() => useTema())
    act(() => a.result.current.alternar())
    expect(a.result.current.tema).toBe('light')
    expect(b.result.current.tema).toBe('light')
    expect(html.dataset.theme).toBe('light')
    expect(localStorage.getItem(CHAVE_TEMA)).toBe('light')
    act(() => b.result.current.alternar())
    expect(a.result.current.tema).toBe('dark')
  })

  it('define um tema específico', () => {
    const { result } = renderHook(() => useTema())
    act(() => result.current.definir('light'))
    expect(result.current.tema).toBe('light')
  })

  it('a escolha volta ao reabrir', () => {
    definirTema('light')
    reiniciarTemaParaTestes() // simula fechar e abrir o app
    expect(renderHook(() => useTema()).result.current.tema).toBe('light')
  })

  it('para de ouvir quando o componente sai da tela', () => {
    const { result, unmount } = renderHook(() => useTema())
    unmount()
    act(() => definirTema('light'))
    expect(result.current.tema).toBe('dark')
  })
})

describe('segurança da preferência', () => {
  it.each(['purple', 'DARK', '', ' light', '<script>alert(1)</script>', 'dark; color: red'])(
    'valor salvo inválido %j volta ao padrão',
    (valor) => {
      localStorage.setItem(CHAVE_TEMA, valor)
      expect(renderHook(() => useTema()).result.current.tema).toBe('dark')
    },
  )

  it('valida valores fora do tipo em tempo de execução', () => {
    expect(validarTema(undefined)).toBe('dark')
    expect(validarTema(1)).toBe('dark')
    act(() => definirTema('<img>' as Tema))
    expect(html.dataset.theme).toBe('dark')
  })

  it('não quebra se o armazenamento falhar ao ler', () => {
    vi.spyOn(Storage.prototype, 'getItem').mockImplementation(() => {
      throw new Error('SecurityError')
    })
    expect(renderHook(() => useTema()).result.current.tema).toBe('dark')
  })

  it('troca o tema mesmo se o armazenamento falhar ao gravar', () => {
    vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => {
      throw new Error('QuotaExceededError')
    })
    const { result } = renderHook(() => useTema())
    act(() => result.current.alternar())
    expect(result.current.tema).toBe('light')
    expect(html.dataset.theme).toBe('light')
  })
})
