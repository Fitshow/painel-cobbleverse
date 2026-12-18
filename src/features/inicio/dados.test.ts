import type { ResumoInicio, TarefaNaTela } from '@/shared/api'

import {
  daquiA,
  linhaVersoes,
  MAXIMO_PADRAO,
  montarDados,
  proximosAgendamentos,
  type FontesInicio,
} from './dados'

const GB = 1024 ** 3

const resumo: ResumoInicio = {
  versoes: { cobbleverse: '1.6.2', minecraft: '1.21.1', fabric: '0.16.10' },
  java: 21,
  memoriaUsadaBytes: 6 * GB,
  memoriaMaximaBytes: 8 * GB,
  discoLivreBytes: 400 * GB,
  discoTotalBytes: 900 * GB,
  backupsBytes: 30 * GB,
  ultimoBackup: { nome: 'a.zip', quando: '2026-12-10T21:00:00', bytes: 2 * GB, origem: 'manual' },
}

function tarefa(id: number, nome: string, proxima: string | null, ativa = true): TarefaNaTela {
  return {
    id,
    nome,
    tipo: 'backup',
    hora: 6,
    minuto: 0,
    dias: { modo: 'todos' },
    ativa,
    proxima,
  } as TarefaNaTela
}

const agora = new Date(2026, 11, 18, 10, 0)

function fontes(f: Partial<FontesInicio> = {}): FontesInicio {
  return {
    estado: 'online',
    resumo,
    online: {
      jogadores: [
        { nome: 'Fulano1', sessaoMin: 5, dimensao: null, bioma: null, time: null, pingMs: null },
      ],
      maximo: 5,
      picoHoje: 2,
    },
    metricas: { instante: 0, tps: 19.9, mspt: 12, memoriaBytes: 7 * GB, cpu: 30 },
    tarefas: [],
    historico: [],
    maximoPropriedades: null,
    ...f,
  }
}

describe('dados da tela Início', () => {
  it('linha das versões pula o que não foi achado', () => {
    expect(linhaVersoes(resumo)).toBe(
      'Servidor COBBLEVERSE 1.6.2 · Minecraft 1.21.1 · Fabric 0.16.10 · Java 21',
    )
    expect(
      linhaVersoes({
        ...resumo,
        java: null,
        versoes: { cobbleverse: null, minecraft: '1.21.1', fabric: null },
      }),
    ).toBe('Servidor COBBLEVERSE · Minecraft 1.21.1')
  })

  it('online: jogadores, métricas, memória da última coleta e o último backup', () => {
    const d = montarDados(fontes(), agora)
    expect(d.jogadores.map((j) => j.nome)).toEqual(['Fulano1'])
    expect(d.maximoJogadores).toBe(5)
    expect(d.picoHoje).toBe(2)
    expect([d.tps, d.msptMs]).toEqual([19.9, 12])
    expect(d.memoria).toEqual({ usadaBytes: 7 * GB, maximaBytes: 8 * GB })
    expect(d.disco).toEqual({ livreBytes: 400 * GB, backupsBytes: 30 * GB })
    expect(d.ultimoBackup).toEqual({
      quando: '2026-12-10T21:00:00',
      origem: 'manual',
      tamanhoBytes: 2 * GB,
    })
  })

  it('sem coleta de métricas, a memória vem do resumo', () => {
    expect(montarDados(fontes({ metricas: null }), agora).memoria?.usadaBytes).toBe(6 * GB)
  })

  it('desligado: sem jogadores, TPS, MSPT nem memória', () => {
    const d = montarDados(fontes({ estado: 'desligado' }), agora)
    expect(d).toMatchObject({ jogadores: [], tps: null, msptMs: null, memoria: null })
    expect(d.disco).not.toBeNull()
  })

  it('o máximo vem do list, depois do server.properties, depois do padrão', () => {
    const semList = (maximoPropriedades: number | null) =>
      montarDados(
        fontes({ online: { jogadores: [], maximo: null, picoHoje: 0 }, maximoPropriedades }),
        agora,
      ).maximoJogadores
    expect(semList(12)).toBe(12)
    expect(semList(null)).toBe(MAXIMO_PADRAO)
  })

  it('sem disco, sem backup e sem memória máxima', () => {
    const d = montarDados(
      fontes({
        resumo: { ...resumo, discoLivreBytes: null, ultimoBackup: null, memoriaMaximaBytes: 0 },
      }),
      agora,
    )
    expect(d).toMatchObject({ disco: null, ultimoBackup: null, memoria: null })
  })

  it('histórico limitado a 8 ações', () => {
    const acao = { quando: '', acao: 'x', nivel: 'O', resultado: 'sucesso', detalhe: null } as const
    expect(montarDados(fontes({ historico: Array(12).fill(acao) }), agora).historico).toHaveLength(
      8,
    )
  })

  it('agendamentos: só ativos com próxima válida, do mais próximo, no máximo 3', () => {
    const lista = proximosAgendamentos(
      [
        tarefa(1, 'Reinício', '2026-12-19T06:00'),
        tarefa(2, 'Backup', '2026-12-18T11:12'),
        tarefa(3, 'Pausada', '2026-12-18T10:30', false),
        tarefa(4, 'Sem próxima', null),
        tarefa(5, 'Data estranha', '<script>'),
        tarefa(6, 'Aviso', '2026-12-18T10:05'),
        tarefa(7, 'Outro', '2026-12-20T06:00'),
      ],
      agora,
    )
    expect(lista).toEqual([
      { nome: 'Aviso', daquiA: 'em 5 min' },
      { nome: 'Backup', daquiA: 'em 1 h 12 min' },
      { nome: 'Reinício', daquiA: 'em 20 h 0 min' },
    ])
  })

  it('daqui a: no passado ou agora vira "agora"', () => {
    expect(daquiA(new Date(2026, 11, 18, 9, 59), agora)).toBe('agora')
    expect(daquiA(agora, agora)).toBe('agora')
    expect(daquiA(new Date(2026, 11, 18, 10, 0, 30), agora)).toBe('em 1 min')
  })
})
