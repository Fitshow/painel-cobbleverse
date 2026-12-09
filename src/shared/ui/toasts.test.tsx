import { act, fireEvent, renderHook, screen, within } from '@testing-library/react'
import type { ReactNode } from 'react'

import { ErroApi, TAMANHO_MAXIMO_MENSAGEM } from '../api'

import { DURACAO_TOAST, MAXIMO_TOASTS, ProvedorToasts, useAcao, useToasts } from '.'

function envolver({ children }: { children: ReactNode }) {
  return <ProvedorToasts>{children}</ProvedorToasts>
}

function montar() {
  const hook = renderHook(() => useToasts(), { wrapper: envolver })
  return hook.result
}

function avisos() {
  return Array.from(
    screen.getByRole('list', { name: 'Avisos' }).querySelectorAll<HTMLElement>('.toast'),
  )
}

beforeEach(() => vi.useFakeTimers())
afterEach(() => vi.useRealTimers())

describe('Toasts', () => {
  it('mostra na região aria-live, com papel por tom', () => {
    const toasts = montar()
    act(() => {
      toasts.current.mostrar('sucesso', 'Backup concluído.')
      toasts.current.mostrar('erro', 'Servidor parado.')
    })
    expect(screen.getByRole('list', { name: 'Avisos' })).toHaveAttribute('aria-live', 'polite')
    expect(screen.getByRole('status')).toHaveTextContent('Sucesso: Backup concluído.')
    expect(screen.getByRole('alert')).toHaveTextContent('Erro: Servidor parado.')
  })

  it('some no tempo do tom', () => {
    const toasts = montar()
    act(() => {
      toasts.current.mostrar('sucesso', 'a')
      toasts.current.mostrar('aviso', 'b')
      toasts.current.mostrar('erro', 'c')
    })
    act(() => vi.advanceTimersByTime(DURACAO_TOAST.sucesso - 1))
    expect(avisos()).toHaveLength(3)
    act(() => vi.advanceTimersByTime(1))
    expect(avisos().map((t) => t.textContent)).toEqual(['Aviso: b', 'Erro: c'])
    act(() => vi.advanceTimersByTime(DURACAO_TOAST.aviso - DURACAO_TOAST.sucesso))
    expect(avisos()).toHaveLength(1)
    act(() => vi.advanceTimersByTime(DURACAO_TOAST.erro - DURACAO_TOAST.aviso))
    expect(avisos()).toHaveLength(0)
  })

  it('vários empilham e o mais antigo sai acima do limite', () => {
    const toasts = montar()
    act(() => {
      for (let i = 1; i <= MAXIMO_TOASTS + 2; i++) toasts.current.mostrar('sucesso', `n${i}`)
    })
    expect(avisos()).toHaveLength(MAXIMO_TOASTS)
    expect(avisos()[0]).toHaveTextContent('n3')
    expect(avisos()[MAXIMO_TOASTS - 1]).toHaveTextContent(`n${MAXIMO_TOASTS + 2}`)
  })

  it('fecha pelo botão e por código', () => {
    const toasts = montar()
    let id = 0
    act(() => {
      toasts.current.mostrar('aviso', 'primeiro')
      id = toasts.current.mostrar('aviso', 'segundo')
    })
    fireEvent.click(within(avisos()[0]).getByRole('button', { name: 'Fechar aviso' }))
    expect(avisos().map((t) => t.textContent)).toEqual(['Aviso: segundo'])
    act(() => toasts.current.fechar(id))
    expect(avisos()).toHaveLength(0)
  })

  it('pausa com o mouse ou o foco em cima e recomeça ao sair', () => {
    const toasts = montar()
    act(() => {
      toasts.current.mostrar('sucesso', 'fica')
    })
    const item = avisos()[0]
    fireEvent.mouseEnter(item)
    act(() => vi.advanceTimersByTime(DURACAO_TOAST.sucesso * 3))
    expect(avisos()).toHaveLength(1)
    fireEvent.mouseLeave(item)
    fireEvent.focus(within(item).getByRole('button'))
    act(() => vi.advanceTimersByTime(DURACAO_TOAST.sucesso * 3))
    expect(avisos()).toHaveLength(1)
    fireEvent.blur(within(item).getByRole('button'))
    act(() => vi.advanceTimersByTime(DURACAO_TOAST.sucesso))
    expect(avisos()).toHaveLength(0)
  })

  it('segurança: mensagem como texto, sem controles e cortada no tamanho máximo', () => {
    const toasts = montar()
    act(() => {
      toasts.current.mostrar('erro', `<img src=x onerror="alert(1)">\u0007${'a'.repeat(1000)}`)
    })
    const item = avisos()[0]
    expect(item.querySelector('img')).toBeNull()
    const texto = item.querySelector('.toast-mensagem')?.lastChild?.textContent ?? ''
    expect(texto.startsWith('<img src=x')).toBe(true)
    expect(texto).not.toContain('\u0007')
    expect(texto.length).toBe(TAMANHO_MAXIMO_MENSAGEM)
    expect(texto.endsWith('…')).toBe(true)
  })

  it('mensagem vazia vira um texto padrão', () => {
    const toasts = montar()
    act(() => {
      toasts.current.mostrar('sucesso', '   ')
    })
    expect(avisos()[0]).toHaveTextContent('Pronto.')
  })

  it('useToasts fora do provedor explica o erro', () => {
    vi.spyOn(console, 'error').mockImplementation(() => {})
    expect(() => renderHook(() => useToasts())).toThrow(
      'useToasts precisa estar dentro de <ProvedorToasts>.',
    )
  })
})

