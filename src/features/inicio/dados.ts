import type {
  Acao,
  EstadoServidor,
  PontoMetricas,
  ResumoInicio,
  ResumoOnline,
  TarefaNaTela,
} from '@/shared/api'

import { formatarSessao } from './filtros'
import type { DadosInicio } from './tipos'

/** Máximo de jogadores do Minecraft quando nem o `list` nem o `server.properties` dizem outro. */
export const MAXIMO_PADRAO = 20

/** Quantos agendamentos e ações a tela mostra. */
export const AGENDAMENTOS_NA_TELA = 3
export const ACOES_NA_TELA = 8

/** O que o backend devolveu para a tela Início. */
export interface FontesInicio {
  estado: EstadoServidor
  resumo: ResumoInicio
  online: ResumoOnline
  metricas: PontoMetricas | null
  tarefas: TarefaNaTela[]
  historico: Acao[]
  /** `max-players` do `server.properties`, se lido. */
  maximoPropriedades: number | null
}

/** "Servidor COBBLEVERSE 1.6.2 · Minecraft 1.21.1 · Fabric 0.16.10 · Java 21", sem o que faltar. */
export function linhaVersoes(resumo: ResumoInicio): string {
  const { cobbleverse, minecraft, fabric } = resumo.versoes
  return [
    cobbleverse ? `Servidor COBBLEVERSE ${cobbleverse}` : 'Servidor COBBLEVERSE',
    minecraft && `Minecraft ${minecraft}`,
    fabric && `Fabric ${fabric}`,
    resumo.java !== null && `Java ${resumo.java}`,
  ]
    .filter(Boolean)
    .join(' · ')
}

/** `AAAA-MM-DDTHH:MM` local (como o agendador devolve), sem fuso. */
function lerLocal(iso: string): Date | null {
  const m = /^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2})$/.exec(iso)
  if (!m) return null
  const [ano, mes, dia, hora, minuto] = m.slice(1).map(Number)
  return new Date(ano, mes - 1, dia, hora, minuto)
}

/** "em 1 h 12 min", "em 5 min" ou "agora". */
export function daquiA(quando: Date, agora: Date): string {
  const minutos = Math.ceil((quando.getTime() - agora.getTime()) / 60_000)
  return minutos <= 0 ? 'agora' : `em ${formatarSessao(minutos)}`
}

/** Próximas tarefas ativas, da mais próxima para a mais distante. */
export function proximosAgendamentos(
  tarefas: readonly TarefaNaTela[],
  agora: Date,
): DadosInicio['agendamentos'] {
  return tarefas
    .flatMap((t) => {
      const quando = t.ativa && t.proxima ? lerLocal(t.proxima) : null
      return quando ? [{ nome: t.nome, quando }] : []
    })
    .sort((a, b) => a.quando.getTime() - b.quando.getTime())
    .slice(0, AGENDAMENTOS_NA_TELA)
    .map((t) => ({ nome: t.nome, daquiA: daquiA(t.quando, agora) }))
}

/** Junta as respostas do backend no formato da tela. */
export function montarDados(f: FontesInicio, agora: Date): DadosInicio {
  const ligado = f.estado === 'online'
  const usada = ligado ? (f.metricas?.memoriaBytes ?? f.resumo.memoriaUsadaBytes) : null
  const ultimo = f.resumo.ultimoBackup
  return {
    estado: f.estado,
    versoes: linhaVersoes(f.resumo),
    jogadores: ligado ? f.online.jogadores : [],
    maximoJogadores: f.online.maximo ?? f.maximoPropriedades ?? MAXIMO_PADRAO,
    picoHoje: f.online.picoHoje,
    tps: ligado ? (f.metricas?.tps ?? null) : null,
    msptMs: ligado ? (f.metricas?.mspt ?? null) : null,
    memoria:
      usada === null || f.resumo.memoriaMaximaBytes <= 0
        ? null
        : { usadaBytes: usada, maximaBytes: f.resumo.memoriaMaximaBytes },
    disco:
      f.resumo.discoLivreBytes === null
        ? null
        : { livreBytes: f.resumo.discoLivreBytes, backupsBytes: f.resumo.backupsBytes },
    ultimoBackup: ultimo && {
      quando: ultimo.quando,
      origem: ultimo.origem,
      tamanhoBytes: ultimo.bytes,
    },
    agendamentos: proximosAgendamentos(f.tarefas, agora),
    historico: f.historico.slice(0, ACOES_NA_TELA),
  }
}
