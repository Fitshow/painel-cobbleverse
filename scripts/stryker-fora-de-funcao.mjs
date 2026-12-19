// Plugin do Stryker (#76): ignora os mutantes fora de qualquer função, que rodam só ao carregar o módulo.
//
// O `ignoreStatic` já devia tirá-los da nota, mas falha quando o módulo é carregado pela primeira vez
// dentro de um teste (uma página com lazy, por exemplo): o Stryker conclui que só aquele teste passa
// pela constante e, ao testar o mutante, o módulo já está carregado e a mudança nunca vale. Resultado:
// mutante "sobrevivente" que nenhum teste conseguiria matar (o catálogo trocado por `[]` sobrevivia a um
// teste que exige 31 comandos). Os testes continuam conferindo essas constantes; só a nota deixa de
// contar o que não dá para medir.

export const MOTIVO =
  'Fora de função: só roda ao carregar o módulo (ver scripts/stryker-fora-de-funcao.mjs).'

/** Alguma função dentro do nó (ignorar um nó ignora tudo o que está dentro dele). */
function temFuncao(path) {
  if (path.isFunction()) return true
  let achou = false
  path.traverse({
    Function(interna) {
      achou = true
      interna.stop()
    },
  })
  return achou
}

/**
 * Recebe o NodePath do Babel que o Stryker vai mutar. O Stryker pergunta primeiro pelos nós de cima
 * (o `export function` está fora de função), por isso só ignora o nó que também não tem função dentro.
 */
export function foraDeFuncao(path) {
  return path.getFunctionParent() === null && !temFuncao(path) ? MOTIVO : undefined
}

export const strykerPlugins = [
  { kind: 'Ignore', name: 'fora-de-funcao', value: { shouldIgnore: foraDeFuncao } },
]
