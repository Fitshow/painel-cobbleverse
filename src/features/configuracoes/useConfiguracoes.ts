import { useCallback, useEffect, useMemo, useState } from 'react'

import {
  obterBackend,
  type ConfigPainel,
  type EstadoServidor,
  type LimitesMemoria,
  type ResultadoTesteConfig,
  type ValorGameRule,
} from '@/shared/api'
import { useContextoServidor } from '@/shared/servidor'
import { useToasts } from '@/shared/ui'
import {
  errosDo,
  formularioDe,
  mudancas,
  ROTULO_PROPRIEDADE,
  valorDaRegra,
  type ChavePropriedade,
  type DadosConfig,
  type FormConfig,
  type Grupo,
} from './formato'

/**
 * O que já foi salvo e só vale depois de reiniciar. Fica fora do componente para a faixa
 * continuar ao trocar de tela; some quando o servidor desliga (aí tudo vale no próximo início).
 */
let pendentesReinicio: string[] = []

/** Só para os testes: começa sem pendências. */
export function limparPendentesReinicio() {
  pendentesReinicio = []
}

function mensagem(erro: unknown): string {
  return erro instanceof Error ? erro.message : String(erro)
}

const LIGADO: readonly EstadoServidor[] = ['online', 'iniciando', 'parando']

