import { useState, type ReactNode } from 'react'

import type { CategoriaAviso, ResultadoTesteConfig } from '@/shared/api'
import {
  AcoesDaTela,
  Badge,
  Button,
  Card,
  ConfirmModal,
  ErrorState,
  Field,
  Input,
  LoadingState,
  Modal,
  Select,
  Slider,
  Switch,
  useAcao,
} from '@/shared/ui'
import {
  CORES_MINECRAFT,
  DIFICULDADES,
  gb,
  MODOS_DE_JOGO,
  MOTD_MAXIMO,
  opcoesDistancia,
  ordenarRegras,
  porcentagem,
  ROTULO_AVISO,
  ROTULO_REGRA,
  agruparRegras,
  textoPendentes,
  type ChavePropriedade,
  type FormConfig,
} from './formato'
import type { useConfiguracoes } from './useConfiguracoes'
import './configuracoes.css'

export type TelaConfiguracoesProps = ReturnType<typeof useConfiguracoes>

type Atualizar = (mudar: (form: FormConfig) => FormConfig) => void

/** Tela Configurações: server.properties, game rules, memória, raids, avisos e o Java. */
export function TelaConfiguracoes(p: TelaConfiguracoesProps) {
  if (p.erroCarga)
    return (
      <ErrorState
        titulo="Não foi possível ler as configurações"
        erro={p.erroCarga}
        aoTentarDeNovo={() => void p.recarregar()}
      />
    )
  if (!p.form) return <LoadingState rotulo="Lendo as configurações…" />
  const form = p.form
  const atualizar: Atualizar = (mudar) => p.setForm((f) => (f ? mudar(f) : f))
  return (
    <div className="tela-compacta tela-arejada config-tela">
      <Barra {...p} />
      {p.pendentes.length > 0 && <Pendentes nomes={p.pendentes} aoReiniciar={p.reiniciarAgora} />}
      <div className="config-grade">
        <Jogo form={form} atualizar={atualizar} falha={p.falhas.propriedades} />
        <Memoria form={form} atualizar={atualizar} limites={p.limites} />
        <MundoJogadores
          key={`mundo-${p.versao}`}
          form={form}
          atualizar={atualizar}
          erros={p.erros}
          falha={p.falhas.propriedades}
        />
        <Raids
          key={`raids-${p.versao}`}
          form={form}
          atualizar={atualizar}
          erros={p.erros}
          falha={p.falhas.raids}
        />
        <div className="config-pilha">
          <GameRules
            key={`regras-${p.versao}`}
            form={form}
            atualizar={atualizar}
            erros={p.erros}
            falha={p.falhas.regras}
            alteradas={p.mudancas.filter((m) => m.grupo === 'regras').length}
          />
          <ServidorJava
            key={`java-${p.versao}`}
            form={form}
            atualizar={atualizar}
            erros={p.erros}
            aoTestar={p.testar}
          />
        </div>
        <Avisos form={form} atualizar={atualizar} falha={p.falhas.avisos} />
      </div>
    </div>
  )
}

function Barra(p: TelaConfiguracoesProps) {
  const n = p.mudancas.length
  const motivo =
    n === 0
      ? 'Nenhuma alteração para salvar.'
      : p.invalido
        ? 'Corrija os campos marcados antes de salvar.'
        : null
  return (
    <AcoesDaTela>
      <span
        className={`small config-estado ${n === 0 ? 'config-salvo' : 'config-nao-salvo'}`}
        aria-live="polite"
      >
        {n === 0 ? <Icone nome="ok" /> : <Icone nome="ponto" />}
        {n === 0
          ? 'Tudo salvo.'
          : `${n} ${n === 1 ? 'alteração não salva' : 'alterações não salvas'}.`}
      </span>
      <Button
        variante="ghost"
        motivoDesabilitado={n === 0 ? 'Nenhuma alteração para descartar.' : null}
        onClick={p.descartar}
      >
        Descartar
      </Button>
      <Button
        variante="primary"
        carregando={p.salvando}
        motivoDesabilitado={motivo}
        onClick={() => void p.salvar()}
      >
        Salvar alterações
      </Button>
    </AcoesDaTela>
  )
}

