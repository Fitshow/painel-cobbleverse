import { useCallback, useState, type ReactNode } from 'react'

import type {
  AcaoChunky,
  AcaoLedger,
  CentroChunky,
  FiltroLedger,
  NovaSeed,
  OrigemLocalizar,
  ProgressoChunky,
  ResultadoLedger,
  ResultadoLocalizar,
  StatusBlueMap,
  TipoLocalizar,
} from '@/shared/api'
import {
  Autocomplete,
  Badge,
  Button,
  Card,
  CopyButton,
  Field,
  Input,
  ProgressBar,
  Select,
  TypedConfirmModal,
  useAcao,
} from '@/shared/ui'

import {
  ACOES_LEDGER,
  CENTRO_COORDENADAS,
  centroDoForm,
  chunkyEmCurso,
  coordenadas,
  descreverBlueMap,
  descreverChunky,
  descreverLocalizar,
  filtroDoForm,
  FORM_CHUNKY_INICIAL,
  FORM_LEDGER_INICIAL,
  linhasDoLedger,
  MODOS_SEED,
  novaSeed,
  opcoesDeOrigem,
  origemLocalizar,
  origemValida,
  PERIODOS_LEDGER,
  SITUACAO_CHUNKY,
  temErro,
  TIPOS_LOCALIZAR,
  validarChunky,
  validarLedger,
  validarSeed,
  type FormChunky,
  type FormLedger,
  type ModoLedger,
  type ModoSeed,
} from './formato'

import './mundo.css'

export interface TelaMundoProps {
  /** `level-name` do server.properties. */
  mundo: string
  servidorDesligado: boolean
  servidorOnline: boolean
  /** Nomes dos jogadores online. */
  jogadores: readonly string[]
  chunky: ProgressoChunky | null
  blueMap: StatusBlueMap | null
  aoIniciarChunky: (centro: CentroChunky, raio: number) => Promise<void>
  aoAcaoChunky: (acao: AcaoChunky) => Promise<void>
  aoAbrirBlueMap: () => Promise<void>
  catalogo: (tipo: TipoLocalizar) => Promise<string[]>
  aoLocalizar: (
    tipo: TipoLocalizar,
    id: string,
    origem: OrigemLocalizar,
  ) => Promise<ResultadoLocalizar>
  aoBuscarLedger: (
    filtro: FiltroLedger,
    horas: number,
    acoes: AcaoLedger[],
  ) => Promise<ResultadoLedger>
  aoResetar: (confirmacao: string, seed: NovaSeed) => Promise<void>
}

const MOTIVO_OFFLINE = 'Ligue o servidor primeiro.'
/** Quantos resultados do Localizar ficam no registro. */
const MAXIMO_RESULTADOS = 20

/** Área de registro no fim de cada bloco: a mesma altura nos quatro, rolando por dentro. */
function Registro({
  rotulo,
  vazio,
  children,
}: {
  rotulo: string
  vazio: string
  children?: ReactNode
}) {
  return (
    <div className="mundo-registro" role="log" aria-label={rotulo}>
      {children || <p className="mundo-registro-vazio">{vazio}</p>}
    </div>
  )
}

