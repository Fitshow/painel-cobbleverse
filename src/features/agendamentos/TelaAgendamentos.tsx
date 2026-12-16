import { useEffect, useState } from 'react'

import { normalizarErro, type ConfigVigia, type Tarefa, type TarefaNaTela } from '@/shared/api'
import {
  AcoesDaTela,
  Badge,
  Button,
  Card,
  ConfirmModal,
  DataTable,
  EmptyState,
  ErrorState,
  Field,
  Input,
  LoadingState,
  Select,
  Switch,
  validarNumero,
  type Coluna,
} from '@/shared/ui'

import {
  DIAS_SEMANA,
  descreverMomento,
  descreverQuando,
  descreverRegras,
  descreverResultado,
  descreverTipo,
  formularioVazio,
  MAXIMO_MENSAGEM,
  MAXIMO_NOME,
  MODOS_DIAS,
  paraFormulario,
  TENTATIVAS_MAXIMO,
  TENTATIVAS_MINIMO,
  TIPOS,
  TOM_RESULTADO,
  validarFormulario,
  type ErrosForm,
  type FormTarefa,
  type ModoDias,
  type Tipo,
} from './formato'
import type { DadosAgendamentos, SituacaoAgendamentos } from './useAgendamentos'

import './agendamentos.css'

/** Espera antes de pedir a prévia do comando ao Rust. */
export const ESPERA_PREVIA_MS = 250

export interface TelaAgendamentosProps {
  situacao: SituacaoAgendamentos
  agora: Date
  aoSalvar: (tarefa: Tarefa) => Promise<unknown>
  aoAlternar: (tarefa: TarefaNaTela, ativa: boolean) => void
  aoApagar: (id: number) => Promise<void>
  aoSalvarVigia: (config: ConfigVigia) => Promise<void>
  /** Devolve o comando como vai ser enviado ou falha com o motivo. */
  aoValidarComando: (comando: string) => Promise<string>
  aoTentarDeNovo?: () => void
}

type Previa = { comando: string } & ({ ok: true; envio: string } | { ok: false; erro: string })

function Tabela({
  dados,
  agora,
  editando,
  aoEditar,
  aoAlternar,
}: {
  dados: DadosAgendamentos
  agora: Date
  editando: number | null
  aoEditar: (tarefa: TarefaNaTela) => void
  aoAlternar: (tarefa: TarefaNaTela, ativa: boolean) => void
}) {
  const colunas: readonly Coluna<TarefaNaTela>[] = [
    {
      id: 'tarefa',
      titulo: 'Tarefa',
      valor: (t) => t.nome,
      celula: (t) => (
        <button
          type="button"
          className="agenda-tarefa"
          aria-label={`Editar ${t.nome}`}
          aria-current={editando === t.id ? 'true' : undefined}
          onClick={() => aoEditar(t)}
        >
          <span className="body-strong">{t.nome}</span>
          <span className="caption subtle">{descreverTipo(t)}</span>
        </button>
      ),
    },
    {
      id: 'quando',
      titulo: 'Quando',
      largura: '11rem',
      valor: (t) => descreverQuando(t),
      celula: (t) => <span className="muted">{descreverQuando(t)}</span>,
    },
    {
      id: 'proxima',
      titulo: 'Próxima',
      largura: '9rem',
      valor: (t) => t.proxima ?? '',
      celula: (t) => (
        <span className="muted">{t.ativa ? descreverMomento(t.proxima, agora) : 'Pausada'}</span>
      ),
    },
    {
      id: 'regras',
      titulo: 'Regras',
      valor: (t) => descreverRegras(t),
      celula: (t) => (
        <span className="caption muted agenda-regras" title={descreverRegras(t)}>
          {descreverRegras(t)}
        </span>
      ),
    },
    {
      id: 'ativa',
      titulo: 'Ativa',
      largura: '5rem',
      alinhar: 'fim',
      valor: (t) => (t.ativa ? 1 : 0),
      celula: (t) => (
        <Switch
          rotulo={t.ativa ? `Pausar ${t.nome}` : `Ativar ${t.nome}`}
          ligado={t.ativa}
          aoMudar={(ativa) => aoAlternar(t, ativa)}
        />
      ),
    },
  ]
  return (
    <Card className="agenda-lista" rotulo="Tarefas agendadas">
      <DataTable
        rotulo="Tarefas agendadas"
        colunas={colunas}
        linhas={dados.tarefas}
        chave={(t) => String(t.id)}
        vazio={
          <EmptyState
            titulo="Nenhuma tarefa ainda"
            mensagem="Use Nova tarefa para agendar reinícios, backups, mensagens ou comandos."
          />
        }
      />
    </Card>
  )
}