function Pendentes({ nomes, aoReiniciar }: { nomes: string[]; aoReiniciar: () => Promise<void> }) {
  const [confirmar, setConfirmar] = useState(false)
  const reiniciar = useAcao({
    executar: aoReiniciar,
    sucesso: null,
    falha: 'Não foi possível reiniciar o servidor',
  })
  const texto = textoPendentes(nomes)
  return (
    <div className="config-pendentes" role="status">
      <Icone nome="alerta" />
      <span className="config-pendentes-texto">
        <span className="body-strong">{texto.titulo}</span> {texto.detalhe}
      </span>
      <Button
        tamanho="sm"
        variante="secondary"
        carregando={reiniciar.carregando}
        onClick={() => setConfirmar(true)}
      >
        Reiniciar agora
      </Button>
      <ConfirmModal
        aberto={confirmar}
        titulo="Reiniciar o servidor?"
        descricao="Os jogadores conectados saem e o servidor volta em alguns minutos."
        rotuloConfirmar="Reiniciar"
        aoFechar={() => setConfirmar(false)}
        aoConfirmar={async () => {
          setConfirmar(false)
          await reiniciar.rodar()
        }}
      />
    </div>
  )
}

type NomeIcone = 'ok' | 'ponto' | 'alerta' | 'erro'

/** Ícones de traço da tela (decorativos: o texto ao lado já diz o estado). */
function Icone({ nome }: { nome: NomeIcone }) {
  if (nome === 'ponto')
    return (
      <svg className="config-icone" viewBox="0 0 24 24" aria-hidden="true">
        <circle cx="12" cy="12" r="4" fill="currentColor" />
      </svg>
    )
  return (
    <svg
      className="config-icone"
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="2"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
    >
      {nome === 'ok' && (
        <>
          <circle cx="12" cy="12" r="9" />
          <path d="m8.5 12 2.5 2.5 4.5-5" />
        </>
      )}
      {nome === 'alerta' && (
        <>
          <path d="M10.3 4.2 2.6 17.5A2 2 0 0 0 4.3 20.5h15.4a2 2 0 0 0 1.7-3L13.7 4.2a2 2 0 0 0-3.4 0Z" />
          <path d="M12 9.5v4" />
          <path d="M12 17h.01" />
        </>
      )}
      {nome === 'erro' && (
        <>
          <circle cx="12" cy="12" r="9" />
          <path d="m15 9-6 6" />
          <path d="m9 9 6 6" />
        </>
      )}
    </svg>
  )
}

/** Interruptor com nome e explicação, num bloco que inteiro liga e desliga. */
function Opcao({
  titulo,
  descricao,
  ligado,
  aoMudar,
}: {
  titulo: string
  descricao: string
  ligado: boolean
  aoMudar: (ligado: boolean) => void
}) {
  return (
    <div className="config-opcao">
      <span className="config-opcao-texto">
        <span className="body-strong">{titulo}</span>
        <span className="caption subtle">{descricao}</span>
      </span>
      <Switch rotulo={titulo} ligado={ligado} aoMudar={aoMudar} />
    </div>
  )
}

/** Unidade escrita dentro do campo, à direita (ex.: "jogadores", "%"). */
function ComSufixo({ sufixo, children }: { sufixo: string; children: ReactNode }) {
  return (
    <div className="config-sufixo">
      {children}
      <span aria-hidden="true">{sufixo}</span>
    </div>
  )
}

/** Nota do fim do cartão, separada do conteúdo por uma linha. */
function Nota({ children }: { children: ReactNode }) {
  return <p className="caption subtle config-nota">{children}</p>
}