function Chunky({
  progresso,
  jogadores,
  online,
  aoIniciar,
  aoAcao,
}: {
  progresso: ProgressoChunky | null
  jogadores: readonly string[]
  online: boolean
  aoIniciar: TelaMundoProps['aoIniciarChunky']
  aoAcao: TelaMundoProps['aoAcaoChunky']
}) {
  const [form, setForm] = useState<FormChunky>(FORM_CHUNKY_INICIAL)
  const centro = origemValida(form.centro, jogadores, [CENTRO_COORDENADAS])
  const erros = validarChunky({ ...form, centro })
  const emCurso = chunkyEmCurso(progresso)
  const iniciar = useAcao({
    executar: () => aoIniciar(centroDoForm({ ...form, centro }), Number(form.raio.trim())),
    sucesso: 'Pré-geração iniciada.',
    falha: 'Não foi possível iniciar o Chunky',
  })
  const acao = useAcao({
    executar: aoAcao,
    sucesso: (_, a) =>
      a === 'pausar'
        ? 'Pré-geração pausada.'
        : a === 'continuar'
          ? 'Pré-geração retomada.'
          : 'Pré-geração cancelada.',
    falha: 'O Chunky não respondeu',
  })
  const situacao = progresso ? SITUACAO_CHUNKY[progresso.situacao] : null
  const texto = progresso ? descreverChunky(progresso) : null
  const motivo = !online ? MOTIVO_OFFLINE : null

  return (
    <Card
      titulo="Pré-gerar mapa (Chunky)"
      className="mundo-bloco"
      acoes={
        <>
          {situacao && <Badge tom={situacao.tom}>{situacao.rotulo}</Badge>}
          {emCurso ? (
            <>
              {progresso?.situacao === 'pausado' ? (
                <Button
                  tamanho="sm"
                  variante="primary"
                  carregando={acao.carregando}
                  motivoDesabilitado={motivo}
                  onClick={() => void acao.rodar('continuar')}
                >
                  Continuar
                </Button>
              ) : (
                <Button
                  tamanho="sm"
                  carregando={acao.carregando}
                  motivoDesabilitado={motivo}
                  onClick={() => void acao.rodar('pausar')}
                >
                  Pausar
                </Button>
              )}
              <Button
                tamanho="sm"
                variante="ghost"
                motivoDesabilitado={motivo ?? (acao.carregando ? 'Aguarde.' : null)}
                onClick={() => void acao.rodar('cancelar')}
              >
                Cancelar
              </Button>
            </>
          ) : (
            <Button
              tamanho="sm"
              variante="primary"
              carregando={iniciar.carregando}
              motivoDesabilitado={motivo ?? (temErro(erros) ? 'Corrija os campos.' : null)}
              onClick={() => void iniciar.rodar()}
            >
              Iniciar pré-geração
            </Button>
          )}
        </>
      }
    >
      <p className="small muted mundo-dica">
        Gera o terreno antes, para explorar sem lag. Prefira rodar com ninguém online.
      </p>
      <div className="mundo-campos mundo-campos-chunky">
        <Field rotulo="Raio (blocos)" erro={erros.raio}>
          <Input
            inputMode="numeric"
            value={form.raio}
            disabled={emCurso}
            onChange={(e) => setForm((f) => ({ ...f, raio: e.target.value }))}
          />
        </Field>
        <Field rotulo="Centro">
          <Select
            value={centro}
            disabled={emCurso}
            opcoes={opcoesDeOrigem(jogadores, true)}
            onChange={(e) => setForm((f) => ({ ...f, centro: e.target.value }))}
          />
        </Field>
        {centro === CENTRO_COORDENADAS && !emCurso && (
          <>
            <Field rotulo="X" erro={erros.x}>
              <Input
                inputMode="numeric"
                value={form.x}
                onChange={(e) => setForm((f) => ({ ...f, x: e.target.value }))}
              />
            </Field>
            <Field rotulo="Z" erro={erros.z}>
              <Input
                inputMode="numeric"
                value={form.z}
                onChange={(e) => setForm((f) => ({ ...f, z: e.target.value }))}
              />
            </Field>
          </>
        )}
      </div>
      <Registro rotulo="Registro do Chunky" vazio="O progresso da pré-geração aparece aqui.">
        {progresso && texto && progresso.situacao !== 'ocioso' && (
          <div className="mundo-progresso">
            <ProgressBar
              valor={progresso.porcentagem}
              rotulo="Progresso da pré-geração"
              textoValor={texto.feito}
            />
            <div className="mundo-progresso-texto">
              <span>{texto.feito}</span>
              {texto.ritmo && <span>{texto.ritmo}</span>}
            </div>
          </div>
        )}
      </Registro>
    </Card>
  )
}