function Editor({
  inicial,
  aoSalvar,
  aoApagar,
  aoFechar,
  aoValidarComando,
}: {
  inicial: FormTarefa
  aoSalvar: (tarefa: Tarefa) => Promise<unknown>
  aoApagar: (id: number) => Promise<void>
  aoFechar: () => void
  aoValidarComando: (comando: string) => Promise<string>
}) {
  const [form, setForm] = useState(inicial)
  const [erros, setErros] = useState<ErrosForm>({})
  const [erroSalvar, setErroSalvar] = useState<string | null>(null)
  const [salvando, setSalvando] = useState(false)
  const [apagando, setApagando] = useState(false)
  const [previa, setPrevia] = useState<Previa | null>(null)
  const novo = form.id === 0
  const comando = form.tipo === 'comando' ? form.comando.trim() : ''

  useEffect(() => {
    if (!comando) return
    let ativo = true
    const espera = setTimeout(() => {
      aoValidarComando(comando).then(
        (envio) => ativo && setPrevia({ comando, ok: true, envio }),
        (e) => ativo && setPrevia({ comando, ok: false, erro: normalizarErro(e).message }),
      )
    }, ESPERA_PREVIA_MS)
    return () => {
      ativo = false
      clearTimeout(espera)
    }
  }, [comando, aoValidarComando])

  const previaAtual = comando && previa?.comando === comando ? previa : null

  function mudar<K extends keyof FormTarefa>(campo: K, valor: FormTarefa[K]) {
    setForm((f) => ({ ...f, [campo]: valor }))
    setErroSalvar(null)
  }

  function alternarDia(dia: number) {
    setForm((f) => ({
      ...f,
      diasEscolhidos: f.diasEscolhidos.includes(dia)
        ? f.diasEscolhidos.filter((d) => d !== dia)
        : [...f.diasEscolhidos, dia],
    }))
  }

  async function salvar() {
    const { erros: novos, tarefa } = validarFormulario(form)
    setErros(novos)
    if (!tarefa) return
    setSalvando(true)
    setErroSalvar(null)
    try {
      if (tarefa.tipo === 'comando') {
        try {
          tarefa.comando = await aoValidarComando(tarefa.comando)
        } catch (e) {
          setErros({ comando: normalizarErro(e).message })
          return
        }
      }
      await aoSalvar(tarefa)
      aoFechar()
    } catch (e) {
      setErroSalvar(normalizarErro(e).message)
    } finally {
      setSalvando(false)
    }
  }

  return (
    <Card
      className="agenda-editor"
      titulo={novo ? 'Nova tarefa' : `Editar · ${inicial.nome}`}
      acoes={
        <Button tamanho="sm" variante="ghost" aria-label="Fechar" onClick={aoFechar}>
          ✕
        </Button>
      }
    >
      <form
        className="agenda-form"
        noValidate
        onSubmit={(e) => {
          e.preventDefault()
          void salvar()
        }}
      >
        <Field rotulo="Nome" erro={erros.nome}>
          <Input
            value={form.nome}
            maxLength={MAXIMO_NOME * 2}
            placeholder="Reinício diário"
            onChange={(e) => mudar('nome', e.target.value)}
          />
        </Field>
        <Field rotulo="Tipo">
          <Select
            opcoes={TIPOS}
            value={form.tipo}
            onChange={(e) => mudar('tipo', e.target.value as Tipo)}
          />
        </Field>
        {form.tipo === 'mensagem' && (
          <Field rotulo="Mensagem" erro={erros.texto} dica="Vai para o chat com say.">
            <Input
              value={form.texto}
              maxLength={MAXIMO_MENSAGEM * 2}
              onChange={(e) => mudar('texto', e.target.value)}
            />
          </Field>
        )}
        {form.tipo === 'comando' && (
          <Field
            rotulo="Comando"
            erro={erros.comando ?? (previaAtual && !previaAtual.ok ? previaAtual.erro : null)}
          >
            <Input
              mono
              value={form.comando}
              placeholder="chunky start"
              onChange={(e) => mudar('comando', e.target.value)}
            />
          </Field>
        )}
        {previaAtual?.ok && (
          <p className="caption agenda-previa" aria-live="polite">
            Vai enviar: <span className="code">{previaAtual.envio}</span>
          </p>
        )}
        <div className="agenda-linha">
          <Field rotulo="Horário" erro={erros.horario}>
            <Input
              type="time"
              value={form.horario}
              onChange={(e) => mudar('horario', e.target.value)}
            />
          </Field>
          <Field rotulo="Dias" erro={erros.dias}>
            <Select
              opcoes={MODOS_DIAS}
              value={form.modoDias}
              onChange={(e) => mudar('modoDias', e.target.value as ModoDias)}
            />
          </Field>
        </div>
        {form.modoDias === 'escolhidos' && (
          <div className="agenda-dias" role="group" aria-label="Dias da semana">
            {DIAS_SEMANA.map((rotulo, dia) => (
              <Button
                key={rotulo}
                tamanho="sm"
                variante={form.diasEscolhidos.includes(dia) ? 'primary' : 'secondary'}
                aria-pressed={form.diasEscolhidos.includes(dia)}
                onClick={() => alternarDia(dia)}
              >
                {rotulo}
              </Button>
            ))}
          </div>
        )}
        <div className="kv agenda-interruptor">
          <span>Avisar no chat 5 min e 1 min antes</span>
          <Switch
            rotulo="Avisar no chat 5 min e 1 min antes"
            ligado={form.avisar}
            aoMudar={(ligado) => mudar('avisar', ligado)}
          />
        </div>
        <div className="kv agenda-interruptor">
          <span>Pular se houver jogadores online</span>
          <Switch
            rotulo="Pular se houver jogadores online"
            ligado={form.pularComJogadores}
            aoMudar={(ligado) => mudar('pularComJogadores', ligado)}
          />
        </div>
        {erroSalvar && (
          <p className="caption kpi-danger" role="alert">
            {erroSalvar}
          </p>
        )}
        <div className="agenda-botoes">
          {!novo && (
            <Button variante="ghost" className="kpi-danger" onClick={() => setApagando(true)}>
              Apagar
            </Button>
          )}
          <Button variante="secondary" onClick={aoFechar}>
            Cancelar
          </Button>
          <Button variante="primary" type="submit" carregando={salvando}>
            Salvar
          </Button>
        </div>
      </form>
      <ConfirmModal
        aberto={apagando}
        titulo="Apagar tarefa"
        descricao={`A tarefa ${inicial.nome} deixa de rodar e sai da lista.`}
        rotuloConfirmar="Apagar"
        perigoso
        aoConfirmar={async () => {
          await aoApagar(form.id)
          setApagando(false)
          aoFechar()
        }}
        aoFechar={() => setApagando(false)}
      />
    </Card>
  )
}