function promessaControlada<T>() {
  let resolver!: (v: T) => void
  let rejeitar!: (e: unknown) => void
  const promessa = new Promise<T>((ok, falha) => {
    resolver = ok
    rejeitar = falha
  })
  return { promessa, resolver, rejeitar }
}

describe('useAcao', () => {
  it('controla o carregando e mostra o sucesso', async () => {
    const { promessa, resolver } = promessaControlada<number>()
    const executar = vi.fn<(nome: string) => Promise<number>>(() => promessa)
    const { result } = renderHook(
      () => useAcao({ executar, sucesso: (n, nome) => `${nome} expulso (${n}).` }),
      { wrapper: envolver },
    )
    let fim!: Promise<unknown>
    act(() => {
      fim = result.current.rodar('ash')
    })
    expect(result.current.carregando).toBe(true)
    expect(executar).toHaveBeenCalledWith('ash')
    await act(async () => {
      resolver(1)
      await fim
    })
    expect(result.current.carregando).toBe(false)
    await expect(fim).resolves.toEqual({ ok: true, valor: 1 })
    expect(screen.getByRole('status')).toHaveTextContent('ash expulso (1).')
  })

  it('aceita texto fixo ou nenhum toast de sucesso', async () => {
    const { result, rerender } = renderHook(
      ({ sucesso }: { sucesso: string | null }) => useAcao({ executar: async () => 'ok', sucesso }),
      { wrapper: envolver, initialProps: { sucesso: 'Salvo.' as string | null } },
    )
    await act(() => result.current.rodar())
    expect(screen.getByRole('status')).toHaveTextContent('Salvo.')
    act(() => vi.advanceTimersByTime(DURACAO_TOAST.sucesso))
    rerender({ sucesso: null })
    await act(() => result.current.rodar())
    expect(screen.queryByRole('status')).toBeNull()
  })

  it('mostra o erro do backend em português e devolve o erro tratado', async () => {
    const { result } = renderHook(
      () =>
        useAcao({
          executar: () => Promise.reject('O servidor está desligado.'),
          sucesso: 'Banido.',
          falha: 'Não foi possível banir',
        }),
      { wrapper: envolver },
    )
    let resultado: unknown
    await act(async () => {
      resultado = await result.current.rodar()
    })
    expect(resultado).toEqual({ ok: false, erro: expect.any(ErroApi) })
    expect(result.current.erro?.message).toBe('O servidor está desligado.')
    expect(screen.getByRole('alert')).toHaveTextContent(
      'Não foi possível banir: O servidor está desligado.',
    )
  })

  it('não mostra pilha nem detalhes de erros sem mensagem', async () => {
    const { result } = renderHook(
      () => useAcao({ executar: () => Promise.reject({ stack: 'at x.rs:1' }), sucesso: null }),
      {
        wrapper: envolver,
      },
    )
    await act(() => result.current.rodar())
    expect(screen.getByRole('alert')).toHaveTextContent('Algo deu errado. Tente de novo.')
    expect(screen.getByRole('alert')).not.toHaveTextContent('x.rs')
  })

  it('evita chamadas em paralelo', async () => {
    const { promessa, resolver } = promessaControlada<void>()
    const executar = vi.fn(() => promessa)
    const { result } = renderHook(() => useAcao({ executar, sucesso: null }), { wrapper: envolver })
    let primeira!: Promise<unknown>
    let segunda!: Promise<unknown>
    act(() => {
      primeira = result.current.rodar()
      segunda = result.current.rodar()
    })
    await expect(segunda).resolves.toEqual({ ok: false, erro: null })
    expect(executar).toHaveBeenCalledTimes(1)
    await act(async () => {
      resolver()
      await primeira
    })
    await act(() => result.current.rodar())
    expect(executar).toHaveBeenCalledTimes(1 + 0 + 1)
  })
})
