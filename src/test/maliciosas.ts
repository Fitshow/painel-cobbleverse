import dados from '../../seguranca/entradas-maliciosas.json'

/** Listas de `seguranca/entradas-maliciosas.json` (ver docs/seguranca.md), para os testes de segurança. */
export type ListaMaliciosa = Exclude<keyof typeof dados, '_sobre'>

export function maliciosas(lista: ListaMaliciosa): readonly string[] {
  return dados[lista].itens
}

export const LISTAS_MALICIOSAS = Object.keys(dados).filter(
  (k) => k !== '_sobre',
) as ListaMaliciosa[]
