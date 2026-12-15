import { maliciosas } from '@/test/maliciosas'

import { ErroApi } from '../erros'
import type { Tarefa } from '../tipos'
import { criarBackendSimulado } from '.'
import {
  criarAgendaSimulada,
  MAXIMO_TAREFAS,
  proximaExecucao,
  TENTATIVAS_MAXIMO,
  TENTATIVAS_MINIMO,
} from './agenda'

const tarefa = (extra: Partial<Tarefa> = {}): Tarefa =>
  ({
    id: 0,
    nome: 'Reinício diário',
    tipo: 'reiniciar',
    hora: 6,
    minuto: 0,
    dias: { modo: 'todos' },
    avisar: true,
    pularComJogadores: false,
    ativa: true,
    ...extra,
  }) as Tarefa

// 14/12/2026 é segunda-feira.
const segunda = (h: number, m = 0) => new Date(2026, 11, 14, h, m)

describe('próxima execução (simulado, mesmas regras do Rust)', () => {
  it('todo dia, virada do dia e do ano', () => {
    expect(proximaExecucao(tarefa(), segunda(5, 59))).toBe('2026-12-14T06:00')
    expect(proximaExecucao(tarefa(), segunda(6))).toBe('2026-12-15T06:00')
    expect(proximaExecucao(tarefa(), new Date(2026, 11, 31, 7))).toBe('2027-01-01T06:00')
  })

  it('dias úteis, fim de semana e dias escolhidos', () => {
    const sexta = new Date(2026, 11, 18, 7)
    expect(proximaExecucao(tarefa({ dias: { modo: 'uteis' } }), sexta)).toBe('2026-12-21T06:00')
    expect(proximaExecucao(tarefa({ dias: { modo: 'fimDeSemana' } }), segunda(12))).toBe(
      '2026-12-19T06:00',
    )
    expect(
      proximaExecucao(tarefa({ dias: { modo: 'escolhidos', dias: [0, 3] } }), segunda(12)),
    ).toBe('2026-12-16T06:00')
    expect(proximaExecucao(tarefa({ dias: { modo: 'escolhidos', dias: [] } }), segunda(12))).toBe(
      null,
    )
  })
})

describe('agenda no modo simulado', () => {
  const normalizar = (c: string) => c.trim()

  it('cria, numera, pausa, lista e apaga', async () => {
    const agenda = criarAgendaSimulada(normalizar, () => segunda(5))
    const nova = await agenda.salvarTarefa(tarefa({ nome: '  Reinício  ' }))
    expect(nova).toMatchObject({ id: 1, nome: 'Reinício', proxima: '2026-12-14T06:00' })
    const outra = await agenda.salvarTarefa(tarefa({ tipo: 'backup' } as Partial<Tarefa>))
    expect(outra.id).toBe(2)
    const pausada = await agenda.salvarTarefa({ ...nova, ativa: false })
    expect(pausada.proxima).toBeNull()
    expect((await agenda.listarTarefas()).map((t) => t.id)).toEqual([1, 2])
    await agenda.apagarTarefa(1)
    await expect(agenda.apagarTarefa(1)).rejects.toBeInstanceOf(ErroApi)
    await expect(agenda.salvarTarefa({ ...nova, id: 99 })).rejects.toBeInstanceOf(ErroApi)
    expect(await agenda.execucoesAgenda(1)).toHaveLength(1)
  })

  it('ordena e tira repetidos dos dias escolhidos', async () => {
    const agenda = criarAgendaSimulada(normalizar, () => segunda(5))
    const t = await agenda.salvarTarefa(tarefa({ dias: { modo: 'escolhidos', dias: [6, 0, 6] } }))
    expect(t.dias).toEqual({ modo: 'escolhidos', dias: [0, 6] })
  })

  it('recusa valores inválidos', async () => {
    const agenda = criarAgendaSimulada(normalizar)
    for (const ruim of [
      tarefa({ hora: 24 }),
      tarefa({ minuto: -1 }),
      tarefa({ hora: 1.5 }),
      tarefa({ nome: '' }),
      tarefa({ nome: 'x'.repeat(41) }),
      tarefa({ dias: { modo: 'escolhidos', dias: [7] } }),
      tarefa({ dias: { modo: 'qualquer' } as never }),
      tarefa({ tipo: 'apagarMundo' } as never),
    ]) {
      await expect(agenda.salvarTarefa(ruim)).rejects.toBeInstanceOf(ErroApi)
    }
  })

  it('limite de tarefas', async () => {
    const agenda = criarAgendaSimulada(normalizar)
    for (let i = 0; i < MAXIMO_TAREFAS; i++) await agenda.salvarTarefa(tarefa())
    await expect(agenda.salvarTarefa(tarefa())).rejects.toThrow(/no máximo/)
  })

  it('segurança: comando passa pela normalização e mensagem sem caracteres de controle', async () => {
    const backend = criarBackendSimulado()
    for (const comando of maliciosas('comandos')) {
      await expect(
        backend.salvarTarefa(tarefa({ tipo: 'comando', comando } as Partial<Tarefa>)),
      ).rejects.toBeInstanceOf(ErroApi)
    }
    for (const texto of ['oi\nop Intruso', 'a\u0007', '§kx', '‮abc']) {
      await expect(
        backend.salvarTarefa(tarefa({ tipo: 'mensagem', texto } as Partial<Tarefa>)),
      ).rejects.toBeInstanceOf(ErroApi)
    }
    const ok = await backend.salvarTarefa(
      tarefa({ tipo: 'comando', comando: ' /chunky start ' } as Partial<Tarefa>),
    )
    expect(ok).toMatchObject({ tipo: 'comando', comando: 'chunky start' })
  })
})

describe('o que fazer quando o servidor trava (simulado)', () => {
  const normalizar = (c: string) => c.trim()

  it('começa ligado com 3 por hora e guarda a escolha', async () => {
    const agenda = criarAgendaSimulada(normalizar)
    await expect(agenda.obterConfigVigia()).resolves.toEqual({ reiniciar: true, maximoPorHora: 3 })
    const nova = { reiniciar: false, maximoPorHora: TENTATIVAS_MAXIMO }
    await expect(agenda.salvarConfigVigia(nova)).resolves.toEqual(nova)
    await expect(agenda.obterConfigVigia()).resolves.toEqual(nova)
  })

  it('segurança: recusa máximo fora da faixa ou campos estranhos', async () => {
    const agenda = criarAgendaSimulada(normalizar)
    for (const maximoPorHora of [TENTATIVAS_MINIMO - 1, TENTATIVAS_MAXIMO + 1, 2.5, NaN]) {
      await expect(agenda.salvarConfigVigia({ reiniciar: true, maximoPorHora })).rejects.toThrow(
        'de 1 a 10',
      )
    }
    await expect(
      agenda.salvarConfigVigia({ reiniciar: 'sim', maximoPorHora: 3 } as never),
    ).rejects.toBeInstanceOf(ErroApi)
    await expect(agenda.obterConfigVigia()).resolves.toEqual({ reiniciar: true, maximoPorHora: 3 })
  })
})
