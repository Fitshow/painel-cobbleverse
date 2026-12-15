import { maliciosas } from '@/test/maliciosas'

import { ErroApi } from '../erros'
import { criarBackendSimulado } from '.'
import { urlWebhookValida } from './discord'

// URL falsa: id e token inventados.
const FALSA = 'https://discord.com/api/webhooks/123456789012345678/TokenFalso_de-Teste'

describe('webhook do Discord no modo simulado', () => {
  it('configura, escolhe avisos, testa e remove sem devolver a URL', async () => {
    const backend = criarBackendSimulado()
    expect(await backend.statusDiscord()).toEqual({
      configurado: false,
      avisos: { ligou: true, desligou: true, travou: true },
    })
    await expect(backend.testarDiscord()).rejects.toBeInstanceOf(ErroApi)
    const status = await backend.definirWebhookDiscord(FALSA)
    expect(status.configurado).toBe(true)
    expect(JSON.stringify(status)).not.toContain('TokenFalso')
    await expect(backend.testarDiscord()).resolves.toBeUndefined()
    const avisos = await backend.salvarAvisosDiscord({ ligou: false, desligou: true, travou: true })
    expect(avisos.avisos.ligou).toBe(false)
    expect((await backend.definirWebhookDiscord(null)).configurado).toBe(false)
    await backend.definirWebhookDiscord(FALSA)
    expect((await backend.definirWebhookDiscord('  ')).configurado).toBe(false)
  })

  it('segurança: aceita só webhooks do Discord', async () => {
    const backend = criarBackendSimulado()
    expect(urlWebhookValida('https://discordapp.com/api/webhooks/1/abc')).toBe(true)
    for (const url of [
      ...maliciosas('urlsWebhook'),
      'http://discord.com/api/webhooks/1/abc',
      'https://discord.com.evil.com/api/webhooks/1/abc',
      'https://discord.com/api/webhooks/1/abc?wait=true',
      'https://discord.com/api/webhooks/1/ab\nc',
    ]) {
      await expect(backend.definirWebhookDiscord(url)).rejects.toBeInstanceOf(ErroApi)
    }
    expect((await backend.statusDiscord()).configurado).toBe(false)
  })
})