function Falha({ texto }: { texto: string }) {
  return (
    <p className="small config-resultado config-falha" role="alert">
      <Icone nome="erro" />
      {texto}
    </p>
  )
}

interface Bloco {
  form: FormConfig
  atualizar: Atualizar
  falha?: string
}

function mudarPropriedade(atualizar: Atualizar, chave: ChavePropriedade, valor: string) {
  atualizar((f) => ({ ...f, propriedades: { ...f.propriedades, [chave]: valor } }))
}

function Jogo({ form, atualizar, falha }: Bloco) {
  const p = form.propriedades
  return (
    <Card
      titulo="Jogo"
      descricao="Dificuldade, modo e combate entre jogadores."
      className="config-bloco"
    >
      {falha ? (
        <Falha texto={falha} />
      ) : (
        <>
          <div className="config-linha config-linha-2">
            <Field rotulo="Dificuldade">
              <Select
                opcoes={DIFICULDADES}
                value={p.difficulty}
                onChange={(e) => mudarPropriedade(atualizar, 'difficulty', e.target.value)}
              />
            </Field>
            <Field rotulo="Modo de jogo">
              <Select
                opcoes={MODOS_DE_JOGO}
                value={p.gamemode}
                onChange={(e) => mudarPropriedade(atualizar, 'gamemode', e.target.value)}
              />
            </Field>
          </div>
          <div className="config-opcoes">
            <Opcao
              titulo="PvP"
              descricao="Jogadores podem se atacar."
              ligado={p.pvp === 'true'}
              aoMudar={(v) => mudarPropriedade(atualizar, 'pvp', String(v))}
            />
            <Opcao
              titulo="Blocos de comando"
              descricao="Libera os blocos de comando no mundo."
              ligado={p['enable-command-block'] === 'true'}
              aoMudar={(v) => mudarPropriedade(atualizar, 'enable-command-block', String(v))}
            />
          </div>
        </>
      )}
    </Card>
  )
}

function MundoJogadores({
  form,
  atualizar,
  falha,
  erros,
}: Bloco & { erros: Record<string, string> }) {
  const p = form.propriedades
  const motd = [...p.motd].length
  return (
    <Card
      titulo="Mundo e jogadores"
      descricao="Quantos entram e quanto do mundo fica carregado."
      className="config-bloco"
    >
      {falha ? (
        <Falha texto={falha} />
      ) : (
        <>
          <div className="config-linha">
            <Field rotulo="Máximo de jogadores" erro={erros['max-players']}>
              <ComSufixo sufixo="jogadores">
                <Input
                  inputMode="numeric"
                  value={p['max-players']}
                  onChange={(e) => mudarPropriedade(atualizar, 'max-players', e.target.value)}
                />
              </ComSufixo>
            </Field>
            <Field rotulo="Distância de visão">
              <Select
                opcoes={opcoesDistancia(p['view-distance'])}
                value={p['view-distance']}
                onChange={(e) => mudarPropriedade(atualizar, 'view-distance', e.target.value)}
              />
            </Field>
            <Field rotulo="Distância de simulação">
              <Select
                opcoes={opcoesDistancia(p['simulation-distance'])}
                value={p['simulation-distance']}
                onChange={(e) => mudarPropriedade(atualizar, 'simulation-distance', e.target.value)}
              />
            </Field>
          </div>
          <Field
            rotulo="Mensagem do servidor (MOTD)"
            erro={erros.motd}
            className="config-motd"
            dica={
              <>
                <span>Aparece na lista de servidores do jogo.</span>
                <span className={`config-contador${motd > MOTD_MAXIMO * 0.9 ? ' perto' : ''}`}>
                  {motd}/{MOTD_MAXIMO}
                </span>
              </>
            }
          >
            <Input
              value={p.motd}
              maxLength={MOTD_MAXIMO}
              onChange={(e) => mudarPropriedade(atualizar, 'motd', e.target.value)}
            />
          </Field>
        </>
      )}
    </Card>
  )
}

