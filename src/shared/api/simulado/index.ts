import type { Backend, Cancelar } from '../contrato'
import { ErroApi } from '../erros'
import { LINHAS_RECADO_AMIGOS, MAXIMO_RECADO_AMIGOS, MAXIMO_TITULO_AMIGOS } from '../limites'
import { linkSparkValido } from '../spark'
import type {
  ConfigPainel,
  EstadoServidor,
  EventoLog,
  Eventos,
  NomeEvento,
  ListasJogadores,
  Backup,
  CentroChunky,
  ConfigTextile,
  DestinoTeleporte,
  ModoJogo,
  GameRule,
  ConflitoMod,
  Pacote,
  TextosAmigos,
  EstadoBackup,
  EstadoRelatorioSpark,
  PreviaComando,
  PeriodoMetricas,
  PontoMetricas,
  ProgressoChunky,
  Propriedades,
  ResultadoTesteConfig,
  SituacaoChunky,
  SerieMetricas,
} from '../tipos'
import {
  backupsExemplo,
  gameRulesExemplo,
  pacotesExemplo,
  catalogoExemplo,
  configExemplo,
  historicoExemplo,
  jogadoresExemplo,
  logExemplo,
  MARCA_SIMULADO,
  niveisExemplo,
  propriedadesExemplo,
  resumoExemplo,
} from './dados'
import { criarAgendaSimulada } from './agenda'
import { listasExemplo, semanaExemplo } from './jogadores'
import { criarJogoSimulado } from './jogo'
import { criarDiscordSimulado } from './discord'
import { validarVariasLinhas } from './textos'
import { criarMundoSimulado } from './mundo'

const TAMANHO_MAXIMO_COMANDO = 256

type Ouvintes = { [N in NomeEvento]: Set<(dados: Eventos[N]) => void> }

export interface BackendSimulado extends Backend {
  readonly marca: string
  /** Dispara um evento como se viesse do backend (usado em testes e no modo dev). */
  emitir<N extends NomeEvento>(evento: N, dados: Eventos[N]): void
}

