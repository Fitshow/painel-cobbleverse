/**
 * Congela o `Object.prototype` contra poluição de protótipo.
 *
 * Substitui o `freezePrototype` do Tauri. Com o congelamento simples, atribuir `valueOf` ou
 * `constructor` a qualquer objeto comum também falha, e o recharts (pelo decimal.js-light) faz
 * isso ao ser importado e ao desenhar: a janela abria em branco. Aqui cada propriedade herdada
 * vira um par get/set: o valor original não muda, mas um objeto pode ter a sua própria versão.
 *
 * Chame depois dos imports e antes de montar o app, antes de qualquer dado do servidor entrar.
 */
export function congelarPrototipos() {
  const alvo = Object.prototype
  if (Object.isFrozen(alvo)) return
  for (const chave of Object.getOwnPropertyNames(alvo)) {
    const descritor = Object.getOwnPropertyDescriptor(alvo, chave)
    if (!descritor?.configurable || !('value' in descritor)) continue
    const original: unknown = descritor.value
    Object.defineProperty(alvo, chave, {
      configurable: false,
      enumerable: false,
      get: () => original,
      set(this: unknown, valor: unknown) {
        const aceita = (typeof this === 'object' && this !== null) || typeof this === 'function'
        if (this === alvo || !aceita) {
          throw new TypeError(`Object.prototype.${chave} é somente leitura.`)
        }
        Object.defineProperty(this as object, chave, {
          value: valor,
          writable: true,
          enumerable: true,
          configurable: true,
        })
      },
    })
  }
  Object.freeze(alvo)
}
