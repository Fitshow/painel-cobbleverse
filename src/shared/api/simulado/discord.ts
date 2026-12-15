import { ErroApi } from '../erros'
import type { AvisosDiscord, StatusDiscord } from '../tipos'

/** Mesma regra de `servidor::discord::validar_url` no Rust. */
const URL_WEBHOOK =
  /^https:\/\/(discord|discordapp)\.com\/api\/webhooks\/\d{1,25}\/[A-Za-z0-9_-]{1,100}$/

export function urlWebhookValida(url: string): boolean {
  const limpa = url.trim()
  return limpa.length <= 200 && URL_WEBHOOK.test(limpa)
}

/** Webhook no modo simulado: guarda só se está configurado, nunca a URL, e não envia nada. */
export function criarDiscordSimulado() {
  let configurado = false
  let avisos: AvisosDiscord = { ligou: true, desligou: true, travou: true }
  const status = (): StatusDiscord => ({ configurado, avisos: { ...avisos } })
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
      avisos = {
        ligou: Boolean(novos.ligou),
        desligou: Boolean(novos.desligou),
        travou: Boolean(novos.travou),
      }
      return status()
    },
    testarDiscord: async () => {
      if (!configurado) throw new ErroApi('backend', 'Configure o webhook primeiro.')
    },
  }
}
