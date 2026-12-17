import { ErroApi } from '../erros'
import type { CategoriaAviso, ChanceRaid } from '../tipos'

/** Mesmas categorias de `servidor::avisos_spawn::CATEGORIAS`; `true` quando tem cor editável. */
export const CATEGORIAS_AVISO: readonly (readonly [string, boolean])[] = [
  ['shiny', false],
  ['legendary', true],
  ['mythical', true],
  ['ultra_beast', true],
  ['paradox', true],
  ['pseudo', true],
  ['alpha', true],
  ['ultra_rare', true],
]

export const AVISO_PROXIMO_INICIO = 'Salvo. Vale no próximo início do servidor.'

const inteiroEntre = (n: unknown, min: number, max: number) =>
  typeof n === 'number' && Number.isInteger(n) && n >= min && n <= max

/** Valida como `servidor::raids::salvar`. */
export function validarRaids(chances: readonly ChanceRaid[]) {
  if (!Array.isArray(chances) || chances.length < 1 || chances.length > 7) {
    throw new ErroApi('backend', 'Envie de 1 a 7 estrelas.')
  }
  const vistas = new Set<number>()
  for (const c of chances) {
    if (!inteiroEntre(c.estrelas, 1, 7)) {
      throw new ErroApi('backend', 'As raids vão de 1 a 7 estrelas.')
    }
    if (vistas.has(c.estrelas)) throw new ErroApi('backend', 'Estrela repetida.')
    vistas.add(c.estrelas)
    if (!inteiroEntre(c.porcentagem, 0, 100)) {
      throw new ErroApi('backend', 'A chance de captura vai de 0 a 100%.')
    }
  }
}

/** Valida como `servidor::avisos_spawn::validar`. */
export function validarAvisos(categorias: readonly CategoriaAviso[]) {
  if (!Array.isArray(categorias) || categorias.length < 1 || categorias.length > 8) {
    throw new ErroApi('backend', 'Lista de categorias inválida.')
  }
  const vistas = new Set<string>()
  for (const c of categorias) {
    const conhecida = CATEGORIAS_AVISO.find(([id]) => id === c.id)
    if (!conhecida) throw new ErroApi('backend', 'Categoria de aviso desconhecida.')
    if (vistas.has(c.id)) throw new ErroApi('backend', 'Categoria repetida.')
    vistas.add(c.id)
    if (typeof c.ligada !== 'boolean') throw new ErroApi('backend', 'Lista de categorias inválida.')
    if (c.cor !== null) {
      if (!conhecida[1]) throw new ErroApi('backend', 'Essa categoria não tem cor editável.')
      if (typeof c.cor !== 'string' || !/^[0-9a-f]$/.test(c.cor)) {
        throw new ErroApi('backend', 'Escolha uma das 16 cores do Minecraft.')
      }
    }
  }
}

/** Raids e avisos de spawn no simulado, com os valores do servidor de exemplo. */
export function criarJogoSimulado() {
  let raids: ChanceRaid[] = [100, 85, 70, 55, 40, 25, 15].map((porcentagem, i) => ({
    estrelas: i + 1,
    porcentagem,
  }))
  const cores: Record<string, string> = {
    legendary: '6',
    mythical: '5',
    ultra_beast: 'd',
    paradox: 'a',
    pseudo: 'b',
    alpha: 'e',
    ultra_rare: 'f',
  }
  let avisos: CategoriaAviso[] = CATEGORIAS_AVISO.map(([id]) => ({
    id,
    ligada: id !== 'alpha' && id !== 'ultra_rare',
    cor: cores[id] ?? null,
  }))
  return {
    obterRaids: async () => raids.map((r) => ({ ...r })),
    salvarRaids: async (chances: ChanceRaid[]) => {
      validarRaids(chances)
      raids = raids.map((r) => chances.find((c) => c.estrelas === r.estrelas) ?? r)
      return AVISO_PROXIMO_INICIO
    },
    obterAvisosSpawn: async () => avisos.map((a) => ({ ...a })),
    salvarAvisosSpawn: async (categorias: CategoriaAviso[]) => {
      validarAvisos(categorias)
      avisos = avisos.map((a) => {
        const nova = categorias.find((c) => c.id === a.id)
        return nova ? { ...a, ligada: nova.ligada, cor: nova.cor ?? a.cor } : a
      })
      return AVISO_PROXIMO_INICIO
    },
  }
}
