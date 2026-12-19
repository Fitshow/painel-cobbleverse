import { useState } from 'react'

import type { ConflitoMod, Pacote, ResultadoNovoMod, TipoPacote } from '@/shared/api'
import {
  AcoesDaTela,
  Badge,
  Card,
  ConfirmModal,
  CopyButton,
  DataTable,
  EmptyState,
  ErrorState,
  Input,
  LoadingState,
  Switch,
  Tabs,
  formatarNumero,
  type Coluna,
} from '@/shared/ui'

import { filtrar, itensDoCliente, origemDe, textoParaAmigos } from './rotulos'

import './mods.css'

export interface DadosMods {
  pacotes: Pacote[]
  /** Versão do COBBLEVERSE instalada, se conhecida. */
  versaoModpack: string | null
}

export type SituacaoMods =
  { tipo: 'carregando' } | { tipo: 'erro'; erro: unknown } | { tipo: 'pronto'; dados: DadosMods }

export interface TelaModsProps {
  situacao: SituacaoMods
  /** Ligar, desligar e adicionar só com o servidor desligado. */
  servidorDesligado: boolean
  /** Um `.jar` está sendo conferido e copiado. */
  adicionando: boolean
  /** `.jar` conferido esperando confirmação (nome, tamanho, SHA-256 e conflitos). */
  pendente: ResultadoNovoMod | null
  aoAlternar: (pacote: Pacote, ligar: boolean) => void
  aoConfirmar: () => Promise<void>
  aoCancelar: () => void
  aoTentarDeNovo?: () => void
}

const ABAS = [
  { id: 'mod', rotulo: 'Mods' },
  { id: 'datapack', rotulo: 'Datapacks' },
] as const

function descreverConflito(c: ConflitoMod): string {
  return c.tipo === 'mesmoId'
    ? `${c.arquivo}${c.versao ? ` (versão ${c.versao})` : ''}, com o mesmo id`
    : `${c.arquivo}, com o mesmo nome de arquivo`
}

/** Tamanho do `.jar` em MB, no formato brasileiro. */
function tamanhoEmMb(bytes: number): string {
  return `${formatarNumero(bytes / (1024 * 1024), 1)} MB`
}

/** Confirmação antes de copiar o `.jar`: o que ele diz ser, tamanho, SHA-256 e o que substitui. */
function ModalNovoMod({
  pendente,
  aoConfirmar,
  aoFechar,
}: {
  pendente: ResultadoNovoMod | null
  aoConfirmar: () => Promise<void>
  aoFechar: () => void
}) {
  const substitui = (pendente?.conflitos.length ?? 0) > 0
  return (
    <ConfirmModal
      aberto={pendente !== null}
      titulo={substitui ? 'Substituir mod?' : 'Adicionar mod?'}
      descricao={
        pendente && (
          <>
            <span className="body-strong">
              {pendente.novo.nome} {pendente.novo.versao}
            </span>{' '}
            {substitui ? 'vai substituir:' : 'vai para a pasta mods.'}
          </>
        )
      }
      rotuloConfirmar={substitui ? 'Substituir' : 'Adicionar'}
      perigoso={substitui}
      tom={substitui ? undefined : 'positivo'}
      aoConfirmar={aoConfirmar}
      aoFechar={aoFechar}
    >
      {pendente && (
        <>
          {substitui && (
            <ul className="mods-conflitos">
              {pendente.conflitos.map((c) => (
                <li key={`${c.tipo}/${c.arquivo}`}>{descreverConflito(c)}</li>
              ))}
            </ul>
          )}
          <dl className="mods-novo">
            <dt className="small muted">Arquivo</dt>
            <dd className="code">{pendente.novo.arquivo}</dd>
            <dt className="small muted">Tamanho</dt>
            <dd>{tamanhoEmMb(pendente.novo.tamanho)}</dd>
            <dt className="small muted">SHA-256</dt>
            <dd className="mods-hash">
              <span className="code">{pendente.novo.sha256}</span>
              <CopyButton texto={pendente.novo.sha256} descricao="Copiar SHA-256" />
            </dd>
          </dl>
          <p className="small muted">
            Compare o SHA-256 com o da página do mod (Modrinth ou CurseForge) antes de confirmar. O
            painel não executa o arquivo, mas o servidor vai executar.
            {substitui && (
              <>
                {' '}
                Uma cópia de cada arquivo substituído fica em{' '}
                <span className="code">backups/painel</span>.
              </>
            )}
          </p>
        </>
      )}
    </ConfirmModal>
  )
}

