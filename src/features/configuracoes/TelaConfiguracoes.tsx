import { Fragment, useState } from 'react'

import type { CategoriaAviso, ResultadoTesteConfig } from '@/shared/api'
import {
  AcoesDaTela,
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
        <div className="config-coluna">
          <Jogo form={form} atualizar={atualizar} falha={p.falhas.propriedades} />
          <MundoJogadores
            key={`mundo-${p.versao}`}
            form={form}
            atualizar={atualizar}
            erros={p.erros}
            falha={p.falhas.propriedades}
          />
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
        <div className="config-coluna">
          <Memoria form={form} atualizar={atualizar} limites={p.limites} />
          <Raids
            key={`raids-${p.versao}`}
            form={form}
            atualizar={atualizar}
            erros={p.erros}
            falha={p.falhas.raids}
          />
          <Avisos form={form} atualizar={atualizar} falha={p.falhas.avisos} />
        </div>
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
      <span className="small muted" aria-live="polite">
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
      <span>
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

function Falha({ texto }: { texto: string }) {
  return (
    <p className="small config-falha" role="alert">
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
    <Card titulo="Jogo" className="config-bloco">
      {falha ? (
        <Falha texto={falha} />
      ) : (
        <div className="config-linha config-linha-jogo">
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
          <Field rotulo="PvP">
            <Switch
              ligado={p.pvp === 'true'}
              aoMudar={(v) => mudarPropriedade(atualizar, 'pvp', String(v))}
            />
          </Field>
          <Field rotulo="Blocos de comando">
            <Switch
              ligado={p['enable-command-block'] === 'true'}
              aoMudar={(v) => mudarPropriedade(atualizar, 'enable-command-block', String(v))}
            />
          </Field>
        </div>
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
  return (
    <Card titulo="Mundo e jogadores" className="config-bloco">
      {falha ? (
        <Falha texto={falha} />
      ) : (
        <>
          <div className="config-linha">
            <Field rotulo="Máximo de jogadores" erro={erros['max-players']}>
              <Input
                inputMode="numeric"
                value={p['max-players']}
                onChange={(e) => mudarPropriedade(atualizar, 'max-players', e.target.value)}
              />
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
          <Field rotulo="Mensagem do servidor (MOTD)" erro={erros.motd}>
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
      className="config-bloco"
      acoes={<span className="caption subtle">Datapack Servidor-Regras</span>}
    >
      {falha ? (
        <Falha texto={falha} />
      ) : regras.length === 0 ? (
        <p className="small muted">Nenhuma game rule no datapack.</p>
      ) : (
        <div className="config-regras-resumo">
          <span className="small muted">
            {regras.length} regras · {ligadas} ligadas
            {alteradas > 0 && ` · ${alteradas} ${alteradas === 1 ? 'alterada' : 'alteradas'}`}
          </span>
          {comErro && (
            <span className="field-erro" role="alert">
              Corrija os números das game rules.
            </span>
          )}
          <Button tamanho="sm" variante="secondary" onClick={() => setAberto(true)}>
            Ver e editar
          </Button>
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
  return (
    <Card
      titulo="Memória do servidor"
      className="config-bloco"
      acoes={<span className="body-strong">{gb(form.xmxMb)}</span>}
    >
      <Field rotulo="Memória máxima (Xmx)">
        <Slider
          valor={Math.round(form.xmxMb / 1024)}
          aoMudar={(v) => atualizar((f) => ({ ...f, xmxMb: v * 1024 }))}
          min={minimo}
          max={maximo}
          unidade="GB"
          rotulo="Memória máxima"
        />
      </Field>
      <p className="caption subtle">
        {limites ? `PC com ${gb(limites.ramTotalMb)}. ` : ''}
        Mais de 16 GB não acelera o servidor e pode causar travadas na coleta de lixo.
      </p>
    </Card>
  )
}

function Raids({ form, atualizar, falha, erros }: Bloco & { erros: Record<string, string> }) {
  const estrelas = Object.keys(form.raids)
    .map(Number)
    .sort((a, b) => a - b)
  const erro = estrelas.map((e) => erros[`raid:${e}`]).find(Boolean)
  return (
    <Card titulo="Chance de captura nas Raids" className="config-bloco">
      {falha ? (
        <Falha texto={falha} />
      ) : estrelas.length === 0 ? (
        <p className="small muted">Nenhuma raid configurada.</p>
      ) : (
        <>
          <div className="config-raids">
            {estrelas.map((e) => (
              <Field key={e} rotulo={`★${e}`} className="config-raid">
                <Input
                  inputMode="numeric"
                  aria-label={`Chance de captura com ${e} estrelas (%)`}
                  aria-invalid={Boolean(erros[`raid:${e}`]) || undefined}
                  value={form.raids[e]}
                  onChange={(ev) =>
                    atualizar((f) => ({ ...f, raids: { ...f.raids, [e]: ev.target.value } }))
                  }
                />
              </Field>
            ))}
          </div>
          {erro && (
            <p className="field-erro" role="alert">
              Chance em %: {erro.charAt(0).toLowerCase() + erro.slice(1)}
            </p>
          )}
        </>
      )}
    </Card>
  )
}

const OPCOES_COR = CORES_MINECRAFT.map((c) => ({ valor: c.codigo, rotulo: c.nome }))

function Avisos({ form, atualizar, falha }: Bloco) {
  const mudar = (id: string, mudanca: Partial<CategoriaAviso>) =>
    atualizar((f) => ({
      ...f,
      avisos: f.avisos.map((a) => (a.id === id ? { ...a, ...mudanca } : a)),
    }))
  return (
    <Card titulo="Avisos de spawn no chat" className="config-bloco">
      {falha ? (
        <Falha texto={falha} />
      ) : (
        <>
          <div className="config-avisos">
            {form.avisos.map((a) => {
              const rotulo = ROTULO_AVISO[a.id] ?? a.id
              return (
                <Fragment key={a.id}>
                  <Switch
                    rotulo={`Avisar ${rotulo}`}
                    ligado={a.ligada}
                    aoMudar={(ligada) => mudar(a.id, { ligada })}
                  />
                  <span className={a.id === 'shiny' ? 'arco-iris' : undefined}>{rotulo}</span>
                  {a.cor === null ? (
                    <span />
                  ) : (
                    <Select
                      aria-label={`Cor do aviso ${rotulo}`}
                      className="config-aviso-cor"
                      opcoes={OPCOES_COR}
                      value={a.cor}
                      onChange={(e) => mudar(a.id, { cor: e.target.value })}
                    />
                  )}
                </Fragment>
              )
            })}
          </div>
          <p className="caption subtle">
            Mostra Pokémon, bioma e jogador mais próximo. Nunca as coordenadas.
          </p>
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
            value={form.java}
            onChange={(e) => {
              setResultado(null)
              atualizar((f) => ({ ...f, java: e.target.value }))
            }}
          />
        </Field>
      </div>
      {resultado && (
        <p className={`small ${tudoCerto ? 'config-ok' : 'config-falha'}`} role="status">
          {tudoCerto
            ? `Tudo certo: ${resultado.jarServidor ?? 'servidor'} e Java ${resultado.versaoJava}.`
            : resultado.problemas.join(' ')}
        </p>
      )}
    </Card>
  )
}
