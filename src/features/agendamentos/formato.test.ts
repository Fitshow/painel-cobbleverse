import type { ExecucaoTarefa, Tarefa } from '@/shared/api'
import { maliciosas } from '@/test/maliciosas'

import {
  caractereProibido,
  descreverMomento,
  descreverQuando,
  descreverRegras,
  descreverResultado,
  descreverTipo,
  formularioVazio,
  MAXIMO_COMANDO,
  MAXIMO_MENSAGEM,
  MAXIMO_NOME,
  paraFormulario,
  validarFormulario,
  type FormTarefa,
} from './formato'

function tarefa(parcial: Partial<Tarefa> = {}): Tarefa {
  return {
    id: 1,
    nome: 'Reinício diário',
    tipo: 'reiniciar',
    hora: 6,
    minuto: 0,
    dias: { modo: 'todos' },
    avisar: true,
    pularComJogadores: false,
    ativa: true,
    ...parcial,
  } as Tarefa
}

function form(parcial: Partial<FormTarefa> = {}): FormTarefa {
  return { ...formularioVazio(), nome: 'Reinício diário', ...parcial }
}

describe('descrições da tabela', () => {
  it('tipo, com o comando quando houver', () => {
    expect(descreverTipo(tarefa())).toBe('Reiniciar servidor')
    expect(descreverTipo(tarefa({ tipo: 'backup' }))).toBe('Backup')
    expect(descreverTipo(tarefa({ tipo: 'mensagem', texto: 'oi' }))).toBe('Mensagem no chat')
    expect(descreverTipo(tarefa({ tipo: 'comando', comando: 'chunky start' }))).toBe(
      'Comando: chunky start',
    )
  })

  it('quando: dias e horário', () => {
    expect(descreverQuando(tarefa())).toBe('Todo dia, 06:00')
    expect(descreverQuando(tarefa({ dias: { modo: 'uteis' }, hora: 21, minuto: 5 }))).toBe(
      'Dias úteis, 21:05',
    )
    expect(descreverQuando(tarefa({ dias: { modo: 'fimDeSemana' } }))).toBe('Fins de semana, 06:00')
    expect(descreverQuando(tarefa({ dias: { modo: 'escolhidos', dias: [0, 6] } }))).toBe(
      'Dom, Sáb, 06:00',
    )
  })

  it('próxima: hoje, amanhã, ontem, dia da semana ou data', () => {
    const agora = new Date(2026, 11, 14, 10, 0) // segunda
    expect(descreverMomento('2026-12-14T21:00', agora)).toBe('Hoje, 21:00')
    expect(descreverMomento('2026-12-15T06:00', agora)).toBe('Amanhã, 06:00')
    expect(descreverMomento('2026-12-13T06:00', agora)).toBe('Ontem, 06:00')
    expect(descreverMomento('2026-12-19T20:00', agora)).toBe('Sáb, 20:00')
    expect(descreverMomento('2026-12-25T06:00', agora)).toBe('25/12, 06:00')
    expect(descreverMomento('2026-12-01T06:00', agora)).toBe('01/12, 06:00')
    expect(descreverMomento(null, agora)).toBe('—')
    expect(descreverMomento('amanhã', agora)).toBe('—')
  })

  it('regras e resultado', () => {
    expect(descreverRegras(tarefa())).toBe('Avisa 5 e 1 min antes')
    expect(descreverRegras(tarefa({ avisar: false, pularComJogadores: true }))).toBe(
      'Pula com jogadores online',
    )
    expect(descreverRegras(tarefa({ avisar: false }))).toBe('—')
    expect(descreverRegras(tarefa({ tipo: 'mensagem', texto: 'Raid em 30 min!' }))).toBe(
      'Avisa 5 e 1 min antes · say Raid em 30 min!',
    )
    const execucao: ExecucaoTarefa = {
      quando: '2026-12-14T03:00',
      tarefa: 1,
      nome: 'Backup',
      resultado: 'pulada',
      detalhe: 'jogadores online',
    }
    expect(descreverResultado(execucao)).toBe('Pulada · jogadores online')
    expect(descreverResultado({ ...execucao, resultado: 'concluida', detalhe: '' })).toBe(
      'Concluída',
    )
  })
})

