// @vitest-environment node
// Issue #76: o plugin tira da nota só o que roda ao carregar o módulo, nunca o código das funções.
// O mesmo Babel que o Stryker usa para mutar (vem com o @stryker-mutator/instrumenter): o teste vê a
// mesma árvore que ele.
import { parseSync, traverse, type NodePath } from '@babel/core'

import stryker from '../stryker.config.mjs'
import { MOTIVO, foraDeFuncao, strykerPlugins } from './stryker-fora-de-funcao.mjs'

/**
 * Faz como o Stryker: desce pela árvore e, quando o plugin ignora um nó, tudo o que está dentro dele
 * fica ignorado junto. Devolve o texto dos literais que continuariam valendo para a nota.
 */
function literaisMedidos(codigo: string): string[] {
  const ast = parseSync(codigo, {
    sourceType: 'module',
    filename: 'x.ts',
    configFile: false,
    babelrc: false,
  })
  if (!ast) throw new Error('não deu para ler o código')
  const medidos: string[] = []
  traverse(ast, {
    enter(path: NodePath) {
      if (foraDeFuncao(path) !== undefined) {
        path.skip()
        return
      }
      if (path.isStringLiteral() || path.isNumericLiteral()) medidos.push(String(path.node.value))
    },
  })
  return medidos
}

describe('plugin fora-de-funcao', () => {
  it('ignora constantes do módulo, com o motivo', () => {
    expect(
      literaisMedidos(`
        export const CATALOGO = [{ nome: 'a', ordem: 1 }, { nome: 'b', ordem: 2 }]
        const LIMITE = 50
        export const ROTULOS = { x: 'X' }
      `),
    ).toEqual([])
  })

  it('continua medindo o corpo das funções, mesmo as exportadas no topo', () => {
    expect(
      literaisMedidos(`
        export function filtrar(lista) { return lista.filter((c) => c === 'Todos' || c > 3) }
        export const formatar = (n) => n + ' GB'
        export default function Tela() { return 'olá' }
        class Caixa { abrir() { return 'aberta' } }
      `),
    ).toEqual(['Todos', '3', ' GB', 'olá', 'aberta'])
  })

  it('numa constante com função dentro, mede a função e ignora o resto', () => {
    expect(
      literaisMedidos(`
        export const COLUNAS = [
          { titulo: 'Nome', valor: (j) => j.nome + '!' },
          { titulo: 'Ping', largura: 80 },
        ]
      `),
    ).toEqual(['!'])
  })

  it('o motivo explica de onde vem', () => {
    expect(MOTIVO).toContain('Fora de função')
    expect(MOTIVO).toContain('scripts/stryker-fora-de-funcao.mjs')
  })

  it('está registrado e ligado na configuração', () => {
    expect(strykerPlugins).toEqual([
      { kind: 'Ignore', name: 'fora-de-funcao', value: { shouldIgnore: foraDeFuncao } },
    ])
    expect(stryker.plugins).toContain('./scripts/stryker-fora-de-funcao.mjs')
    expect(stryker.ignorers).toEqual(['fora-de-funcao'])
    // O ignoreStatic continua: o plugin só cobre o caso em que ele falha.
    expect(stryker.ignoreStatic).toBe(true)
  })
})
