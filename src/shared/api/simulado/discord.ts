import { ErroApi } from '../erros'
import { LINHAS_TEXTO_AVISO, MAXIMO_TEXTO_AVISO } from '../limites'
import type { AvisosDiscord, StatusDiscord, TipoAviso } from '../tipos'
import { validarVariasLinhas } from './textos'

/** Mesma regra de `servidor::discord::validar_url` no Rust. */
const URL_WEBHOOK =
  /^https:\/\/(discord|discordapp)\.com\/api\/webhooks\/\d{1,25}\/[A-Za-z0-9_-]{1,100}$/

export function urlWebhookValida(url: string): boolean {
  const limpa = url.trim()
  return limpa.length <= 200 && URL_WEBHOOK.test(limpa)
}

/** Textos padrão, iguais aos de `servidor::discord::Aviso::texto`. */
export const TEXTOS_PADRAO: Record<TipoAviso, string> = {
  ligou: '🟢 O servidor COBBLEVERSE está online.',
  desligou: '⚪ O servidor COBBLEVERSE foi desligado.',
  travou: '🔴 O servidor COBBLEVERSE travou e parou sem ser desligado.',
  backupConcluido: '💾 Backup do mundo COBBLEVERSE concluído.',
  backupFalhou: '⚠️ O backup do mundo COBBLEVERSE falhou. Confira o painel.',
}

const TIPOS = Object.keys(TEXTOS_PADRAO) as TipoAviso[]

/** Webhook no modo simulado: guarda só se está configurado, nunca a URL, e não envia nada. */
export function criarDiscordSimulado() {
  let configurado = false
  let avisos: AvisosDiscord = {
    ligou: true,
    desligou: true,
    travou: true,
    backupConcluido: true,
    backupFalhou: true,
  }
  let editados: Partial<Record<TipoAviso, string>> = {}
  const status = (): StatusDiscord => ({
    configurado,
    avisos: { ...avisos },
    textos: { ...TEXTOS_PADRAO, ...editados },
    editados: TIPOS.filter((t) => t in editados),
  })
  return {
    statusDiscord: async () => status(),
    definirWebhookDiscord: async (url: string | null) => {
      if (url === null || !url.trim()) {
        configurado = false
        return status()
      }
      if (!urlWebhookValida(url)) {
        throw new ErroApi(
          'backend',
          'Use a URL do webhook copiada do Discord (https://discord.com/api/webhooks/…).',
        )
      }
      configurado = true
      return status()
    },
    salvarAvisosDiscord: async (novos: AvisosDiscord) => {
      avisos = Object.fromEntries(
        TIPOS.map((t) => [t, Boolean(novos[t])]),
      ) as unknown as AvisosDiscord
      return status()
    },
    salvarTextoAvisoDiscord: async (aviso: TipoAviso, texto: string | null) => {
      if (!TIPOS.includes(aviso)) {
        throw new ErroApi('backend', 'O texto desse aviso não pode ser mudado.')
      }
      const limpo =
        texto === null ? null : validarVariasLinhas(texto, MAXIMO_TEXTO_AVISO, LINHAS_TEXTO_AVISO)
      const resto = { ...editados }
      delete resto[aviso]
      editados =
        limpo === null || limpo === TEXTOS_PADRAO[aviso] ? resto : { ...resto, [aviso]: limpo }
      return status()
    },
    testarDiscord: async () => {
      if (!configurado) throw new ErroApi('backend', 'Configure o webhook primeiro.')
    },
  }
}
