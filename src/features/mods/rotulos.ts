import type { Pacote, TipoPacote } from '@/shared/api'
import type { TomBadge } from '@/shared/ui'

export interface Origem {
  texto: string
  tom: TomBadge
}

interface Nota {
  tipo: TipoPacote
  /** Começo do nome do arquivo, sem diferenciar maiúsculas. */
  prefixo: string
  origem: Origem
}

/** Datapacks editados pelo servidor e mods desligados de propósito (T7-05). */
const NOTAS: readonly Nota[] = [
  {
    tipo: 'datapack',
    prefixo: 'cobbleverse-dp',
    origem: { texto: 'Editado · IVs perfeitos em lendários', tom: 'warning' },
  },
  {
    tipo: 'datapack',
    prefixo: 'servidor-regras',
    origem: { texto: 'Servidor · game rules', tom: 'brand' },
  },
  {
    tipo: 'datapack',
    prefixo: 'servidor-avisos-spawn',
    origem: { texto: 'Servidor · avisos sem coordenadas', tom: 'brand' },
  },
]

const NOTAS_DESLIGADO: readonly Nota[] = [
  {
    tipo: 'mod',
    prefixo: 'c2me',
    origem: { texto: 'COBBLEVERSE · desligado (exige Java 25)', tom: 'neutral' },
  },
]

function nota(lista: readonly Nota[], p: Pacote): Origem | undefined {
  const arquivo = p.arquivo.toLowerCase()
  return lista.find((n) => n.tipo === p.tipo && arquivo.startsWith(n.prefixo))?.origem
}

/** Texto e tom da coluna Origem. */
export function origemDe(p: Pacote): Origem {
  const conhecida = nota(NOTAS, p) ?? (p.ligado ? undefined : nota(NOTAS_DESLIGADO, p))
  if (conhecida) return conhecida
  if (p.origem === 'cobbleverse') {
    return { texto: p.ligado ? 'COBBLEVERSE' : 'COBBLEVERSE · desligado', tom: 'neutral' }
  }
  return { texto: p.clienteTambem ? 'Servidor · cliente também' : 'Servidor', tom: 'brand' }
}

/** Mods ligados que os jogadores também precisam ter. */
export function modsDoCliente(pacotes: readonly Pacote[]): Pacote[] {
  return pacotes.filter((p) => p.tipo === 'mod' && p.ligado && p.clienteTambem)
}

function comVersao(nome: string, versao: string | null): string {
  return versao ? `${nome} ${versao}` : nome
}

/** O que todo jogador precisa no próprio perfil: o modpack e os mods a mais. */
export function itensDoCliente(pacotes: readonly Pacote[], versaoModpack: string | null): string[] {
  return [
    comVersao('COBBLEVERSE', versaoModpack),
    ...modsDoCliente(pacotes).map((p) => comVersao(p.nome, p.versao)),
  ]
}

/** Texto do botão Copiar lista para os amigos. */
export function textoParaAmigos(itens: readonly string[]): string {
  return ['Para entrar no servidor, tenha no seu perfil:', ...itens.map((i) => `- ${i}`)].join('\n')
}

/** Pacotes do tipo da aba que batem com a busca (nome ou arquivo). */
export function filtrar(pacotes: readonly Pacote[], tipo: TipoPacote, busca: string): Pacote[] {
  const termo = busca.trim().toLocaleLowerCase('pt-BR')
  return pacotes.filter(
    (p) =>
      p.tipo === tipo &&
      (!termo ||
        p.nome.toLocaleLowerCase('pt-BR').includes(termo) ||
        p.arquivo.toLocaleLowerCase('pt-BR').includes(termo)),
  )
}

/** Só um `.jar` por vez: devolve o caminho ou a mensagem de erro do toast. */
export function conferirSoltos(
  caminhos: readonly string[],
): { caminho: string } | { erro: string } {
  if (caminhos.length !== 1) return { erro: 'Arraste um arquivo .jar por vez.' }
  const [caminho] = caminhos
  const nome = caminho.split(/[\\/]/).pop() ?? ''
  if (!/^[^.].*\.jar$/i.test(nome) || [...caminho].some((c) => c.charCodeAt(0) < 32)) {
    return { erro: 'Só arquivos .jar podem ser adicionados como mod.' }
  }
  return { caminho }
}