function GameRules({
  form,
  atualizar,
  falha,
  erros,
  alteradas,
}: Bloco & { erros: Record<string, string>; alteradas: number }) {
  const [aberto, setAberto] = useState(false)
  const regras = ordenarRegras(Object.keys(form.regras).map((nome) => ({ nome })))
  const ligadas = regras.filter((r) => form.regras[r.nome] === 'true').length
  const comErro = regras.some((r) => erros[`regra:${r.nome}`])
  const mudar = (nome: string, valor: string) =>
    atualizar((f) => ({ ...f, regras: { ...f.regras, [nome]: valor } }))
  return (
    <Card
      titulo="Game rules"
      descricao="Do datapack Servidor-Regras: monstros, spawns, morte e noite."
      className="config-bloco"
      acoes={
        regras.length > 0 &&
        !falha && (
          <Button tamanho="sm" variante="secondary" onClick={() => setAberto(true)}>
            Ver e editar
          </Button>
        )
      }
    >
      {falha ? (
        <Falha texto={falha} />
      ) : regras.length === 0 ? (
        <p className="small muted">Nenhuma game rule no datapack.</p>
      ) : (
        <div className="config-regras-resumo">
          <div className="config-regras-numeros">
            <span className="small muted">
              {regras.length} regras · {ligadas} ligadas
            </span>
            {alteradas > 0 && (
              <Badge tom="brand">
                {alteradas} {alteradas === 1 ? 'alterada' : 'alteradas'}
              </Badge>
            )}
          </div>
          <div
            className="bar config-regras-barra"
            role="img"
            aria-label={`${ligadas} de ${regras.length} regras ligadas`}
          >
            <span style={{ width: `${(ligadas / regras.length) * 100}%` }} />
          </div>
          {comErro && (
            <span className="field-erro" role="alert">
              Corrija os números das game rules.
            </span>
          )}
        </div>
      )}
      <Modal
        aberto={aberto}
        titulo="Game rules"
        tamanho="xl"
        aoFechar={() => setAberto(false)}
        acoes={
          <>
            <span className="small muted config-regras-nota">
              As mudanças entram em &quot;Salvar alterações&quot;. Com o servidor ligado, o painel
              recarrega os datapacks ao salvar.
            </span>
            <Button variante="primary" onClick={() => setAberto(false)}>
              Concluir
            </Button>
          </>
        }
      >
        {agruparRegras(form.regras).map((grupo) => (
          <section key={grupo.titulo} className="config-grupo-regras" aria-label={grupo.titulo}>
            <h3 className="caption subtle config-grupo-titulo">{grupo.titulo}</h3>
            <ul className="config-lista-regras">
              {grupo.regras.map((nome) => {
                const valor = form.regras[nome]
                const rotulo = ROTULO_REGRA[nome] ?? nome
                const erro = erros[`regra:${nome}`]
                const booleana = valor === 'true' || valor === 'false'
                return (
                  <li key={nome} className="config-regra">
                    <span className="config-regra-nome" title={nome}>
                      {rotulo}
                    </span>
                    {booleana ? (
                      <Switch
                        rotulo={rotulo}
                        ligado={valor === 'true'}
                        aoMudar={(v) => mudar(nome, String(v))}
                      />
                    ) : (
                      <Input
                        className="config-regra-numero"
                        aria-label={rotulo}
                        aria-invalid={Boolean(erro) || undefined}
                        title={erro}
                        inputMode="numeric"
                        value={valor}
                        onChange={(e) => mudar(nome, e.target.value)}
                      />
                    )}
                  </li>
                )
              })}
            </ul>
          </section>
        ))}
        {comErro && (
          <p className="field-erro" role="alert">
            Números das game rules: use valores inteiros de 0 a 1.000.000.
          </p>
        )}
      </Modal>
    </Card>
  )
}