function Tabela({
  pacotes,
  tipo,
  servidorDesligado,
  aoAlternar,
}: {
  pacotes: Pacote[]
  tipo: TipoPacote
  servidorDesligado: boolean
  aoAlternar: TelaModsProps['aoAlternar']
}) {
  const colunas: readonly Coluna<Pacote>[] = [
    {
      id: 'nome',
      titulo: 'Nome',
      valor: (p) => p.nome,
      celula: (p) => <span className="body-strong">{p.nome}</span>,
      ordenavel: true,
    },
    {
      id: 'versao',
      titulo: 'Versão',
      largura: '7rem',
      valor: (p) => p.versao ?? '—',
      celula: (p) => <span className="muted">{p.versao ?? '—'}</span>,
    },
    {
      id: 'arquivo',
      titulo: 'Arquivo',
      valor: (p) => p.arquivo,
      celula: (p) => (
        <span className="code subtle mods-arquivo" title={p.arquivo}>
          {p.arquivo}
        </span>
      ),
    },
    {
      id: 'origem',
      titulo: 'Origem',
      valor: (p) => origemDe(p).texto,
      celula: (p) => {
        const origem = origemDe(p)
        return (
          <Badge tom={origem.tom} semPonto>
            {origem.texto}
          </Badge>
        )
      },
    },
    {
      id: 'ligado',
      titulo: 'Ligado',
      largura: '5rem',
      alinhar: 'fim',
      valor: (p) => (p.ligado ? 1 : 0),
      celula: (p) => (
        <Switch
          ligado={p.ligado}
          rotulo={`${p.ligado ? 'Desligar' : 'Ligar'} ${p.nome}`}
          desabilitado={!servidorDesligado}
          aoMudar={(ligar) => aoAlternar(p, ligar)}
        />
      ),
    },
  ]
  return (
    <DataTable
      rotulo={tipo === 'mod' ? 'Mods' : 'Datapacks'}
      colunas={colunas}
      linhas={pacotes}
      chave={(p) => `${p.ligado ? 'l' : 'd'}/${p.arquivo}`}
      vazio={
        <EmptyState titulo="Nada encontrado" mensagem="Confira a busca ou a pasta do servidor." />
      }
    />
  )
}

/** Tela Mods e Datapacks: abas, interruptores, o que o cliente precisa e a área do `.jar`. */
export function TelaMods({
  situacao,
  servidorDesligado,
  adicionando,
  pendente,
  aoAlternar,
  aoConfirmar,
  aoCancelar,
  aoTentarDeNovo,
}: TelaModsProps) {
  const [aba, setAba] = useState<TipoPacote>('mod')
  const [busca, setBusca] = useState('')

  return (
    <div className="mods">
      <AcoesDaTela>
        <Input
          aria-label="Buscar mod"
          placeholder="Buscar mod…"
          value={busca}
          onChange={(e) => setBusca(e.target.value)}
          className="mods-busca"
        />
      </AcoesDaTela>
      {situacao.tipo === 'carregando' && <LoadingState rotulo="Carregando os mods" />}
      {situacao.tipo === 'erro' && (
        <ErrorState
          erro={situacao.erro}
          titulo="Não foi possível ler os mods"
          aoTentarDeNovo={aoTentarDeNovo}
        />
      )}
      {situacao.tipo === 'pronto' && (
        <Conteudo
          dados={situacao.dados}
          aba={aba}
          aoMudarAba={setAba}
          busca={busca}
          servidorDesligado={servidorDesligado}
          aoAlternar={aoAlternar}
        />
      )}
      <div className="mods-soltar" role="region" aria-label="Adicionar mod" aria-busy={adicionando}>
        <span className="body-strong">
          {adicionando
            ? 'Conferindo o .jar…'
            : 'Arraste um arquivo .jar aqui para adicionar um mod'}
        </span>
        <span className="small muted">
          {servidorDesligado
            ? 'O painel confere se ele é para Minecraft 1.21.1 e Fabric antes de copiar.'
            : 'Desligue o servidor para adicionar mods.'}
        </span>
      </div>
      <ModalNovoMod pendente={pendente} aoConfirmar={aoConfirmar} aoFechar={aoCancelar} />
    </div>
  )
}

function Conteudo({
  dados,
  aba,
  aoMudarAba,
  busca,
  servidorDesligado,
  aoAlternar,
}: {
  dados: DadosMods
  aba: TipoPacote
  aoMudarAba: (aba: TipoPacote) => void
  busca: string
  servidorDesligado: boolean
  aoAlternar: TelaModsProps['aoAlternar']
}) {
  const itens = itensDoCliente(dados.pacotes, dados.versaoModpack)
  return (
    <>
      <div className="mods-cliente" role="note">
        <span>
          Todo jogador precisa ter no próprio perfil:{' '}
          {itens.map((item, i) => (
            <span key={item}>
              {i > 0 && ' + '}
              <span className="body-strong">{item}</span>
            </span>
          ))}
        </span>
        <CopyButton
          texto={textoParaAmigos(itens)}
          rotulo="Copiar lista para os amigos"
          variante="secondary"
        />
      </div>
      <Tabs abas={ABAS} ativa={aba} aoMudar={(id) => aoMudarAba(id as TipoPacote)} rotulo="Tipo">
        <Card
          className="mods-tabela"
          rotulo={aba === 'mod' ? 'Lista de mods' : 'Lista de datapacks'}
        >
          {!servidorDesligado && (
            <p className="caption subtle mods-aviso">
              Desligue o servidor para ligar ou desligar mods e datapacks.
            </p>
          )}
          <Tabela
            pacotes={filtrar(dados.pacotes, aba, busca)}
            tipo={aba}
            servidorDesligado={servidorDesligado}
            aoAlternar={aoAlternar}
          />
        </Card>
      </Tabs>
    </>
  )
}
