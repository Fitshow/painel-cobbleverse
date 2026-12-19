import { useCallback, useEffect, useRef, useState } from 'react'

import {
  normalizarErro,
  obterBackend,
  type EstadoServidor,
  type Pacote,
  type ResultadoNovoMod,
} from '@/shared/api'
import { useToasts } from '@/shared/ui'

import { conferirSoltos } from './rotulos'
import type { DadosMods, SituacaoMods } from './TelaMods'

function desligado(estado: EstadoServidor | null): boolean {
  return estado === 'desligado' || estado === 'travou'
}

/** Dados da tela Mods e Datapacks, os interruptores e o `.jar` solto na janela. */
export function useMods() {
  const { mostrar } = useToasts()
  const [dados, setDados] = useState<DadosMods | null>(null)
  const [erro, setErro] = useState<unknown>(null)
  const [estadoServidor, setEstadoServidor] = useState<EstadoServidor | null>(null)
  const [adicionando, setAdicionando] = useState(false)
  /** `.jar` conferido esperando a pessoa confirmar (nome, tamanho, SHA-256 e conflitos). */
  const [pendente, setPendente] = useState<{ caminho: string; resultado: ResultadoNovoMod } | null>(
    null,
  )
  const estadoAtual = useRef<EstadoServidor | null>(null)
  const ocupado = useRef(false)

  const recarregar = useCallback(async () => {
    try {
      const b = await obterBackend()
      const [pacotes, versaoModpack] = await Promise.all([
        b.listarPacotes(),
        b.resumoInicio().then(
          (r) => r.versoes.cobbleverse,
          () => null,
        ),
      ])
      setDados({ pacotes, versaoModpack })
      setErro(null)
    } catch (e) {
      setErro(e)
    }
  }, [])

  const mudarEstado = useCallback((novo: EstadoServidor) => {
    estadoAtual.current = novo
    setEstadoServidor(novo)
  }, [])

  const adicionar = useCallback(
    async (caminho: string, sha256Confirmado: string | null) => {
      const resultado = await (await obterBackend()).adicionarMod(caminho, sha256Confirmado)
      if (!resultado.gravado) {
        setPendente({ caminho, resultado })
        return
      }
      setPendente(null)
      mostrar('sucesso', `${resultado.novo.nome} ${resultado.novo.versao} adicionado.`)
      await recarregar()
    },
    [mostrar, recarregar],
  )

  const aoSoltar = useCallback(
    async (caminhos: string[]) => {
      if (ocupado.current) return
      const conferido = conferirSoltos(caminhos)
      if ('erro' in conferido) return mostrar('erro', conferido.erro)
      if (!desligado(estadoAtual.current)) {
        return mostrar('erro', 'Desligue o servidor antes de adicionar mods.')
      }
      ocupado.current = true
      setAdicionando(true)
      try {
        await adicionar(conferido.caminho, null)
      } catch (e) {
        mostrar('erro', `Não foi possível adicionar o mod: ${normalizarErro(e).message}`)
      } finally {
        ocupado.current = false
        setAdicionando(false)
      }
    },
    [adicionar, mostrar],
  )

  useEffect(() => {
    let ativo = true
    const cancelar: (() => void)[] = []
    void (async () => {
      await recarregar()
      try {
        const b = await obterBackend()
        const ouvir = await Promise.all([
          b.ouvir('servidor://estado', mudarEstado),
          b.ouvir('tauri://drag-drop', (e) => void aoSoltar(e.paths)),
        ])
        if (!ativo) return ouvir.forEach((c) => c())
        cancelar.push(...ouvir)
        const status = await b.estadoServidor()
        if (ativo) mudarEstado(status.estado)
      } catch {
        // Sem backend, a lista já mostra o erro.
      }
    })()
    return () => {
      ativo = false
      cancelar.forEach((c) => c())
    }
  }, [recarregar, mudarEstado, aoSoltar])

  const alternar = useCallback(
    async (pacote: Pacote, ligar: boolean) => {
      try {
        await (await obterBackend()).alternarPacote(pacote.tipo, pacote.arquivo, ligar)
        mostrar('sucesso', `${pacote.nome} ${ligar ? 'ligado' : 'desligado'}.`)
      } catch (e) {
        mostrar(
          'erro',
          `Não foi possível ${ligar ? 'ligar' : 'desligar'}: ${normalizarErro(e).message}`,
        )
      }
      await recarregar()
    },
    [mostrar, recarregar],
  )

  const confirmar = useCallback(async () => {
    if (!pendente) return
    try {
      await adicionar(pendente.caminho, pendente.resultado.novo.sha256)
    } catch (e) {
      setPendente(null)
      mostrar('erro', `Não foi possível adicionar o mod: ${normalizarErro(e).message}`)
    }
  }, [adicionar, mostrar, pendente])

  const situacao: SituacaoMods = erro
    ? { tipo: 'erro', erro }
    : dados
      ? { tipo: 'pronto', dados }
      : { tipo: 'carregando' }

  return {
    situacao,
    servidorDesligado: desligado(estadoServidor),
    adicionando,
    pendente: pendente?.resultado ?? null,
    alternar,
    confirmar,
    cancelar: () => setPendente(null),
    recarregar,
    aoSoltar,
  }
}
