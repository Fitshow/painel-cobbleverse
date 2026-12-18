import { maliciosas } from '@/test/maliciosas'

import { ErroApi } from '../erros'
import { criarBackendSimulado } from '.'
import { TEXTOS_PADRAO, urlWebhookValida } from './discord'

// URL falsa: id e token inventados.
const FALSA = 'https://discord.com/api/webhooks/123456789012345678/TokenFalso_de-Teste'

describe('webhook do Discord no modo simulado', () => {
  it('configura, escolhe avisos, testa e remove sem devolver a URL', async () => {
    const backend = criarBackendSimulado()
    const inicial = await backend.statusDiscord()
    expect(inicial.configurado).toBe(false)
    expect(inicial.avisos).toEqual({
      ligou: true,
      desligou: true,
      travou: true,
      backupConcluido: true,
      backupFalhou: true,
    })
    expect(inicial.editados).toEqual([])
    expect(inicial.textos.backupFalhou).toContain('falhou')
    await expect(backend.testarDiscord()).rejects.toBeInstanceOf(ErroApi)
    const status = await backend.definirWebhookDiscord(FALSA)
    expect(status.configurado).toBe(true)
    expect(JSON.stringify(status)).not.toContain('TokenFalso')
    await expect(backend.testarDiscord()).resolves.toBeUndefined()
    const avisos = await backend.salvarAvisosDiscord({
      ...inicial.avisos,
      ligou: false,
      backupConcluido: false,
    })
    expect(avisos.avisos).toMatchObject({ ligou: false, backupConcluido: false, travou: true })
    expect((await backend.definirWebhookDiscord(null)).configurado).toBe(false)
    await backend.definirWebhookDiscord(FALSA)
    expect((await backend.definirWebhookDiscord('  ')).configurado).toBe(false)
  })

  it('muda o texto de um aviso e volta ao padrão', async () => {
    const backend = criarBackendSimulado()
    const padrao = (await backend.statusDiscord()).textos.ligou
    const mudado = await backend.salvarTextoAvisoDiscord('ligou', '  Bora jogar!\r\nCorre ')
    expect(mudado.textos.ligou).toBe('Bora jogar!\nCorre')
    expect(mudado.editados).toEqual(['ligou'])
    expect((await backend.salvarTextoAvisoDiscord('ligou', null)).textos.ligou).toBe(padrao)
    // Salvar o próprio padrão não conta como editado.
    expect((await backend.salvarTextoAvisoDiscord('travou', ' x ')).editados).toEqual(['travou'])
    const voltou = await backend.salvarTextoAvisoDiscord('travou', TEXTOS_PADRAO.travou)
    expect(voltou.editados).toEqual([])
  })

  it('segurança: texto de aviso com controle, § ou invisível é recusado', async () => {
    const backend = criarBackendSimulado()
    for (const texto of maliciosas('textoServidor')) {
      const perigoso = [...texto].some((c) => {
        const n = c.codePointAt(0) ?? 0
        return n < 0x20 || n === 0x202e
      })
      if (perigoso || texto.includes('§')) {
        await expect(backend.salvarTextoAvisoDiscord('ligou', texto)).rejects.toBeInstanceOf(
          ErroApi,
        )
      } else {
        // HTML fica como texto puro: a tela nunca o interpreta.
        expect((await backend.salvarTextoAvisoDiscord('ligou', texto)).textos.ligou).toBe(texto)
      }
    }
    for (const ruim of ['', '   ', 'a'.repeat(301), 'a\n'.repeat(6)]) {
      await expect(backend.salvarTextoAvisoDiscord('ligou', ruim)).rejects.toBeInstanceOf(ErroApi)
    }
    await expect(backend.salvarTextoAvisoDiscord('outro' as never, 'Oi')).rejects.toBeInstanceOf(
      ErroApi,
    )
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