/** Dados e ações da tela Configurações. */
export function useConfiguracoes() {
  const { mostrar } = useToasts()
  const contexto = useContextoServidor()
  const [config, setConfig] = useState<ConfigPainel | null>(null)
  const [original, setOriginal] = useState<FormConfig | null>(null)
  const [form, setForm] = useState<FormConfig | null>(null)
  const [falhas, setFalhas] = useState<Partial<Record<Grupo, string>>>({})
  const [limites, setLimites] = useState<LimitesMemoria | null>(null)
  const [estado, setEstado] = useState<EstadoServidor | null>(null)
  const [pendentes, setPendentes] = useState<string[]>(pendentesReinicio)
  const [salvando, setSalvando] = useState(false)
  const [erroCarga, setErroCarga] = useState<string | null>(null)
  /** Muda a cada Descartar, para os campos de texto voltarem ao valor lido. */
  const [versao, setVersao] = useState(0)

  const guardarPendentes = useCallback((lista: string[]) => {
    pendentesReinicio = lista
    setPendentes(lista)
  }, [])

  // Com o servidor desligado, tudo o que foi salvo vale no próximo início.
  const mudarEstado = useCallback(
    (novo: EstadoServidor) => {
      setEstado(novo)
      if (novo === 'desligado' || novo === 'travou') guardarPendentes([])
    },
    [guardarPendentes],
  )

  const carregar = useCallback(async () => {
    try {
      const b = await obterBackend()
      const lido = await b.obterConfig()
      const [propriedades, regras, raids, avisos, lim] = await Promise.allSettled([
        b.lerPropriedades(lido.pastaServidor),
        b.listarGameRules(),
        b.obterRaids(),
        b.obterAvisosSpawn(),
        b.limitesMemoria(),
      ])
      const falhou: Partial<Record<Grupo, string>> = {}
      const valor = <T>(r: PromiseSettledResult<T>, grupo: Grupo, vazio: T): T => {
        if (r.status === 'fulfilled') return r.value
        falhou[grupo] = mensagem(r.reason)
        return vazio
      }
      const dados: DadosConfig = {
        config: lido,
        propriedades: valor(propriedades, 'propriedades', {}),
        regras: valor(regras, 'regras', []),
        raids: valor(raids, 'raids', []),
        avisos: valor(avisos, 'avisos', []),
      }
      const inicial = formularioDe(dados)
      setConfig(lido)
      setLimites(lim.status === 'fulfilled' ? lim.value : null)
      setFalhas(falhou)
      setOriginal(inicial)
      setForm(inicial)
      setErroCarga(null)
    } catch (erro) {
      setErroCarga(mensagem(erro))
    }
  }, [])

  useEffect(() => {
    let ativo = true
    let cancelar: (() => void) | undefined
    void (async () => {
      await carregar()
      try {
        const b = await obterBackend()
        const parar = await b.ouvir('servidor://estado', mudarEstado)
        if (!ativo) return parar()
        cancelar = parar
        const status = await b.estadoServidor()
        if (ativo) mudarEstado(status.estado)
      } catch {
        // Sem o estado, a faixa de pendentes só aparece depois de salvar.
      }
    })()
    return () => {
      ativo = false
      cancelar?.()
    }
  }, [carregar, mudarEstado])

  const ligado = estado !== null && LIGADO.includes(estado)

  const lista = useMemo(() => (original && form ? mudancas(original, form) : []), [original, form])
  const erros = useMemo(() => (form ? errosDo(form) : {}), [form])
  const invalido = Object.keys(erros).length > 0

  const descartar = useCallback(() => {
    setForm(original)
    setVersao((v) => v + 1)
  }, [original])

  const salvar = useCallback(async () => {
    if (!form || !original || !config || invalido || lista.length === 0) return
    setSalvando(true)
    const b = await obterBackend()
    const grupos = new Set(lista.map((m) => m.grupo))
    const itens = (g: Grupo) => lista.filter((m) => m.grupo === g).map((m) => m.item)
    const salvos: Grupo[] = []
    const reiniciar: string[] = []
    const problemas: string[] = []
    let novoConfig = config

    const tentar = async (grupo: Grupo, acao: () => Promise<void>) => {
      try {
        await acao()
        salvos.push(grupo)
      } catch (erro) {
        problemas.push(mensagem(erro))
      }
    }

    if (grupos.has('propriedades'))
      await tentar('propriedades', async () => {
        const chaves = itens('propriedades') as ChavePropriedade[]
        const r = await b.salvarPropriedades(
          Object.fromEntries(chaves.map((c) => [c, form.propriedades[c]])),
        )
        reiniciar.push(
          ...r.precisaReiniciar.map((c) =>
            c in ROTULO_PROPRIEDADE ? ROTULO_PROPRIEDADE[c as ChavePropriedade] : c,
          ),
        )
      })
    if (grupos.has('regras'))
      await tentar('regras', async () => {
        const regras: Record<string, ValorGameRule> = Object.fromEntries(
          itens('regras').map((nome) => [nome, valorDaRegra(form.regras[nome])]),
        )
        const r = await b.salvarGameRules(regras)
        if (ligado && !r.recarregado) reiniciar.push('game rules')
      })
    if (grupos.has('painel'))
      await tentar('painel', async () => {
        novoConfig = await b.salvarConfig({
          ...config,
          xmxMb: form.xmxMb,
          xmsMb: Math.min(config.xmsMb, form.xmxMb),
          java: form.java.trim(),
          pastaServidor: form.pasta.trim(),
        })
        if (ligado) {
          const painel = itens('painel')
          if (painel.includes('memoria')) reiniciar.push('memória')
          if (painel.includes('java')) reiniciar.push('Java')
          if (painel.includes('pasta')) reiniciar.push('pasta do servidor')
        }
      })
    if (grupos.has('raids'))
      await tentar('raids', async () => {
        await b.salvarRaids(
          itens('raids').map((e) => ({
            estrelas: Number(e),
            porcentagem: Number(form.raids[Number(e)].trim()),
          })),
        )
        if (ligado) reiniciar.push('raids')
      })
    if (grupos.has('avisos'))
      await tentar('avisos', async () => {
        const ids = itens('avisos')
        await b.salvarAvisosSpawn(form.avisos.filter((a) => ids.includes(a.id)))
        if (ligado) reiniciar.push('avisos de spawn')
      })

    // O que foi salvo passa a ser o "lido"; o que falhou continua pendente no formulário.
    setConfig(novoConfig)
    setOriginal((antes) => {
      if (!antes) return antes
      const novo = { ...antes }
      if (salvos.includes('propriedades')) novo.propriedades = { ...form.propriedades }
      if (salvos.includes('regras')) novo.regras = { ...form.regras }
      if (salvos.includes('painel')) {
        novo.xmxMb = form.xmxMb
        novo.java = form.java
        novo.pasta = form.pasta
      }
      if (salvos.includes('raids')) novo.raids = { ...form.raids }
      if (salvos.includes('avisos')) novo.avisos = form.avisos.map((a) => ({ ...a }))
      return novo
    })
    // A Topbar e o menu lateral leem o máximo de jogadores e a porta do server.properties.
    if (salvos.includes('propriedades') || salvos.includes('painel'))
      contexto?.propriedadesMudaram()
    if (reiniciar.length) guardarPendentes([...new Set([...pendentesReinicio, ...reiniciar])])
    setSalvando(false)
    if (problemas.length) mostrar('erro', problemas.join(' '))
    else mostrar('sucesso', 'Configurações salvas.')
  }, [form, original, config, invalido, lista, ligado, mostrar, guardarPendentes, contexto])

  const testar = useCallback(async (): Promise<ResultadoTesteConfig> => {
    if (!config || !form) throw new Error('A configuração ainda não foi lida.')
    const b = await obterBackend()
    return b.testarConfig({ ...config, java: form.java.trim(), pastaServidor: form.pasta.trim() })
  }, [config, form])

  const reiniciarAgora = useCallback(async () => {
    if (contexto) return contexto.reiniciar()
    const b = await obterBackend()
    if (await b.pararServidor()) await b.iniciarServidor()
  }, [contexto])

  return {
    form,
    setForm,
    falhas,
    limites,
    erros,
    mudancas: lista,
    invalido,
    salvando,
    erroCarga,
    versao,
    ligado,
    pendentes: ligado ? pendentes : [],
    descartar,
    salvar,
    testar,
    reiniciarAgora,
    recarregar: carregar,
  }
}