function SemEdicao() {
  return (
    <Card className="agenda-editor" titulo="Editar tarefa">
      <p className="small muted">
        Escolha uma tarefa na lista para editar, ou use Nova tarefa. As tarefas rodam no horário do
        PC, inclusive com a janela escondida na bandeja.
      </p>
    </Card>
  )
}

function Execucoes({ dados, agora }: { dados: DadosAgendamentos; agora: Date }) {
  return (
    <Card titulo="Últimas execuções" className="agenda-execucoes">
      {dados.execucoes.length === 0 ? (
        <p className="small muted">Nenhuma tarefa rodou ainda.</p>
      ) : (
        <ul className="agenda-execucoes-lista">
          {dados.execucoes.map((e, i) => (
            <li className="kv" key={`${e.quando}-${e.tarefa}-${i}`}>
              <span className="agenda-execucao-nome">
                {e.nome}{' '}
                <span className="caption subtle">· {descreverMomento(e.quando, agora)}</span>
              </span>
              <Badge tom={TOM_RESULTADO[e.resultado]}>{descreverResultado(e)}</Badge>
            </li>
          ))}
        </ul>
      )}
    </Card>
  )
}

function SeTravar({
  inicial,
  aoSalvar,
}: {
  inicial: ConfigVigia
  aoSalvar: (config: ConfigVigia) => Promise<void>
}) {
  const [reiniciar, setReiniciar] = useState(inicial.reiniciar)
  const [texto, setTexto] = useState(String(inicial.maximoPorHora))
  const [salvando, setSalvando] = useState(false)
  const erro = validarNumero(texto, { min: TENTATIVAS_MINIMO, max: TENTATIVAS_MAXIMO, passo: 1 })
  const maximoPorHora = Number(texto)
  const mudou = reiniciar !== inicial.reiniciar || maximoPorHora !== inicial.maximoPorHora
  const motivo = salvando
    ? null
    : erro
      ? 'Corrija o máximo de tentativas.'
      : mudou
        ? null
        : 'Nada mudou.'

  async function salvar() {
    setSalvando(true)
    try {
      await aoSalvar({ reiniciar, maximoPorHora })
    } finally {
      setSalvando(false)
    }
  }

  return (
    <Card
      titulo="Se o servidor travar"
      className="agenda-travar"
      acoes={
        <Button tamanho="sm" carregando={salvando} motivoDesabilitado={motivo} onClick={salvar}>
          Salvar configuração
        </Button>
      }
    >
      <div className="kv agenda-interruptor">
        <span>Reiniciar sozinho</span>
        <Switch rotulo="Reiniciar sozinho" ligado={reiniciar} aoMudar={setReiniciar} />
      </div>
      <Field
        rotulo="Máximo de tentativas por hora"
        erro={erro}
        motivoDesabilitado={reiniciar ? null : 'O reinício automático está desligado.'}
      >
        <Input inputMode="numeric" value={texto} onChange={(e) => setTexto(e.target.value)} />
      </Field>
      <p className="caption subtle agenda-nota">
        Passou do limite? O painel para de tentar e avisa no Windows.
      </p>
    </Card>
  )
}