function Memoria({
  form,
  atualizar,
  limites,
}: Bloco & { limites: TelaConfiguracoesProps['limites'] }) {
  const minimo = (limites?.minimoMb ?? 2048) / 1024
  const maximo = Math.max(minimo, Math.floor((limites?.maximoMb ?? 16384) / 1024))
  const marcas = [4, 8, 12, 16].filter((m) => m > minimo && m < maximo)
  return (
    <Card
      titulo="Memória do servidor"
      descricao="Quanto de RAM o servidor pode usar. Vale ao reiniciar."
      className="config-bloco"
      acoes={<span className="title config-memoria-valor">{gb(form.xmxMb)}</span>}
    >
      <Field rotulo="Memória máxima (Xmx)">
        <Slider
          valor={Math.round(form.xmxMb / 1024)}
          aoMudar={(v) => atualizar((f) => ({ ...f, xmxMb: v * 1024 }))}
          min={minimo}
          max={maximo}
          marcas={marcas}
          unidade="GB"
          rotulo="Memória máxima"
        />
      </Field>
      <Nota>
        {limites ? `PC com ${gb(limites.ramTotalMb)}. ` : ''}
        Mais de 16 GB não acelera o servidor e pode causar travadas na coleta de lixo.
      </Nota>
    </Card>
  )
}

function Raids({ form, atualizar, falha, erros }: Bloco & { erros: Record<string, string> }) {
  const estrelas = Object.keys(form.raids)
    .map(Number)
    .sort((a, b) => a - b)
  const erro = estrelas.map((e) => erros[`raid:${e}`]).find(Boolean)
  return (
    <Card
      titulo="Chance de captura nas Raids"
      descricao="Chance de capturar o Pokémon da raid, por número de estrelas."
      className="config-bloco"
    >
      {falha ? (
        <Falha texto={falha} />
      ) : estrelas.length === 0 ? (
        <p className="small muted">Nenhuma raid configurada.</p>
      ) : (
        <>
          <div className="config-raids">
            {estrelas.map((e) => (
              <Field
                key={e}
                rotulo={
                  <>
                    <span className="config-estrela">★</span>
                    {e}
                  </>
                }
                className="config-raid"
              >
                <ComSufixo sufixo="%">
                  <Input
                    inputMode="numeric"
                    aria-label={`Chance de captura com ${e} estrelas (%)`}
                    aria-invalid={Boolean(erros[`raid:${e}`]) || undefined}
                    value={form.raids[e]}
                    onChange={(ev) =>
                      atualizar((f) => ({ ...f, raids: { ...f.raids, [e]: ev.target.value } }))
                    }
                  />
                </ComSufixo>
                <div className="bar config-raid-barra" aria-hidden="true">
                  <span style={{ width: `${porcentagem(form.raids[e])}%` }} />
                </div>
              </Field>
            ))}
          </div>
          {erro && (
            <p className="field-erro" role="alert">
              Chance em %: {erro.charAt(0).toLowerCase() + erro.slice(1)}
            </p>
          )}
          <Nota>De 0 a 100% para cada nível de estrela.</Nota>
        </>
      )}
    </Card>
  )
}

const OPCOES_COR = CORES_MINECRAFT.map((c) => ({ valor: c.codigo, rotulo: c.nome }))
const CODIGOS_COR = new Set(CORES_MINECRAFT.map((c) => c.codigo))