function BlueMap({
  status,
  aoAbrir,
}: {
  status: StatusBlueMap | null
  aoAbrir: TelaMundoProps['aoAbrirBlueMap']
}) {
  const abrir = useAcao({
    executar: aoAbrir,
    sucesso: null,
    falha: 'Não foi possível abrir o mapa',
  })
  const info = status ? descreverBlueMap(status) : null
  const endereco = status?.instalado ? (status.enderecoAmigos ?? status.enderecoLocal) : null
  return (
    <Card
      titulo="Mapa 3D (BlueMap)"
      className="mundo-bloco"
      acoes={
        <>
          {info && <Badge tom={info.tom}>{info.rotulo}</Badge>}
          {endereco && <CopyButton tamanho="sm" texto={endereco} rotulo="Copiar link" />}
          <Button
            tamanho="sm"
            variante="primary"
            carregando={abrir.carregando}
            motivoDesabilitado={
              status?.respondendo
                ? null
                : status && !status.instalado
                  ? 'O BlueMap está desligado em Mods.'
                  : 'O mapa não está respondendo.'
            }
            onClick={() => void abrir.rodar()}
          >
            Abrir mapa
          </Button>
        </>
      }
    >
      <p className="small muted mundo-dica">
        Mapa do mundo no navegador, para você e os amigos pela rede Radmin.
      </p>
      {status && !status.instalado ? (
        <p className="small muted">
          O mod BlueMap está desligado. Ligue-o na tela Mods e reinicie o servidor para o mapa
          voltar.
        </p>
      ) : status && info ? (
        <div>
          <div className="kv">
            <span>{status.enderecoAmigos ? 'Endereço para os amigos' : 'Endereço'}</span>
            <span className="code">{endereco}</span>
          </div>
          <div className="kv">
            <span>Mapas</span>
            <span className="muted">{info.mapas}</span>
          </div>
        </div>
      ) : (
        <p className="small muted">Não foi possível consultar o BlueMap.</p>
      )}
      <Registro rotulo="Registro do BlueMap" vazio="O andamento da renderização aparece aqui.">
        {status?.instalado && info && (
          <div className="mundo-registro-linha">
            <span>Renderização</span>
            <span>{info.renderizacao}</span>
          </div>
        )}
      </Registro>
    </Card>
  )
}

function Localizar({
  jogadores,
  online,
  catalogo,
  aoLocalizar,
}: {
  jogadores: readonly string[]
  online: boolean
  catalogo: TelaMundoProps['catalogo']
  aoLocalizar: TelaMundoProps['aoLocalizar']
}) {
  const [tipo, setTipo] = useState<TipoLocalizar>('estrutura')
  const [de, setDe] = useState('spawn')
  const [id, setId] = useState('')
  const [ultimo, setUltimo] = useState<{ texto: string; copiar: string | null } | null>(null)
  const [resultados, setResultados] = useState<{ id: number; texto: string }[]>([])
  const origem = origemValida(de, jogadores)
  const opcoes = useCallback(() => catalogo(tipo), [catalogo, tipo])
  const localizar = useAcao({
    executar: (alvo: string) => aoLocalizar(tipo, alvo, origemLocalizar(origem)),
    sucesso: null,
    falha: 'Não foi possível localizar',
  })
  const alvo = id.trim()

  async function rodar(texto = alvo) {
    if (!texto || !online) return
    const r = await localizar.rodar(texto)
    if (r.ok) {
      const descricao = descreverLocalizar(r.valor, texto, origemLocalizar(origem))
      setUltimo({ texto: descricao, copiar: coordenadas(r.valor) })
      setResultados((atual) =>
        [{ id: (atual[0]?.id ?? 0) + 1, texto: descricao }, ...atual].slice(0, MAXIMO_RESULTADOS),
      )
    }
  }

  return (
    <Card
      titulo="Localizar"
      className="mundo-bloco"
      acoes={
        <>
          {ultimo?.copiar && (
            <CopyButton tamanho="sm" texto={ultimo.copiar} rotulo="Copiar coordenadas" />
          )}
          <Button
            tamanho="sm"
            variante="primary"
            carregando={localizar.carregando}
            motivoDesabilitado={!online ? MOTIVO_OFFLINE : alvo ? null : 'Escolha o que procurar.'}
            onClick={() => void rodar()}
          >
            Localizar
          </Button>
        </>
      }
    >
      <p className="small muted mundo-dica">
        Acha o bioma ou a estrutura mais perto do spawn ou de um jogador.
      </p>
      <div className="mundo-campos mundo-campos-localizar">
        <Field rotulo="Tipo">
          <Select
            value={tipo}
            opcoes={TIPOS_LOCALIZAR}
            onChange={(e) => {
              setTipo(e.target.value === 'bioma' ? 'bioma' : 'estrutura')
              setId('')
            }}
          />
        </Field>
        <Field rotulo="A partir de">
          <Select
            value={origem}
            opcoes={opcoesDeOrigem(jogadores, false)}
            onChange={(e) => setDe(e.target.value)}
          />
        </Field>
        <Field rotulo="Nome" dica="Tab completa · Enter localiza">
          <Autocomplete
            valor={id}
            aoMudar={setId}
            opcoes={opcoes}
            aoEnviar={(texto) => void rodar(texto.trim())}
            placeholder={tipo === 'bioma' ? 'ex.: cherry_grove' : 'ex.: village_plains'}
          />
        </Field>
      </div>
      <Registro
        rotulo="Resultados do Localizar"
        vazio="Os resultados aparecem aqui, o mais novo em cima."
      >
        {resultados.length > 0 && (
          <ul className="mundo-registro-lista">
            {resultados.map((r, i) => (
              <li key={r.id} className={i === 0 ? 'mundo-registro-novo' : undefined}>
                {r.texto}
              </li>
            ))}
          </ul>
        )}
      </Registro>
    </Card>
  )
}