describe('formulário', () => {
  it('ida e volta de cada tipo', () => {
    const exemplos: Tarefa[] = [
      tarefa(),
      tarefa({ tipo: 'backup', dias: { modo: 'escolhidos', dias: [1, 3] }, hora: 3, minuto: 30 }),
      tarefa({ tipo: 'mensagem', texto: 'Raid em 30 min!', avisar: false }),
      tarefa({ tipo: 'comando', comando: 'chunky start', ativa: false, pularComJogadores: true }),
    ]
    for (const t of exemplos) {
      const { erros, tarefa: volta } = validarFormulario(paraFormulario(t))
      expect(erros).toEqual({})
      expect(volta).toEqual(t)
    }
  })

  it('nova tarefa começa com reinício às 06:00 todo dia, avisando', () => {
    expect(formularioVazio()).toMatchObject({
      id: 0,
      tipo: 'reiniciar',
      horario: '06:00',
      modoDias: 'todos',
      avisar: true,
      ativa: true,
    })
  })

  it('limpa espaços, ordena e tira dias repetidos', () => {
    const { tarefa: t } = validarFormulario(
      form({ nome: '  Backup  ', modoDias: 'escolhidos', diasEscolhidos: [5, 1, 5] }),
    )
    expect(t).toMatchObject({ nome: 'Backup', dias: { modo: 'escolhidos', dias: [1, 5] } })
  })

  it('aponta cada campo inválido', () => {
    const { erros, tarefa: t } = validarFormulario(
      form({ nome: ' ', horario: '25:00', modoDias: 'escolhidos', diasEscolhidos: [] }),
    )
    expect(t).toBeNull()
    expect(erros).toEqual({
      nome: 'Escreva o texto.',
      horario: 'Use um horário entre 00:00 e 23:59.',
      dias: 'Escolha pelo menos um dia.',
    })
    expect(validarFormulario(form({ horario: '' })).erros.horario).toBeDefined()
    expect(validarFormulario(form({ horario: '06:60' })).erros.horario).toBeDefined()
    expect(validarFormulario(form({ nome: 'a'.repeat(MAXIMO_NOME + 1) })).erros.nome).toBe(
      `Use até ${MAXIMO_NOME} caracteres.`,
    )
    expect(validarFormulario(form({ nome: 'a'.repeat(MAXIMO_NOME) })).erros.nome).toBeUndefined()
  })

  it('mensagem e comando obrigatórios e com limite', () => {
    expect(validarFormulario(form({ tipo: 'mensagem' })).erros.texto).toBe('Escreva o texto.')
    expect(
      validarFormulario(form({ tipo: 'mensagem', texto: 'a'.repeat(MAXIMO_MENSAGEM + 1) })).erros
        .texto,
    ).toBe(`Use até ${MAXIMO_MENSAGEM} caracteres.`)
    expect(validarFormulario(form({ tipo: 'comando', comando: '  ' })).erros.comando).toBe(
      'Escreva o comando.',
    )
    expect(
      validarFormulario(form({ tipo: 'comando', comando: 'a'.repeat(MAXIMO_COMANDO + 1) })).erros
        .comando,
    ).toBe(`Use até ${MAXIMO_COMANDO} caracteres.`)
    // O texto e o comando de outro tipo não atrapalham.
    expect(validarFormulario(form({ texto: '\n', comando: '' })).erros).toEqual({})
  })

  it('segurança: nome e mensagem recusam quebras de linha, cores e caracteres invisíveis', () => {
    const perigosos = maliciosas('textoServidor').filter((t) =>
      [...t.trim()].some(caractereProibido),
    )
    expect(perigosos.length).toBeGreaterThan(0)
    for (const texto of perigosos) {
      expect(validarFormulario(form({ nome: texto })).tarefa, texto).toBeNull()
      expect(validarFormulario(form({ tipo: 'mensagem', texto })).tarefa, texto).toBeNull()
    }
    for (const c of ['\n', '\u0007', '§', '​', '‮', '﻿']) {
      expect(caractereProibido(c), JSON.stringify(c)).toBe(true)
    }
    expect(caractereProibido('é')).toBe(false)
  })
})
