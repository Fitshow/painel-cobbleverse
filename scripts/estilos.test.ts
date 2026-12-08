// @vitest-environment node
// Critério da issue #5: nenhuma cor ou tamanho fixo fora dos tokens.
import { readdirSync, readFileSync, statSync } from 'node:fs'
import { join } from 'node:path'

function arquivos(dir: string): string[] {
  return readdirSync(dir).flatMap((nome) => {
    const caminho = join(dir, nome)
    return statSync(caminho).isDirectory() ? arquivos(caminho) : [caminho]
  })
}

const fonte = arquivos('src').filter(
  (f) => /\.(css|tsx?)$/.test(f) && !f.endsWith('tokens.css') && !/\.test\.tsx?$/.test(f),
)

describe('uso dos tokens', () => {
  it.each(fonte)('%s não tem cores fixas', (arquivo) => {
    const texto = readFileSync(arquivo, 'utf8')
    expect(texto.match(/#[0-9a-fA-F]{3,8}\b|\b(rgba?|hsla?)\(/g) ?? []).toEqual([])
  })

  it.each(fonte.filter((f) => f.endsWith('.css')))(
    '%s só usa px em bordas e contorno (1px ou 2px)',
    (arquivo) => {
      const texto = readFileSync(arquivo, 'utf8')
      expect((texto.match(/\b\d+px\b/g) ?? []).filter((v) => v !== '1px' && v !== '2px')).toEqual(
        [],
      )
    },
  )
})
