import type { Backend, Cancelar } from '../contrato'
import { ErroApi } from '../erros'
import type { EventoLog, Eventos, NomeEvento } from '../tipos'
import { MARCA_SIMULADO, propriedadesExemplo } from './dados'

const TAMANHO_MAXIMO_COMANDO = 256

type Ouvintes = { [N in NomeEvento]: Set<(dados: Eventos[N]) => void> }

export interface BackendSimulado extends Backend {
  readonly marca: string
  /** Dispara um evento como se viesse do backend (usado em testes e no modo dev). */
  emitir<N extends NomeEvento>(evento: N, dados: Eventos[N]): void
}

/** Mesmas regras de `servidor::comando::normalizar` no Rust. */
function normalizar(comando: string): string {
  let limpo = comando.trim()
  if (limpo.startsWith('/')) limpo = limpo.slice(1).trim()
  if (!limpo) throw new ErroApi('backend', 'Digite um comando.')
  if ([...limpo].some((c) => (c.codePointAt(0) ?? 0) < 0x20 || c === '\u007f')) {
    throw new ErroApi(
      'backend',
      'O comando não pode ter quebras de linha nem caracteres de controle.',
    )
  }
  if ([...limpo].length > TAMANHO_MAXIMO_COMANDO) {
    throw new ErroApi('backend', `O comando passa de ${TAMANHO_MAXIMO_COMANDO} caracteres.`)
  }
  return limpo
}

/** Mesmas regras de `servidor::log::interpretar` no Rust. */
function interpretar(linha: string): EventoLog | null {
  const separador = linha.indexOf(']: ')
  const msg = (separador >= 0 ? linha.slice(separador + 3) : linha).trim()
  if (msg.endsWith(' joined the game'))
    return { tipo: 'entrou', jogador: msg.slice(0, -' joined the game'.length) }
  if (msg.endsWith(' left the game'))
    return { tipo: 'saiu', jogador: msg.slice(0, -' left the game'.length) }
  if (msg.startsWith('Done (') && msg.includes('For help, type')) return { tipo: 'pronto' }
  if (msg === 'Stopping server') return { tipo: 'parando' }
  return null
}

/** Adaptador simulado: responde com os dados de exemplo, sem tocar em arquivos. Só existe em desenvolvimento. */
export function criarBackendSimulado(): BackendSimulado {
  const ouvintes: Ouvintes = {
    'servidor://estado': new Set(),
    'log://linhas': new Set(),
    'jogadores://mudou': new Set(),
  }
  return {
    modo: 'simulado',
    marca: MARCA_SIMULADO,
    lerPropriedades: async (pasta) => {
      if (!pasta.trim()) throw new ErroApi('backend', 'Informe a pasta do servidor.')
      return { ...propriedadesExemplo }
    },
    validarComando: async (comando) => normalizar(comando),
    interpretarLinhaLog: async (linha) => interpretar(linha),
    definirTituloJanela: async (titulo) => {
      document.title = titulo
    },
    async ouvir(evento, aoReceber): Promise<Cancelar> {
      const lista = ouvintes[evento] as Set<typeof aoReceber>
      lista.add(aoReceber)
      return () => lista.delete(aoReceber)
    },
    emitir(evento, dados) {
      for (const ouvinte of ouvintes[evento] as Set<(d: typeof dados) => void>) ouvinte(dados)
    },
  }
}