/** Mesmas regras de `servidor::comando::normalizar` no Rust. */
function normalizar(comando: string): string {
  const limpo = comando.replace(/^[\s/]+/, '').trimEnd()
  if (!limpo) throw new ErroApi('backend', 'Digite um comando.')
  // Controle C0, DEL e controle C1 (0x80–0x9f), como `char::is_control` no Rust.
  const controle = (c: string) => {
    const ponto = c.codePointAt(0) ?? 0
    return ponto < 0x20 || (ponto >= 0x7f && ponto <= 0x9f)
  }
  if ([...limpo].some(controle)) {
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

/** Memória do PC no modo simulado (16 GB), para limitar o Xmx como o Rust faz. */
const RAM_SIMULADA_MB = 16384
const RESERVA_SISTEMA_MB = 2048
const MEMORIA_MINIMA_MB = 2048
const MEMORIA_MAXIMA_MB = 16384

/** Caminho absoluto que não é só a raiz (`D:\\x`, `/x`). */
const ABSOLUTO = /^(?:[a-z]:[\\/]|\/)./i

/** "SHA-256" fixo por nome de arquivo no modo simulado: 64 dígitos hexadecimais (FNV-1a). */
function hashSimulado(texto: string): string {
  let h = 0x811c9dc5
  let saida = ''
  while (saida.length < 64) {
    for (const c of `${texto}${saida.length}`) h = Math.imul(h ^ c.charCodeAt(0), 0x01000193)
    saida += (h >>> 0).toString(16).padStart(8, '0')
  }
  return saida
}

function javaValido(java: string): boolean {
  const nome = java.split(/[\\/]/).pop() ?? ''
  return ABSOLUTO.test(java) && (nome.toLowerCase() === 'java.exe' || nome === 'java')
}

/** Mesmas regras de `servidor::config::validar` no Rust (sem tocar no disco). */
function validarConfig(config: ConfigPainel): ConfigPainel {
  const maximo = Math.min(
    Math.max(RAM_SIMULADA_MB - RESERVA_SISTEMA_MB, MEMORIA_MINIMA_MB),
    MEMORIA_MAXIMA_MB,
  )
  const inteiro = (n: unknown) => typeof n === 'number' && Number.isInteger(n)
  if (!ABSOLUTO.test(config.pastaServidor)) {
    throw new ErroApi('backend', 'Escolha uma pasta do servidor que exista.')
  }
  if (!javaValido(config.java)) throw new ErroApi('backend', 'Escolha o java.exe do Java 21.')
  if (!inteiro(config.xmxMb) || config.xmxMb < MEMORIA_MINIMA_MB || config.xmxMb > maximo) {
    throw new ErroApi(
      'backend',
      `A memória máxima precisa ficar entre ${MEMORIA_MINIMA_MB} e ${maximo} MB neste PC.`,
    )
  }
  if (!inteiro(config.xmsMb) || config.xmsMb < MEMORIA_MINIMA_MB || config.xmsMb > config.xmxMb) {
    throw new ErroApi(
      'backend',
      'A memória inicial precisa ficar entre 2048 MB e a memória máxima.',
    )
  }
  if (!inteiro(config.portaRcon) || config.portaRcon < 1024 || config.portaRcon > 65535) {
    throw new ErroApi('backend', 'A porta do RCON precisa ficar entre 1024 e 65535.')
  }
  return { ...config, versao: 1 }
}

function testarConfig(config: ConfigPainel): ResultadoTesteConfig {
  const pastaOk = ABSOLUTO.test(config.pastaServidor)
  const javaOk = javaValido(config.java)
  const problemas: string[] = []
  if (!pastaOk) problemas.push('A pasta do servidor não existe.')
  if (!javaOk) problemas.push('O Java escolhido não respondeu.')
  return {
    pastaOk,
    jarServidor: pastaOk ? 'fabric-server-launch.jar' : null,
    versaoJava: javaOk ? 21 : null,
    problemas,
  }
}

const NOME_JOGADOR = /^[A-Za-z0-9_]{3,16}$/
const LIMITE_HORIZONTAL = 30_000_000

function nomeValido(nome: string) {
  if (!NOME_JOGADOR.test(nome)) {
    throw new ErroApi(
      'backend',
      'Nome de jogador inválido: use de 3 a 16 letras sem acento, números ou _.',
    )
  }
}

/** Mesmas regras de `servidor::chunky::comandos_iniciar` no Rust. */
function validarChunky(centro: CentroChunky, raio: number) {
  if (!Number.isInteger(raio) || raio < 1 || raio > 30_000) {
    throw new ErroApi('backend', 'O raio precisa ficar entre 1 e 30000 blocos.')
  }
  if (centro.tipo === 'jogador') nomeValido(centro.nome)
  if (centro.tipo === 'coordenadas') {
    const dentro = (n: number) =>
      Number.isInteger(n) && n >= -LIMITE_HORIZONTAL && n <= LIMITE_HORIZONTAL
    if (!dentro(centro.x) || !dentro(centro.z)) {
      throw new ErroApi(
        'backend',
        `O centro precisa ficar entre -${LIMITE_HORIZONTAL} e ${LIMITE_HORIZONTAL}.`,
      )
    }
  }
  if (!['spawn', 'jogador', 'coordenadas'].includes(centro.tipo)) {
    throw new ErroApi('backend', 'Centro inválido.')
  }
}

/** A pré-geração simulada leva 60 s. */
const DURACAO_CHUNKY_S = 60

/** Mesmas regras de `comandos::teleporte_itens::montar_teleporte` no Rust. */
function previaTeleporte(jogador: string, destino: DestinoTeleporte): PreviaComando {
  nomeValido(jogador)
  let alvo: string
  if (destino.tipo === 'jogador') {
    nomeValido(destino.nome)
    alvo = destino.nome
  } else {
    const { x, y, z } = destino
    const dentro = (n: number, min: number, max: number) =>
      Number.isInteger(n) && n >= min && n <= max
    if (
      !dentro(x, -LIMITE_HORIZONTAL, LIMITE_HORIZONTAL) ||
      !dentro(z, -LIMITE_HORIZONTAL, LIMITE_HORIZONTAL) ||
      !dentro(y, -64, 320)
    ) {
      throw new ErroApi('backend', 'Coordenadas fora do mundo.')
    }
    alvo = `${x} ${y} ${z}`
  }
  return { comando: `tp ${jogador} ${alvo}`, pilha: null, espacos: null, passaDoInventario: false }
}

/** Mesmo comando de `servidor::comando::gamemode` no Rust. */
const GAMEMODE: Record<ModoJogo, string> = {
  aventura: 'adventure',
  criativo: 'creative',
  sobrevivencia: 'survival',
  espectador: 'spectator',
}

/** Mesmas regras de `montar_dar_item` (a pilha vem de um exemplo simples: tesoura 1, resto 64). */
function previaDarItem(jogador: string, item: string, quantidade: number): PreviaComando {
  nomeValido(jogador)
  if (!catalogoExemplo.item.includes(item)) {
    throw new ErroApi('backend', 'Esse item não está no catálogo do servidor.')
  }
  if (!Number.isInteger(quantidade) || quantidade < 1 || quantidade > 2304) {
    throw new ErroApi('backend', 'O número precisa ficar entre 1 e 2304.')
  }
  const pilha = item.endsWith(':shears') ? 1 : 64
  const espacos = Math.ceil(quantidade / pilha)
  return {
    comando: `give ${jogador} ${item} ${quantidade}`,
    pilha,
    espacos,
    passaDoInventario: espacos > 36,
  }
}

const SEGUNDOS_PERIODO: Record<PeriodoMetricas, number> = { '1h': 3600, '6h': 21600, '24h': 86400 }

/** Série simulada com 720 pontos, variação suave e alguns marcadores. */
function serieSimulada(periodo: PeriodoMetricas, agora: number): SerieMetricas {
  const total = SEGUNDOS_PERIODO[periodo]
  const passo = total / 720
  const pontos: PontoMetricas[] = Array.from({ length: 720 }, (_, i) => {
    const t = agora - total + (i + 1) * passo
    const onda = Math.sin(i / 40)
    return {
      instante: Math.round(t),
      tps: Math.min(20, 19.4 + onda * 0.6),
      mspt: 32 + onda * 10,
      memoriaBytes: Math.round((6.5 + onda * 0.8) * 1024 ** 3),
      cpu: 45 + onda * 20,
    }
  })
  const marcadores = [
    { instante: Math.round(agora - total * 0.8), tipo: 'reinicio', detalhe: null },
    { instante: Math.round(agora - total * 0.5), tipo: 'backup', detalhe: null },
    { instante: Math.round(agora - total * 0.2), tipo: 'entrada', detalhe: 'Visitante' },
  ] as const
  return { pontos, marcadores: marcadores.map((m) => ({ ...m })) }
}

/** Mesmas listas e limites de `servidor::textile` no Rust. */
const INTERVALOS_TEXTILE_S = [3_600, 7_200, 10_800, 14_400, 18_000, 21_600, 43_200, 86_400]

/** Mesmas regras de `servidor::propriedades::EDITAVEIS` no Rust. */
const PROPRIEDADES_EDITAVEIS: Record<string, (v: string) => boolean> = {
  difficulty: (v) => ['peaceful', 'easy', 'normal', 'hard'].includes(v),
  gamemode: (v) => ['survival', 'creative', 'adventure', 'spectator'].includes(v),
  pvp: (v) => v === 'true' || v === 'false',
  'enable-command-block': (v) => v === 'true' || v === 'false',
  'max-players': (v) => /^\d+$/.test(v) && Number(v) >= 1 && Number(v) <= 100,
  'view-distance': (v) => /^\d+$/.test(v) && Number(v) >= 2 && Number(v) <= 32,
  'simulation-distance': (v) => /^\d+$/.test(v) && Number(v) >= 2 && Number(v) <= 32,
  motd: (v) => [...v].length <= 150,
}
const PROPRIEDADES_AO_VIVO = new Set(['difficulty', 'gamemode'])

/** O backup simulado leva 5 s. */
const DURACAO_BACKUP_S = 5
/** Mesma regra de `servidor::backups::validar_comentario` no Rust. */
const COMENTARIO_BACKUP = /^[A-Za-z0-9 _-]{1,32}$/

/** Duração do perfil simulado, como o `--timeout 30` do Rust. */
const DURACAO_SPARK_S = 30

/** Adaptador simulado: responde com os dados de exemplo, sem tocar em arquivos. Só existe em desenvolvimento. */
export function criarBackendSimulado(): BackendSimulado {
  const ouvintes: Ouvintes = {
    'servidor://estado': new Set(),
    'log://linhas': new Set(),
    'jogadores://mudou': new Set(),
    'backup://restauracao': new Set(),
    'tauri://drag-drop': new Set(),
    'painel://fechar': new Set(),
    'painel://sair': new Set(),
    'painel://parar': new Set(),
    'painel://erro': new Set(),
  }
  const emitir = <N extends NomeEvento>(evento: N, dados: Eventos[N]) => {
    for (const ouvinte of ouvintes[evento] as Set<(d: Eventos[N]) => void>) ouvinte(dados)
  }
  let config: ConfigPainel = { ...configExemplo }
  const listas: ListasJogadores = listasExemplo()
  /** Expulsos ou banidos até o servidor reiniciar (saem da lista online). */
  const foraDoJogo = new Set<string>()
  const onlineAgora = () =>
    estado === 'online' ? jogadoresExemplo.filter((j) => !foraDoJogo.has(j.nome)) : []
  const sairDoJogo = (jogador: string) => {
    if (estado !== 'online' || !jogadoresExemplo.some((j) => j.nome === jogador)) return
    foraDoJogo.add(jogador)
    emitir('jogadores://mudou', structuredClone(onlineAgora()))
  }
  let estado: EstadoServidor = 'desligado'
  let sparkDesde: number | null = null
  let propriedades: Propriedades = { ...propriedadesExemplo }
  let gameRules: GameRule[] = gameRulesExemplo.map((r) => ({ ...r }))
  let pacotes: Pacote[] = pacotesExemplo.map((p) => ({ ...p }))
  let textosAmigos: TextosAmigos = { titulo: 'Servidor COBBLEVERSE dos amigos', recado: '' }
  /** Pré-geração simulada: total de chunks, progresso guardado e desde quando está rodando. */
  let chunky: {
    total: number
    feito: number
    rodandoDesde: number | null
    situacao: SituacaoChunky
  } | null = null
  const progressoChunky = (): ProgressoChunky => {
    if (!chunky) {
      return {
        situacao: 'ocioso',
        dimensao: null,
        chunks: 0,
        porcentagem: 0,
        velocidade: null,
        restante: null,
      }
    }
    const agora = Date.now() / 1000
    const fracao = Math.min(
      1,
      chunky.feito +
        (chunky.rodandoDesde === null ? 0 : (agora - chunky.rodandoDesde) / DURACAO_CHUNKY_S),
    )
    if (fracao >= 1 && chunky.situacao === 'rodando') {
      chunky = { ...chunky, feito: 1, rodandoDesde: null, situacao: 'concluido' }
    }
    const rodando = chunky.situacao === 'rodando'
    const faltam = Math.ceil((1 - fracao) * DURACAO_CHUNKY_S)
    return {
      situacao: chunky.situacao,
      dimensao: 'minecraft:overworld',
      chunks: Math.round(chunky.total * fracao),
      porcentagem: Math.round(fracao * 10_000) / 100,
      velocidade: rodando ? Math.round(chunky.total / DURACAO_CHUNKY_S) : null,
      restante: rodando
        ? `0:${String(Math.floor(faltam / 60)).padStart(2, '0')}:${String(faltam % 60).padStart(2, '0')}`
        : null,
    }
  }
  let textile: ConfigTextile = {
    intervaloS: 3_600,
    manter: 10,
    backupAoDesligar: true,
    pularSemJogadores: true,
  }
  let backups: Backup[] = backupsExemplo.map((b) => ({ ...b }))
  let backupManual: { desde: number; comentario: string | null; pronto: boolean } | null = null
  const estadoBackup = (): EstadoBackup => {
    if (!backupManual) return { estado: 'ocioso' }
    const agora = Math.floor(Date.now() / 1000)
    if (agora - backupManual.desde < DURACAO_BACKUP_S) {
      return { estado: 'emAndamento', desde: backupManual.desde }
    }
    const em = backupManual.desde + DURACAO_BACKUP_S
    if (!backupManual.pronto) {
      backupManual.pronto = true
      const criadoEm = new Date(em * 1000).toISOString()
      const sufixo = backupManual.comentario ? `#${backupManual.comentario}` : ''
      backups = [
        {
          arquivo: `${criadoEm.slice(0, 10)}_${criadoEm.slice(11, 19).replaceAll(':', '.')}${sufixo}.zip`,
          criadoEm,
          nome: backupManual.comentario,
          origem: backupManual.comentario ? 'manual' : 'automatico',
          tamanhoBytes: 1_450_000_000,
        },
        ...backups,
      ]
    }
    return { estado: 'concluido', em }
  }
  const relatorioSpark = (): EstadoRelatorioSpark => {
    if (sparkDesde === null) return { estado: 'ocioso' }
    const agora = Math.floor(Date.now() / 1000)
    if (agora - sparkDesde < DURACAO_SPARK_S) {
      return { estado: 'emAndamento', desde: sparkDesde, segundos: DURACAO_SPARK_S }
    }
    return {
      estado: 'pronto',
      link: 'https://spark.lucko.me/simulado',
      em: sparkDesde + DURACAO_SPARK_S,
    }
  }
  let onlineDesde: number | null = null
  const mudar = (novo: EstadoServidor) => {
    estado = novo
    onlineDesde = novo === 'online' ? Date.now() : novo === 'parando' ? onlineDesde : null
    for (const ouvinte of ouvintes['servidor://estado']) ouvinte(novo)
    // Como o rastreio do Rust: os de exemplo entram quando liga e a lista zera quando para.
    if (novo === 'online') emitir('jogadores://mudou', structuredClone(jogadoresExemplo))
    if (novo === 'desligado' || novo === 'travou') emitir('jogadores://mudou', [])
  }
  const ligado = () => estado === 'iniciando' || estado === 'online'
  const agenda = criarAgendaSimulada(normalizar)
  return {
    modo: 'simulado',
    marca: MARCA_SIMULADO,
    lerPropriedades: async (pasta) => {
      if (!pasta.trim()) throw new ErroApi('backend', 'Informe a pasta do servidor.')
      return { ...propriedades }
    },
    chunkyIniciar: async (centro, raio) => {
      validarChunky(centro, raio)
      if (!ligado())
        throw new ErroApi(
          'backend',
          'O servidor não foi iniciado pelo painel e o RCON está desligado.',
        )
      const lado = Math.ceil((2 * raio) / 16)
      chunky = {
        total: lado * lado,
        feito: 0,
        rodandoDesde: Date.now() / 1000,
        situacao: 'rodando',
      }
      return progressoChunky()
    },
    chunkyAcao: async (acao) => {
      if (!ligado())
        throw new ErroApi(
          'backend',
          'O servidor não foi iniciado pelo painel e o RCON está desligado.',
        )
      if (!['pausar', 'continuar', 'cancelar'].includes(acao))
        throw new ErroApi('backend', 'Ação inválida.')
      const atual = progressoChunky()
      if (chunky && atual.situacao !== 'concluido') {
        const feito = atual.porcentagem / 100
        if (acao === 'pausar')
          chunky = { ...chunky, feito, rodandoDesde: null, situacao: 'pausado' }
        if (acao === 'continuar')
          chunky = { ...chunky, feito, rodandoDesde: Date.now() / 1000, situacao: 'rodando' }
        if (acao === 'cancelar')
          chunky = { ...chunky, feito, rodandoDesde: null, situacao: 'cancelado' }
      }
      return progressoChunky()
    },
    estadoChunky: async () => progressoChunky(),
    listarPacotes: async () => pacotes.map((p) => ({ ...p })),
    acessoAmigos: async () => {
      const radmin = '26.10.20.30'
      const porta = Number(propriedades['server-port']) || 25565
      const extras = pacotes.filter((p) => p.tipo === 'mod' && p.ligado && p.clienteTambem)
      const linhas = [
        `Endereço (Radmin VPN): ${radmin}:${porta}`,
        `Mapa: http://${radmin}:8100`,
        'Modpack: COBBLEVERSE 1.8.0',
        ...(extras.length
          ? [
              'Mods a mais para instalar no seu perfil:',
              ...extras.map((p) => `- ${p.nome}${p.versao ? ` ${p.versao}` : ''}`),
            ]
          : ['Nenhum mod a mais para instalar.']),
      ]
      return {
        enderecos: { radmin, local: '192.168.0.10' },
        portas: [
          { ip: radmin, porta, aberta: ligado() },
          { ip: radmin, porta: 8100, aberta: ligado() },
        ],
        portaJogo: porta,
        detalhes: linhas.join('\n'),
        textos: { ...textosAmigos },
      }
    },
    salvarMensagemAmigos: async (titulo: string, recado: string) => {
      const novoTitulo = validarVariasLinhas(titulo, MAXIMO_TITULO_AMIGOS, 1)
      const novoRecado = recado.trim()
        ? validarVariasLinhas(recado, MAXIMO_RECADO_AMIGOS, LINHAS_RECADO_AMIGOS)
        : ''
      textosAmigos = { titulo: novoTitulo, recado: novoRecado }
      return { ...textosAmigos }
    },
    alternarPacote: async (tipo, arquivo, ligar) => {
      if (estado !== 'desligado' && estado !== 'travou') {
        throw new ErroApi(
          'backend',
          'Desligue o servidor antes de ligar ou desligar mods e datapacks.',
        )
      }
      const atual = pacotes.find((p) => p.tipo === tipo && p.arquivo === arquivo)
      if (!atual) throw new ErroApi('backend', 'Escolha um arquivo da lista.')
      if (atual.ligado === ligar) throw new ErroApi('backend', 'Esse arquivo não está mais lá.')
      pacotes = pacotes.map((p) => (p === atual ? { ...p, ligado: ligar } : p))
    },
    adicionarMod: async (caminho, sha256Confirmado) => {
      if (estado !== 'desligado' && estado !== 'travou') {
        throw new ErroApi('backend', 'Desligue o servidor antes de adicionar mods.')
      }
      const original = caminho.split(/[\\/]/).pop() ?? ''
      if (!/\.jar$/i.test(original)) throw new ErroApi('backend', 'Arraste um arquivo .jar.')
      const semExtensao = original
        .slice(0, -4)
        .replace(/[^A-Za-z0-9._+-]/g, '_')
        .replace(/^\.+/, '')
      if (!semExtensao) throw new ErroApi('backend', 'Arraste um arquivo .jar.')
      const arquivo = `${semExtensao}.jar`
      const [prefixo = '', versao = '1.0.0'] = semExtensao.split('-')
      const id = prefixo.toLowerCase()
      const novo = {
        id,
        nome: prefixo,
        versao,
        arquivo,
        tamanho: 1_572_864,
        sha256: hashSimulado(original),
      }
      const mods = pacotes.filter((p) => p.tipo === 'mod')
      const conflitos: ConflitoMod[] = mods
        .filter((p) => p.arquivo.toLowerCase().startsWith(`${id}-`))
        .map((p) => ({ tipo: 'mesmoId' as const, arquivo: p.arquivo, versao: p.versao }))
      if (
        mods.some((p) => p.ligado && p.arquivo === arquivo) &&
        !conflitos.some((c) => c.arquivo === arquivo)
      ) {
        conflitos.push({ tipo: 'mesmoNome', arquivo })
      }
      if (sha256Confirmado === null) return { novo, conflitos, gravado: false }
      if (sha256Confirmado !== novo.sha256) {
        throw new ErroApi('backend', 'O arquivo mudou depois da conferência. Solte o .jar de novo.')
      }
      const substituidos = new Set(conflitos.map((c) => c.arquivo))
      pacotes = [
        ...pacotes.filter((p) => p.tipo !== 'mod' || !substituidos.has(p.arquivo)),
        {
          tipo: 'mod',
          arquivo,
          nome: prefixo,
          versao,
          origem: 'servidor',
          ligado: true,
          clienteTambem: true,
        },
      ]
      return { novo, conflitos, gravado: true }
    },
    buscarLedger: async (filtro, horas, acoes) => {
      if (!Number.isInteger(horas) || horas < 1 || horas > 720) {
        throw new ErroApi('backend', 'O período precisa ficar entre 1 e 720 horas.')
      }
      const ids: Record<string, string> = {
        quebrouBloco: 'block-break',
        colocouBloco: 'block-place',
        tirouItem: 'item-remove',
        posItem: 'item-insert',
        matouEntidade: 'entity-kill',
      }
      const parametros = [...new Set(acoes)].map((a) => {
        if (!Object.hasOwn(ids, a)) throw new ErroApi('backend', 'Ação inválida.')
        return `action:${ids[a]}`
      })
      parametros.push(`after:${horas}h`)
      let comando: string
      if (filtro.tipo === 'jogador') {
        nomeValido(filtro.nome)
        comando = `ledger search source:${filtro.nome} ${parametros.join(' ')}`
      } else if (filtro.tipo === 'area') {
        const { x, y, z, raio } = filtro
        const inteiro = (n: number, min: number, max: number) =>
          Number.isInteger(n) && n >= min && n <= max
        if (
          !inteiro(x, -LIMITE_HORIZONTAL, LIMITE_HORIZONTAL) ||
          !inteiro(z, -LIMITE_HORIZONTAL, LIMITE_HORIZONTAL) ||
          !inteiro(y, -64, 320) ||
          !inteiro(raio, 1, 100)
        ) {
          throw new ErroApi('backend', 'Coordenadas ou raio fora do limite.')
        }
        comando = `execute in minecraft:overworld positioned ${x} ${y} ${z} run ledger search range:${raio} ${parametros.join(' ')}`
      } else {
        throw new ErroApi('backend', 'Filtro inválido.')
      }
      if (!ligado()) {
        throw new ErroApi(
          'backend',
          'O servidor não foi iniciado pelo painel e o RCON está desligado.',
        )
      }
      return {
        comando,
        linhas: [
          '----- Ledger -----',
          '5m Fulano1 broke minecraft:stone (12, 64, -30)',
          '12m Visitante placed cobblemon:pc (40, 70, 8)',
        ],
      }
    },
    localizar: async (tipo, id, origem) => {
      const catalogo = tipo === 'bioma' ? catalogoExemplo.bioma : catalogoExemplo.estrutura
      if (!catalogo.includes(id)) {
        throw new ErroApi('backend', `Esse ${tipo} não está no catálogo do servidor.`)
      }
      if (origem.tipo === 'jogador') nomeValido(origem.nome)
      else if (origem.tipo !== 'spawn') throw new ErroApi('backend', 'Origem inválida.')
      if (!ligado()) {
        throw new ErroApi(
          'backend',
          'O servidor não foi iniciado pelo painel e o RCON está desligado.',
        )
      }
      const palavra = tipo === 'bioma' ? 'biome' : 'structure'
      const locate = `locate ${palavra} ${id}`
      const comando = origem.tipo === 'jogador' ? `execute at ${origem.nome} run ${locate}` : locate
      const achou = !id.includes('end_city')
      return {
        achou,
        x: achou ? -1248 : null,
        y: achou && tipo === 'bioma' ? 64 : null,
        z: achou ? 832 : null,
        distancia: achou ? 1475 : null,
        comando,
      }
    },
    abrirBlueMap: async () => {},
    statusBlueMap: async () => ({
      instalado: true,
      respondendo: ligado(),
      mapas: ligado() ? ['world', 'world_the_nether', 'world_the_end'] : [],
      renderizacao: ligado() ? 'renderizando' : 'desconhecido',
      tarefas: ligado() ? 4 : null,
      enderecoLocal: 'http://127.0.0.1:8100',
      enderecoAmigos: 'http://26.10.20.30:8100',
    }),
    listarGameRules: async () => gameRules.map((r) => ({ ...r })),
    salvarGameRules: async (mudancas) => {
      for (const [nome, valor] of Object.entries(mudancas)) {
        const atual = gameRules.find((r) => r.nome === nome)
        if (!atual) {
          throw new ErroApi('backend', `A game rule ${nome} não está no datapack Servidor-Regras.`)
        }
        const numeroBom = typeof valor === 'number' && Number.isInteger(valor) && valor >= 0
        if (typeof valor !== typeof atual.valor || (typeof valor === 'number' && !numeroBom)) {
          throw new ErroApi('backend', `Valor de tipo errado para a game rule ${nome}.`)
        }
      }
      const alteradas = gameRules
        .filter((r) => Object.hasOwn(mudancas, r.nome) && mudancas[r.nome] !== r.valor)
        .map((r) => r.nome)
        .sort()
      gameRules = gameRules.map((r) =>
        Object.hasOwn(mudancas, r.nome) ? { ...r, valor: mudancas[r.nome] } : r,
      )
      return { alteradas, recarregado: alteradas.length > 0 && ligado() }
    },
    salvarPropriedades: async (mudancas) => {
      const validadas: Propriedades = {}
      for (const [chave, valor] of Object.entries(mudancas)) {
        const regra = Object.hasOwn(PROPRIEDADES_EDITAVEIS, chave)
          ? PROPRIEDADES_EDITAVEIS[chave]
          : undefined
        if (!regra)
          throw new ErroApi('backend', `A chave ${chave} não pode ser editada pelo painel.`)
        // eslint-disable-next-line no-control-regex
        if (/[\u0000-\u001f\u007f]/.test(valor)) {
          throw new ErroApi('backend', `O valor de ${chave} não pode ter quebra de linha.`)
        }
        if (!regra(valor.trim())) throw new ErroApi('backend', `Valor inválido para ${chave}.`)
        validadas[chave] = valor.trim()
      }
      const alteradas = Object.keys(validadas)
        .filter((chave) => propriedades[chave] !== validadas[chave])
        .sort()
      propriedades = { ...propriedades, ...validadas }
      return {
        alteradas,
        precisaReiniciar: ligado() ? alteradas.filter((c) => !PROPRIEDADES_AO_VIVO.has(c)) : [],
      }
    },
    validarComando: async (comando) => normalizar(comando),
    interpretarLinhaLog: async (linha) => interpretar(linha),
    obterConfig: async () => ({ ...config }),
    salvarConfig: async (nova) => {
      config = validarConfig(nova)
      return { ...config }
    },
    testarConfig: async (alvo) => testarConfig(alvo),
    limitesMemoria: async () => ({
      ramTotalMb: RAM_SIMULADA_MB,
      minimoMb: MEMORIA_MINIMA_MB,
      maximoMb: Math.min(
        MEMORIA_MAXIMA_MB,
        Math.max(MEMORIA_MINIMA_MB, RAM_SIMULADA_MB - RESERVA_SISTEMA_MB),
      ),
    }),
    niveisAcoes: async () => ({ ...niveisExemplo }),
    iniciarServidor: async () => {
      if (estado !== 'desligado' && estado !== 'travou') {
        throw new ErroApi('backend', 'O servidor já está ligado ou ligando.')
      }
      foraDoJogo.clear()
      mudar('iniciando')
      mudar('online')
    },
    ...agenda,
    ...criarJogoSimulado(),
    ...criarDiscordSimulado(),
    ...criarMundoSimulado(() => estado === 'desligado' || estado === 'travou'),
    escolherAoFechar: async (escolha) => {
      if (escolha !== 'bandeja' && escolha !== 'sair') {
        throw new ErroApi('backend', 'Escolha inválida para o fechar da janela.')
      }
    },
    // No navegador não há bandeja nem processo para encerrar: só para o servidor simulado.
    sairDoPainel: async (pararServidor) => {
      if (pararServidor && ligado()) {
        mudar('parando')
        mudar('desligado')
      }
    },
    pararServidor: async () => {
      if (estado === 'parando') throw new ErroApi('backend', 'O servidor já está parando.')
      if (!ligado()) throw new ErroApi('backend', 'O servidor não está ligado.')
      mudar('parando')
      mudar('desligado')
      return true
    },
    forcarParada: async (confirmado) => {
      if (confirmado !== true) {
        throw new ErroApi('backend', 'Confirme para forçar a parada do servidor.')
      }
      if (!ligado() && estado !== 'parando') {
        throw new ErroApi('backend', 'O servidor não está ligado.')
      }
      if (estado !== 'parando') mudar('parando')
      mudar('desligado')
    },
    enviarComando: async (comando) => {
      const limpo = normalizar(comando)
      if (estado !== 'online') throw new ErroApi('backend', 'O servidor não está ligado.')
      const [nome] = limpo.split(' ')
      if (nome === 'list') {
        return `There are ${jogadoresExemplo.length} of a max of 10 players online: ${jogadoresExemplo.map((j) => j.nome).join(', ')}`
      }
      if (nome === 'save-all') return 'Saved the game'
      return `Comando simulado: ${limpo}`
    },
    enderecosRede: async () => ({ radmin: '26.12.34.56', local: '192.168.1.42' }),
    jogadoresOnline: async () => {
      const jogadores = structuredClone(onlineAgora())
      return { jogadores, maximo: 10, picoHoje: jogadoresExemplo.length }
    },
    historicoSessoes: async () => semanaExemplo(),
    sessoesJogador: async (jogador) => {
      nomeValido(jogador)
      const resumo = semanaExemplo().find((s) => s.nome.toLowerCase() === jogador.toLowerCase())
      if (!resumo) return []
      const segunda = new Date()
      segunda.setHours(0, 0, 0, 0)
      segunda.setDate(segunda.getDate() - ((segunda.getDay() + 6) % 7))
      // Segunda às 19:00 (até 2 h) e o resto na terça às 20:00.
      const sessao = (dias: number, hora: number, minutos: number) => {
        const d = new Date(segunda)
        d.setDate(d.getDate() + dias)
        const entrada = Math.floor(d.getTime() / 1000) + hora * 3600
        const dia = [
          d.getFullYear(),
          String(d.getMonth() + 1).padStart(2, '0'),
          String(d.getDate()).padStart(2, '0'),
        ].join('-')
        return { dia, entrada, saida: entrada + minutos * 60, minutos }
      }
      const primeira = Math.min(resumo.minutosSemana, 120)
      const resto = resumo.minutosSemana - primeira
      return resto > 0 ? [sessao(0, 19, primeira), sessao(1, 20, resto)] : [sessao(0, 19, primeira)]
    },
    listasJogadores: async () => structuredClone(listas),
    acaoJogador: async (acao, jogador, motivo) => {
      if (!/^[A-Za-z0-9_]{3,16}$/.test(jogador)) {
        throw new ErroApi(
          'backend',
          'Nome de jogador inválido: use de 3 a 16 letras sem acento, números ou _.',
        )
      }
      const texto = motivo?.trim() ?? ''
      if (
        texto &&
        (texto.length > 200 || [...texto].some((c) => (c.codePointAt(0) ?? 0) < 0x20 || c === '§'))
      ) {
        throw new ErroApi(
          'backend',
          'O motivo não pode ter quebras de linha, códigos de cor nem passar de 200 caracteres.',
        )
      }
      const tirar = <T extends { nome: string }>(lista: T[]): T[] =>
        lista.filter((j) => j.nome !== jogador)
      const entrada = { nome: jogador, uuid: '' }
      switch (acao) {
        case 'whitelist_adicionar':
          listas.whitelist = [...tirar(listas.whitelist), entrada]
          break
        case 'whitelist_remover':
          listas.whitelist = tirar(listas.whitelist)
          break
        case 'op':
          listas.ops = [...tirar(listas.ops), entrada]
          break
        case 'deop':
          listas.ops = tirar(listas.ops)
          break
        case 'ban':
          // Banido perde o operador e sai da whitelist, como no backend.
          listas.banidos = [
            ...tirar(listas.banidos),
            { nome: jogador, motivo: texto || null, desde: null },
          ]
          listas.ops = tirar(listas.ops)
          listas.whitelist = tirar(listas.whitelist)
          sairDoJogo(jogador)
          break
        case 'pardon':
          // O Unban devolve à whitelist.
          listas.banidos = tirar(listas.banidos)
          listas.whitelist = [...tirar(listas.whitelist), entrada]
          break
        case 'kick':
          if (estado !== 'online') {
            throw new ErroApi('backend', 'Kick só com o servidor ligado.')
          }
          sairDoJogo(jogador)
          break
        default:
          throw new ErroApi('backend', 'Ação de jogador inválida.')
      }
      return `Comando simulado: ${acao} ${jogador}`
    },
    previaTeleporte: async (jogador, destino) => previaTeleporte(jogador, destino),
    teleportar: async (jogador, destino) =>
      `Comando simulado: ${previaTeleporte(jogador, destino).comando}`,
    previaDarItem: async (jogador, item, quantidade) => previaDarItem(jogador, item, quantidade),
    metricasAtuais: async () => {
      if (estado !== 'online') return null
      const serie = serieSimulada('1h', Math.floor(Date.now() / 1000))
      return serie.pontos[serie.pontos.length - 1]
    },
    serieMetricas: async (periodo) => {
      if (!Object.hasOwn(SEGUNDOS_PERIODO, periodo)) {
        throw new ErroApi('backend', 'Período inválido: use 1h, 6h ou 24h.')
      }
      return serieSimulada(periodo, Math.floor(Date.now() / 1000))
    },
    gerarRelatorioSpark: async () => {
      if (estado !== 'online') {
        throw new ErroApi('backend', 'Ligue o servidor pelo painel para gerar o relatório.')
      }
      if (relatorioSpark().estado === 'emAndamento') {
        throw new ErroApi('backend', 'Já há um relatório em andamento. Espere ele terminar.')
      }
      sparkDesde = Math.floor(Date.now() / 1000)
      return relatorioSpark()
    },
    estadoRelatorioSpark: async () => relatorioSpark(),
    listarBackups: async () => backups.map((b) => ({ ...b })),
    espacoBackups: async () => ({
      livreBytes: 120 * 1024 ** 3,
      totalBytes: 500 * 1024 ** 3,
      usadoBytes: backups.reduce((soma, b) => soma + b.tamanhoBytes, 0),
      poucoEspaco: false,
    }),
    fazerBackup: async (comentario) => {
      const limpo = comentario?.trim() ?? ''
      if (limpo && !COMENTARIO_BACKUP.test(limpo)) {
        throw new ErroApi(
          'backend',
          'Comentário inválido: use até 32 letras sem acento, números, espaço, _ ou -.',
        )
      }
      if (estado !== 'online') {
        throw new ErroApi(
          'backend',
          'O servidor não foi iniciado pelo painel e o RCON está desligado.',
        )
      }
      if (estadoBackup().estado === 'emAndamento') {
        throw new ErroApi('backend', 'Já há um backup em andamento. Espere ele terminar.')
      }
      backupManual = {
        desde: Math.floor(Date.now() / 1000),
        comentario: limpo || null,
        pronto: false,
      }
      return estadoBackup()
    },
    estadoBackup: async () => estadoBackup(),
    apagarBackup: async (arquivo) => {
      if (!backups.some((b) => b.arquivo === arquivo)) {
        throw new ErroApi('backend', 'Escolha um arquivo de backup da lista.')
      }
      backups = backups.filter((b) => b.arquivo !== arquivo)
    },
    abrirPastaBackups: async () => {},
    restaurarBackup: async (arquivo) => {
      const backup = backups.find((b) => b.arquivo === arquivo)
      if (!backup || !arquivo.endsWith('.zip')) {
        throw new ErroApi('backend', 'Só backups .zip da lista podem ser restaurados.')
      }
      if (estado !== 'desligado' && estado !== 'travou') {
        throw new ErroApi('backend', 'Desligue o servidor antes de restaurar um backup.')
      }
      const total = backup.tamanhoBytes
      for (const parte of [0, 0.25, 0.5, 0.75, 1]) {
        emitir('backup://restauracao', { feitoBytes: Math.round(total * parte), totalBytes: total })
      }
      return {
        mundoAnterior: 'backups/mundos-antigos/antes-de-restaurar/world_antes_restaurar_simulado',
      }
    },
    obterConfigTextile: async () => ({ ...textile }),
    salvarConfigTextile: async (config) => {
      if (!INTERVALOS_TEXTILE_S.includes(config.intervaloS)) {
        throw new ErroApi(
          'backend',
          'Intervalo inválido: use 1, 2, 3, 4, 5, 6 ou 12 horas, ou uma vez por dia.',
        )
      }
      if (!Number.isInteger(config.manter) || config.manter < 1 || config.manter > 100) {
        throw new ErroApi('backend', 'Quantos manter precisa ficar entre 1 e 100.')
      }
      textile = {
        intervaloS: config.intervaloS,
        manter: config.manter,
        backupAoDesligar: Boolean(config.backupAoDesligar),
        pularSemJogadores: Boolean(config.pularSemJogadores),
      }
      return 'Configuração do Textile Backup salva. Vale a partir do próximo início do servidor.'
    },
    abrirRelatorioSpark: async () => {
      const relatorio = relatorioSpark()
      if (relatorio.estado !== 'pronto' || !linkSparkValido(relatorio.link)) {
        throw new ErroApi('backend', 'Nenhum relatório pronto para abrir.')
      }
      window.open(relatorio.link, '_blank', 'noopener,noreferrer')
    },
    darItem: async (jogador, item, quantidade) =>
      `Comando simulado: ${previaDarItem(jogador, item, quantidade).comando}`,
    definirModoJogo: async (jogador, modo) => {
      nomeValido(jogador)
      if (!Object.hasOwn(GAMEMODE, modo)) throw new ErroApi('backend', 'Modo de jogo inválido.')
      if (estado !== 'online') {
        throw new ErroApi('backend', 'O modo de jogo só muda com o servidor ligado.')
      }
      return `Comando simulado: gamemode ${GAMEMODE[modo]} ${jogador}`
    },
    definirWhitelist: async (ligada) => {
      propriedades = { ...propriedades, 'white-list': String(ligada) }
      return `Whitelist ${ligada ? 'ligada' : 'desligada'} (simulado)`
    },
    catalogo: async (tipo) => {
      if (!Object.hasOwn(catalogoExemplo, tipo)) {
        throw new ErroApi('backend', 'Tipo de catálogo inválido: use item, bioma ou estrutura.')
      }
      return [...catalogoExemplo[tipo]]
    },
    resumoInicio: async () => ({
      ...resumoExemplo,
      versoes: { ...resumoExemplo.versoes },
      memoriaUsadaBytes: estado === 'online' ? resumoExemplo.memoriaUsadaBytes : null,
      ultimoBackup: resumoExemplo.ultimoBackup && { ...resumoExemplo.ultimoBackup },
    }),
    listarHistorico: async (limite) => {
      const n = Number.isInteger(limite) ? Math.min(Math.max(limite, 1), 1000) : 1
      return historicoExemplo.slice(0, n).map((acao) => ({ ...acao }))
    },
    linhasRecentes: async (limite) => {
      const n = Number.isInteger(limite) ? Math.min(Math.max(limite, 1), 5000) : 1
      return logExemplo.slice(-n).map((linha) => ({ ...linha }))
    },
    estadoServidor: async () => ({
      estado,
      segundosLigado: onlineDesde === null ? null : Math.floor((Date.now() - onlineDesde) / 1000),
    }),
    definirTituloJanela: async (titulo) => {
      document.title = titulo
    },
    async ouvir(evento, aoReceber): Promise<Cancelar> {
      const lista = ouvintes[evento] as Set<typeof aoReceber>
      lista.add(aoReceber)
      return () => lista.delete(aoReceber)
    },
    emitir,
  }
}
