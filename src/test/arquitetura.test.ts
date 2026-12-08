// @vitest-environment node
import { ESLint } from 'eslint'

const eslint = new ESLint()

async function erros(arquivo: string, codigo: string) {
  const [resultado] = await eslint.lintText(codigo, { filePath: arquivo })
  return resultado.messages
    .filter((m) => m.ruleId === 'arquitetura/fronteiras')
    .map((m) => m.message)
}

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