function Ledger({
  jogadores,
  online,
  aoBuscar,
}: {
  jogadores: readonly string[]
  online: boolean
  aoBuscar: TelaMundoProps['aoBuscarLedger']
}) {
  const [form, setForm] = useState<FormLedger>(FORM_LEDGER_INICIAL)
  const [acoes, setAcoes] = useState<AcaoLedger[]>(ACOES_LEDGER.map((a) => a.valor))
  const [linhas, setLinhas] = useState<string[] | null>(null)
  const erros = validarLedger(form)
  const buscar = useAcao({
    executar: () => aoBuscar(filtroDoForm(form), Number(form.horas), acoes),
    sucesso: null,
    falha: 'Não foi possível consultar o Ledger',
  })
  const mudar = (campo: keyof FormLedger) => (valor: string) =>
    setForm((f) => ({ ...f, [campo]: valor }))

  async function rodar() {
    const r = await buscar.rodar()
    if (r.ok) setLinhas(linhasDoLedger(r.valor.linhas))
  }

  const motivo = !online
    ? MOTIVO_OFFLINE
    : temErro(erros)
      ? 'Corrija os campos.'
      : acoes.length === 0
        ? 'Escolha ao menos uma ação.'
        : null

  return (
    <Card
      titulo="Quem mexeu aqui? (Ledger)"
      className="mundo-bloco mundo-ledger-bloco"
      acoes={
        <Button
          tamanho="sm"
          variante="primary"
          carregando={buscar.carregando}
          motivoDesabilitado={motivo}
          onClick={() => void rodar()}
        >
          Buscar
        </Button>
      }
    >
      <p className="small muted mundo-dica">
        Mostra quem quebrou, colocou ou pegou blocos e itens.
      </p>
      <div className="mundo-corpo">
        <div className="mundo-campos mundo-campos-ledger">
          <Field rotulo="Buscar por">
            <Select
              value={form.modo}
              opcoes={[
                { valor: 'area', rotulo: 'Área' },
                { valor: 'jogador', rotulo: 'Jogador' },
              ]}
              onChange={(e) => setForm((f) => ({ ...f, modo: e.target.value as ModoLedger }))}
            />
          </Field>
          <Field rotulo="Período">
            <Select
              value={form.horas}
              opcoes={PERIODOS_LEDGER}
              onChange={(e) => mudar('horas')(e.target.value)}
            />
          </Field>
          {form.modo === 'jogador' ? (
            <Field
              rotulo="Jogador"
              erro={form.jogador ? erros.jogador : null}
              className="mundo-ledger-jogador"
            >
              <Autocomplete
                valor={form.jogador}
                aoMudar={mudar('jogador')}
                opcoes={jogadores}
                placeholder="Nome do jogador"
              />
            </Field>
          ) : (
            <>
              <Field rotulo="X" erro={erros.x}>
                <Input
                  inputMode="numeric"
                  value={form.x}
                  onChange={(e) => mudar('x')(e.target.value)}
                />
              </Field>
              <Field rotulo="Y" erro={erros.y}>
                <Input
                  inputMode="numeric"
                  value={form.y}
                  onChange={(e) => mudar('y')(e.target.value)}
                />
              </Field>
              <Field rotulo="Z" erro={erros.z}>
                <Input
                  inputMode="numeric"
                  value={form.z}
                  onChange={(e) => mudar('z')(e.target.value)}
                />
              </Field>
              <Field rotulo="Raio" erro={erros.raio}>
                <Input
                  inputMode="numeric"
                  value={form.raio}
                  onChange={(e) => mudar('raio')(e.target.value)}
                />
              </Field>
            </>
          )}
        </div>
        <div className="mundo-acoes" role="group" aria-labelledby="mundo-acoes-titulo">
          <span id="mundo-acoes-titulo" className="mundo-acoes-titulo">
            Ações
          </span>
          {ACOES_LEDGER.map((a) => (
            <label key={a.valor}>
              <input
                type="checkbox"
                checked={acoes.includes(a.valor)}
                onChange={(e) =>
                  setAcoes((atual) =>
                    e.target.checked ? [...atual, a.valor] : atual.filter((v) => v !== a.valor),
                  )
                }
              />{' '}
              {a.rotulo}
            </label>
          ))}
        </div>
      </div>
      <Registro rotulo="Registro do Ledger" vazio="O resultado da busca aparece aqui.">
        {linhas &&
          (linhas.length ? (
            <ul className="mundo-registro-lista code" aria-label="Resultado do Ledger">
              {linhas.map((linha, i) => (
                <li key={i}>{linha}</li>
              ))}
            </ul>
          ) : (
            <p className="mundo-registro-vazio">Nada registrado nesse período.</p>
          ))}
      </Registro>
    </Card>
  )
}

