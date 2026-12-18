import { useCallback, useEffect, useState } from 'react'

import {
  obterBackend,
  type AcessoAmigos,
  type AvisosDiscord,
  type StatusDiscord,
  type TextosAmigos,
  type TipoAviso,
} from '@/shared/api'
import { useAcao } from '@/shared/ui'

function mensagem(erro: unknown): string {
  return erro instanceof Error ? erro.message : String(erro)
}

/** Dados e ações da tela Rede e Acesso. */
export function useRede() {
  const [acesso, setAcesso] = useState<AcessoAmigos | null>(null)
  const [erroAcesso, setErroAcesso] = useState<string | null>(null)
  /** Quando as portas foram testadas pela última vez (cada leitura do acesso testa de novo). */
  const [testadoEm, setTestadoEm] = useState<Date | null>(null)
  const [discord, setDiscord] = useState<StatusDiscord | null>(null)
  const [erroDiscord, setErroDiscord] = useState<string | null>(null)

  const guardarAcesso = useCallback((novo: AcessoAmigos) => {
    setAcesso(novo)
    setErroAcesso(null)
    setTestadoEm(new Date())
  }, [])

  useEffect(() => {
    let ativo = true
    void (async () => {
      try {
        const b = await obterBackend()
        const [lido, status] = await Promise.allSettled([b.acessoAmigos(), b.statusDiscord()])
        if (!ativo) return
        if (lido.status === 'fulfilled') guardarAcesso(lido.value)
        else setErroAcesso(mensagem(lido.reason))
        if (status.status === 'fulfilled') setDiscord(status.value)
        else setErroDiscord(mensagem(status.reason))
      } catch (erro) {
        if (!ativo) return
        setErroAcesso(mensagem(erro))
        setErroDiscord(mensagem(erro))
      }
    })()
    return () => {
      ativo = false
    }
  }, [guardarAcesso])

  const testar = useAcao({
    executar: async () => (await obterBackend()).acessoAmigos(),
    sucesso: null,
    falha: 'Não foi possível testar as portas',
  })

  const salvarWebhook = useAcao({
    executar: async (url: string) => (await obterBackend()).definirWebhookDiscord(url),
    sucesso: 'Webhook do Discord salvo.',
    falha: 'Não foi possível salvar o webhook',
  })

  const removerWebhook = useAcao({
    executar: async () => (await obterBackend()).definirWebhookDiscord(null),
    sucesso: 'Webhook do Discord removido.',
    falha: 'Não foi possível remover o webhook',
  })

  const salvarAvisos = useAcao({
    executar: async (avisos: AvisosDiscord) => (await obterBackend()).salvarAvisosDiscord(avisos),
    sucesso: null,
    falha: 'Não foi possível salvar os avisos',
  })

  const salvarMensagem = useAcao({
    executar: async ({ titulo, recado }: TextosAmigos) =>
      (await obterBackend()).salvarMensagemAmigos(titulo, recado),
    sucesso: 'Mensagem para os amigos salva.',
    falha: 'Não foi possível salvar a mensagem',
  })

  const salvarTexto = useAcao({
    executar: async ({ aviso, texto }: { aviso: TipoAviso; texto: string | null }) =>
      (await obterBackend()).salvarTextoAvisoDiscord(aviso, texto),
    sucesso: 'Mensagem do aviso salva.',
    falha: 'Não foi possível salvar a mensagem do aviso',
  })

  const testarDiscord = useAcao({
    executar: async () => (await obterBackend()).testarDiscord(),
    sucesso: 'Mensagem de teste enviada ao Discord.',
    falha: 'Não foi possível enviar o teste',
  })

  return {
    acesso,
    erroAcesso,
    testadoEm,
    testando: testar.carregando,
    testarPortas: async () => {
      const r = await testar.rodar()
      if (r.ok) guardarAcesso(r.valor)
    },
    salvandoMensagem: salvarMensagem.carregando,
    /** Devolve se salvou, para a tela fechar o modal. */
    salvarMensagem: async (textos: TextosAmigos) => {
      const r = await salvarMensagem.rodar(textos)
      if (r.ok) setAcesso((atual) => atual && { ...atual, textos: r.valor })
      return r.ok
    },
    discord,
    erroDiscord,
    ocupadoDiscord:
      salvarWebhook.carregando ||
      removerWebhook.carregando ||
      salvarAvisos.carregando ||
      salvarTexto.carregando ||
      testarDiscord.carregando,
    /** Devolve se salvou, para a tela limpar o campo: a URL não fica na tela. */
    salvarWebhook: async (url: string) => {
      const r = await salvarWebhook.rodar(url)
      if (r.ok) setDiscord(r.valor)
      return r.ok
    },
    removerWebhook: async () => {
      const r = await removerWebhook.rodar()
      if (r.ok) setDiscord(r.valor)
    },
    mudarAviso: async (chave: keyof AvisosDiscord, ligado: boolean) => {
      if (!discord) return
      const r = await salvarAvisos.rodar({ ...discord.avisos, [chave]: ligado })
      if (r.ok) setDiscord(r.valor)
    },
    /** Texto de um aviso; `null` volta ao padrão. Devolve se salvou. */
    salvarTextoAviso: async (aviso: TipoAviso, texto: string | null) => {
      const r = await salvarTexto.rodar({ aviso, texto })
      if (r.ok) setDiscord(r.valor)
      return r.ok
    },
    testarDiscord: async () => {
      await testarDiscord.rodar()
    },
  }
}

export type DadosRede = ReturnType<typeof useRede>
