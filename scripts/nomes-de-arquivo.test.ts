// @vitest-environment node
import { readdirSync } from 'node:fs'
import { join, relative } from 'node:path'

function listar(pasta: string): string[] {
  return readdirSync(pasta, { withFileTypes: true }).flatMap((item) => {
    const caminho = join(pasta, item.name)
    return item.isDirectory() ? listar(caminho) : [caminho]
  })
}

/** Nome sem extensão: o resolvedor de imports ignora a extensão. */
function semExtensao(caminho: string) {
  return caminho.replace(/\.(tsx?|css|json|mjs)$/, '')
}

describe('nomes de arquivo', () => {
  it('nenhum par difere só por maiúsculas (o Windows trataria como o mesmo arquivo)', () => {
    const vistos = new Map<string, string>()
    const conflitos: string[] = []
    for (const arquivo of listar('src')) {
      const chave = semExtensao(relative('src', arquivo)).toLowerCase()
      const anterior = vistos.get(chave)
      if (anterior && semExtensao(anterior) !== semExtensao(arquivo))
        conflitos.push(`${anterior} × ${arquivo}`)
      vistos.set(chave, arquivo)
    }
    expect(conflitos).toEqual([])
  })
})
