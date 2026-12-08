// Regra de fronteiras entre as camadas do front (docs/arquitetura.md).
//
// - Uma feature não importa outra feature nem `app/`.
// - `shared/` não importa `features/` nem `app/`.
// - `app/` pode importar tudo; features importam `shared/`.
import path from 'node:path'

/**
 * Caminho do import relativo a `src/` (ex.: `features/console/api`), ou `null` se for um pacote
 * ou estiver fora de `src/`. Funciona com caminhos do Windows (`D:\repo\src\...`) e do Linux.
 */
export function alvoDentroDeSrc(arquivo, origem) {
  if (origem.startsWith('@/')) return origem.slice(2)
  if (!origem.startsWith('.')) return null
  // Tira a letra da unidade e usa barras normais, para resolver igual em qualquer sistema.
  const normalizado = arquivo.replaceAll('\\', '/').replace(/^[A-Za-z]:/, '')
  const inicioSrc = normalizado.lastIndexOf('/src/')
  if (inicioSrc < 0) return null
  const raizSrc = normalizado.slice(0, inicioSrc + '/src/'.length)
  const absoluto = path.posix.resolve(path.posix.dirname(normalizado), origem.replaceAll('\\', '/'))
  return absoluto.startsWith(raizSrc) ? absoluto.slice(raizSrc.length) : null
}

export const fronteiras = {
  meta: {
    type: 'problem',
    docs: { description: 'Impede imports que cruzam as fronteiras entre features, shared e app.' },
    schema: [],
    messages: {
      featureCruzada:
        'A feature "{{atual}}" não pode importar "{{origem}}". Mova o que é comum para src/shared.',
      sharedParaCima:
        'src/shared não pode importar "{{origem}}" (features e app ficam acima de shared).',
    },
  },
  create(context) {
    const arquivo = context.filename.replaceAll('\\', '/')
    if (!arquivo.includes('/src/')) return {}
    const atual = /\/src\/features\/([^/]+)\//.exec(arquivo)?.[1]
    const emShared = arquivo.includes('/src/shared/')

    function verificar(node) {
      const origem = node.source?.value
      if (typeof origem !== 'string') return
      const alvo = alvoDentroDeSrc(arquivo, origem)
      if (!alvo) return
      const featureAlvo = /^features\/([^/]+)(?:\/|$)/.exec(alvo)?.[1]
      if (emShared && (alvo.startsWith('features/') || alvo.startsWith('app/'))) {
        context.report({ node, messageId: 'sharedParaCima', data: { origem } })
      } else if (atual && (alvo.startsWith('app/') || (featureAlvo && featureAlvo !== atual))) {
        context.report({ node, messageId: 'featureCruzada', data: { atual, origem } })
      }
    }

    return {
      ImportDeclaration: verificar,
      ExportNamedDeclaration: verificar,
      ExportAllDeclaration: verificar,
      ImportExpression: verificar,
    }
  },
}

export default { rules: { fronteiras } }