function ZonaDePerigo({
  mundo,
  desligado,
  aoResetar,
}: {
  mundo: string
  desligado: boolean
  aoResetar: TelaMundoProps['aoResetar']
}) {
  const [aberto, setAberto] = useState(false)
  const [modo, setModo] = useState<ModoSeed>('manter')
  const [seed, setSeed] = useState('')
  const erroSeed = validarSeed(modo, seed)

  function fechar() {
    setAberto(false)
    setModo('manter')
    setSeed('')
  }

  return (
    <section className="card mundo-perigo" aria-labelledby="mundo-perigo-titulo">
      <div className="mundo-perigo-texto">
        <h2 id="mundo-perigo-titulo" className="heading">
          Zona de perigo · Resetar mundo
        </h2>
        <p className="small muted">
          Com o servidor desligado, guarda <span className="code">{mundo}</span> em{' '}
          <span className="code">backups/mundos-antigos/resetados</span>, com os dados do Legendary
          Monuments, e gera um mapa novo no próximo início.
        </p>
      </div>
      <Button
        tamanho="sm"
        variante="danger"
        motivoDesabilitado={desligado ? null : 'Desligue o servidor primeiro.'}
        onClick={() => setAberto(true)}
      >
        Resetar mundo…
      </Button>
      <TypedConfirmModal
        aberto={aberto}
        titulo="Resetar o mundo?"
        descricao={
          <>
            O mundo atual vai para{' '}
            <span className="code">
              backups/mundos-antigos/resetados/{mundo}_antigo_&lt;data&gt;
            </span>{' '}
            e um mapa novo é gerado no próximo início. Os jogadores começam do zero no mundo novo.
          </>
        }
        rotuloConfirmar="Resetar mundo"
        textoEsperado={mundo}
        aoFechar={fechar}
        aoConfirmar={async () => {
          if (erroSeed) throw new Error(erroSeed)
          await aoResetar(mundo, novaSeed(modo, seed))
        }}
      >
        <Field rotulo="Seed do mundo novo">
          <Select
            value={modo}
            opcoes={MODOS_SEED}
            onChange={(e) => setModo(e.target.value as ModoSeed)}
          />
        </Field>
        {modo === 'definir' && (
          <Field rotulo="Seed" erro={seed ? erroSeed : null}>
            <Input mono value={seed} onChange={(e) => setSeed(e.target.value)} />
          </Field>
        )}
      </TypedConfirmModal>
    </section>
  )
}

export function TelaMundo(props: TelaMundoProps) {
  const { jogadores, servidorOnline: online } = props
  return (
    <div className="mundo tela-compacta tela-arejada">
      <div className="mundo-grade">
        <Chunky
          progresso={props.chunky}
          jogadores={jogadores}
          online={online}
          aoIniciar={props.aoIniciarChunky}
          aoAcao={props.aoAcaoChunky}
        />
        <BlueMap status={props.blueMap} aoAbrir={props.aoAbrirBlueMap} />
        <Localizar
          jogadores={jogadores}
          online={online}
          catalogo={props.catalogo}
          aoLocalizar={props.aoLocalizar}
        />
        <Ledger jogadores={jogadores} online={online} aoBuscar={props.aoBuscarLedger} />
      </div>
      <ZonaDePerigo
        mundo={props.mundo}
        desligado={props.servidorDesligado}
        aoResetar={props.aoResetar}
      />
    </div>
  )
}
