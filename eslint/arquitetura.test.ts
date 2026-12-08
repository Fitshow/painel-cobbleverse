// @vitest-environment node
import { ESLint } from 'eslint'

import { alvoDentroDeSrc } from './arquitetura.js'

const eslint = new ESLint()

async function erros(arquivo: string, codigo: string) {
  const [resultado] = await eslint.lintText(codigo, { filePath: arquivo })
  return resultado.messages
    .filter((m) => m.ruleId === 'arquitetura/fronteiras')
    .map((m) => m.message)
}

// Carregar o ESLint e o parser do TypeScript pela primeira vez pode levar vários segundos (no Windows, mais).
beforeAll(async () => {
  await eslint.lintText('export {}\n', { filePath: 'src/aquecimento.ts' })
}, 60_000)

describe('regra arquitetura/fronteiras', () => {
  it('recusa uma feature importando outra pelo alias', async () => {
    const msgs = await erros(
      'src/features/console/Console.tsx',
      "import { x } from '@/features/jogadores'\nexport const y = x\n",
    )
    expect(msgs).toEqual([expect.stringContaining('A feature "console" não pode importar')])
  })

  it('recusa uma feature importando outra por caminho relativo', async () => {
    const msgs = await erros(
      'src/features/console/Console.tsx',
      "export { x } from '../jogadores/api'\n",
    )
    expect(msgs).toHaveLength(1)
  })

  it('recusa uma feature importando app', async () => {
    const msgs = await erros(
      'src/features/console/Console.tsx',
      "import { App } from '@/app/App'\nexport const y = App\n",
    )
    expect(msgs).toHaveLength(1)
  })

  it('recusa shared importando uma feature ou app', async () => {
    expect(
      await erros(
        'src/shared/ui/Botao.tsx',
        "import { x } from '@/features/console'\nexport const y = x\n",
      ),
    ).toEqual([expect.stringContaining('src/shared não pode importar')])
    expect(await erros('src/shared/ui/Botao.tsx', "export * from '../../app/App'\n")).toHaveLength(
      1,
    )
  })

  it('recusa import dinâmico de outra feature', async () => {
    const msgs = await erros(
      'src/features/console/Console.tsx',
      "export const p = import('@/features/mundo')\n",
    )
    expect(msgs).toHaveLength(1)
  })

  it('aceita imports permitidos', async () => {
    expect(
      await erros(
        'src/features/console/Console.tsx',
        "import { x } from '@/shared/ui'\nimport { y } from './util'\nimport { z } from 'react'\nexport const w = [x, y, z]\n",
      ),
    ).toEqual([])
    expect(
      await erros(
        'src/app/App.tsx',
        "import { x } from '@/features/console'\nexport const y = x\n",
      ),
    ).toEqual([])
  })
})

describe('alvoDentroDeSrc', () => {
  it.each([
    [
      'D:\\git_mine\\painel\\src\\features\\console\\Console.tsx',
      '../jogadores/api',
      'features/jogadores/api',
    ],
    ['D:/git_mine/painel/src/features/console/Console.tsx', '../../app/App', 'app/App'],
    ['C:\\repo\\src\\shared\\ui\\Botao.tsx', '..\\..\\features\\x', 'features/x'],
    ['/home/dev/painel/src/features/console/Console.tsx', './util', 'features/console/util'],
    ['/home/dev/painel/src/features/console/Console.tsx', '@/shared/ui', 'shared/ui'],
  ])('%s + %s → %s', (arquivo, origem, esperado) => {
    expect(alvoDentroDeSrc(arquivo, origem)).toBe(esperado)
  })

  it.each([
    ['D:\\repo\\src\\features\\a\\A.tsx', 'react'],
    ['D:\\repo\\src\\features\\a\\A.tsx', '../../../fora'],
    ['D:\\repo\\outro\\A.tsx', './b'],
  ])('%s + %s → null', (arquivo, origem) => {
    expect(alvoDentroDeSrc(arquivo, origem)).toBeNull()
  })
})