/** Tela Agendamentos: tarefas, edição, últimas execuções e o que fazer se o servidor travar. */
export function TelaAgendamentos({
  situacao,
  agora,
  aoSalvar,
  aoAlternar,
  aoApagar,
  aoSalvarVigia,
  aoValidarComando,
  aoTentarDeNovo,
}: TelaAgendamentosProps) {
  const [edicao, setEdicao] = useState<{ chave: number; form: FormTarefa } | null>(null)
  const [contador, setContador] = useState(0)

  function abrir(form: FormTarefa) {
    setContador((c) => c + 1)
    setEdicao({ chave: contador + 1, form })
  }

  return (
    <div className="agenda tela-compacta tela-arejada">
      <AcoesDaTela>
        <Button
          variante="primary"
          motivoDesabilitado={situacao.tipo === 'pronto' ? null : 'Carregando as tarefas.'}
          onClick={() => abrir(formularioVazio())}
        >
          Nova tarefa
        </Button>
      </AcoesDaTela>
      {situacao.tipo === 'carregando' && <LoadingState rotulo="Carregando os agendamentos" />}
      {situacao.tipo === 'erro' && (
        <ErrorState
          erro={situacao.erro}
          titulo="Não foi possível ler os agendamentos"
          aoTentarDeNovo={aoTentarDeNovo}
        />
      )}
      {situacao.tipo === 'pronto' && (
        <>
          <div className="agenda-grade agenda-cima">
            <Tabela
              dados={situacao.dados}
              agora={agora}
              editando={edicao?.form.id || null}
              aoEditar={(t) => abrir(paraFormulario(t))}
              aoAlternar={aoAlternar}
            />
            {edicao ? (
              <Editor
                key={edicao.chave}
                inicial={edicao.form}
                aoSalvar={aoSalvar}
                aoApagar={aoApagar}
                aoFechar={() => setEdicao(null)}
                aoValidarComando={aoValidarComando}
              />
            ) : (
              <SemEdicao />
            )}
          </div>
          <div className="agenda-grade agenda-baixo">
            <Execucoes dados={situacao.dados} agora={agora} />
            <SeTravar
              key={JSON.stringify(situacao.dados.vigia)}
              inicial={situacao.dados.vigia}
              aoSalvar={aoSalvarVigia}
            />
          </div>
        </>
      )}
    </div>
  )
}