function Avisos({ form, atualizar, falha }: Bloco) {
  const mudar = (id: string, mudanca: Partial<CategoriaAviso>) =>
    atualizar((f) => ({
      ...f,
      avisos: f.avisos.map((a) => (a.id === id ? { ...a, ...mudanca } : a)),
    }))
  return (
    <Card
      titulo="Avisos de spawn no chat"
      descricao="Mensagem no chat quando um Pokémon raro aparece."
      className="config-bloco config-bloco-avisos"
    >
      {falha ? (
        <Falha texto={falha} />
      ) : (
        <>
          <ul className="config-avisos">
            {form.avisos.map((a) => {
              const rotulo = ROTULO_AVISO[a.id] ?? a.id
              return (
                <li key={a.id} className={`config-aviso${a.ligada ? '' : ' desligado'}`}>
                  <Switch
                    rotulo={`Avisar ${rotulo}`}
                    ligado={a.ligada}
                    aoMudar={(ligada) => mudar(a.id, { ligada })}
                  />
                  <span
                    className={`config-aviso-nome${a.id === 'shiny' && a.ligada ? ' arco-iris' : ''}`}
                  >
                    {rotulo}
                  </span>
                  {a.cor === null ? (
                    <span className="caption subtle config-aviso-cor config-aviso-sem-cor">
                      {a.id === 'shiny' ? 'Arco-íris' : 'Cor padrão'}
                    </span>
                  ) : (
                    <span className="config-aviso-cor">
                      {CODIGOS_COR.has(a.cor) && (
                        <span
                          className="config-amostra"
                          aria-hidden="true"
                          style={{ background: `var(--mc-cor-${a.cor})` }}
                        />
                      )}
                      <Select
                        aria-label={`Cor do aviso ${rotulo}`}
                        opcoes={OPCOES_COR}
                        value={a.cor}
                        disabled={!a.ligada}
                        title={a.ligada ? undefined : 'Ligue o aviso para trocar a cor.'}
                        onChange={(e) => mudar(a.id, { cor: e.target.value })}
                      />
                    </span>
                  )}
                </li>
              )
            })}
          </ul>
          <Nota>Mostra Pokémon, bioma e jogador mais próximo. Nunca as coordenadas.</Nota>
        </>
      )}
    </Card>
  )
}

function ServidorJava({
  form,
  atualizar,
  erros,
  aoTestar,
}: Bloco & { erros: Record<string, string>; aoTestar: () => Promise<ResultadoTesteConfig> }) {
  const [resultado, setResultado] = useState<ResultadoTesteConfig | null>(null)
  const testar = useAcao({
    executar: aoTestar,
    sucesso: null,
    falha: 'Não foi possível testar',
  })
  const tudoCerto = resultado && resultado.problemas.length === 0
  return (
    <Card
      titulo="Servidor e Java"
      descricao="Onde o painel encontra o servidor e o Java para ligá-lo."
      className="config-bloco"
      acoes={
        <Button
          tamanho="sm"
          variante="secondary"
          carregando={testar.carregando}
          motivoDesabilitado={erros.java || erros.pasta ? 'Informe os dois caminhos.' : null}
          onClick={async () => {
            const r = await testar.rodar()
            if (r.ok) setResultado(r.valor)
          }}
        >
          Testar
        </Button>
      }
    >
      <div className="config-linha config-linha-caminhos">
        <Field rotulo="Pasta do servidor" erro={erros.pasta}>
          <Input
            mono
            title={form.pasta}
            value={form.pasta}
            onChange={(e) => {
              setResultado(null)
              atualizar((f) => ({ ...f, pasta: e.target.value }))
            }}
          />
        </Field>
        <Field rotulo="Java 21 (java.exe)" erro={erros.java}>
          <Input
            mono
            title={form.java}
            value={form.java}
            onChange={(e) => {
              setResultado(null)
              atualizar((f) => ({ ...f, java: e.target.value }))
            }}
          />
        </Field>
      </div>
      {resultado && (
        <p
          className={`small config-resultado ${tudoCerto ? 'config-ok' : 'config-falha'}`}
          role="status"
        >
          <Icone nome={tudoCerto ? 'ok' : 'erro'} />
          {tudoCerto
            ? `Tudo certo: ${resultado.jarServidor ?? 'servidor'} e Java ${resultado.versaoJava}.`
            : resultado.problemas.join(' ')}
        </p>
      )}
    </Card>
  )
}
