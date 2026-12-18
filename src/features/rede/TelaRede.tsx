import { useId, useState, type FormEvent } from 'react'

import type { TestePorta, TipoAviso } from '@/shared/api'
import {
  Badge,
  Button,
  Card,
  ConfirmModal,
  CopyButton,
  ErrorState,
  Input,
  LoadingState,
  Switch,
} from '@/shared/ui'

import { montarMensagem } from './mensagem'
import { ModalAviso, ModalMensagem } from './ModaisRede'
import type { DadosRede } from './useRede'
import './rede.css'

const PORTA_MAPA = 8100

const AVISOS: readonly { chave: TipoAviso; rotulo: string }[] = [
  { chave: 'ligou', rotulo: 'Servidor ligou' },
  { chave: 'desligou', rotulo: 'Servidor desligou' },
  { chave: 'travou', rotulo: 'Servidor travou' },
  { chave: 'backupConcluido', rotulo: 'Backup concluído' },
  { chave: 'backupFalhou', rotulo: 'Backup falhou' },
]

/** Mesma regra do backend: só a URL de webhook copiada do Discord. */
const URL_WEBHOOK =
  /^https:\/\/(discord|discordapp)\.com\/api\/webhooks\/\d{1,25}\/[A-Za-z0-9_-]{1,100}$/

const SEM_RADMIN = 'Ligue a Radmin VPN neste PC.'

function horario(data: Date): string {
  return data.toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' })
}

interface Endereco {
  rotulo: string
  valor: string | null
  nota: string
  vazio: string
}

function CartaoEndereco({ rotulo, valor, nota, vazio }: Endereco) {
  return (
    <Card className="rede-endereco" rotulo={rotulo}>
      <span className="caption muted">{rotulo}</span>
      <span className="title rede-valor">{valor ?? '—'}</span>
      <span className="caption subtle">{valor ? nota : vazio}</span>
      <div className="rede-rodape">
        {valor ? (
          <CopyButton texto={valor} variante="secondary" descricao={`Copiar ${rotulo}`} />
        ) : (
          <Button tamanho="sm" variante="secondary" motivoDesabilitado={vazio}>
            Copiar
          </Button>
        )}
      </div>
    </Card>
  )
}

function nomeDaPorta(porta: number, portaJogo: number) {
  if (porta === portaJogo) return 'Minecraft'
  return porta === PORTA_MAPA ? 'BlueMap' : 'Porta'
}

function LinhaPorta({ teste, portaJogo }: { teste: TestePorta; portaJogo: number }) {
  return (
    <li className="rede-porta">
      <span>
        {teste.porta} · {nomeDaPorta(teste.porta, portaJogo)}
      </span>
      <Badge tom={teste.aberta ? 'success' : 'danger'}>{teste.aberta ? 'Aberta' : 'Fechada'}</Badge>
    </li>
  )
}

function Discord({ dados }: { dados: DadosRede }) {
  const [url, setUrl] = useState('')
  const [erro, setErro] = useState('')
  const [remover, setRemover] = useState(false)
  const [editando, setEditando] = useState<TipoAviso | null>(null)
  const idCampo = useId()
  const avisoEditado = AVISOS.find((a) => a.chave === editando)
  const { discord, erroDiscord, ocupadoDiscord } = dados

  async function salvar(e: FormEvent) {
    e.preventDefault()
    if (!URL_WEBHOOK.test(url.trim())) {
      setErro('Use a URL do webhook copiada do Discord (https://discord.com/api/webhooks/…).')
      return
    }
    setErro('')
    // A URL sai do campo assim que é salva: ela nunca volta para a tela.
    if (await dados.salvarWebhook(url.trim())) setUrl('')
  }

  return (
    <Card
      titulo="Avisos no Discord"
      className="rede-discord"
      acoes={
        <Badge tom="neutral" semPonto>
          Opcional
        </Badge>
      }
    >
      <p className="small muted rede-texto">
        Cole o link de um webhook para avisar no Discord quando o servidor liga, desliga, trava ou
        faz backup.
      </p>
      {erroDiscord ? (
        <ErrorState erro={erroDiscord} titulo="Não foi possível ler o Discord" />
      ) : !discord ? (
        <LoadingState linhas={2} rotulo="Carregando o Discord" />
      ) : (
        <div className="rede-discord-corpo">
          {discord.configurado ? (
            <div className="rede-webhook">
              <Badge tom="success">Webhook salvo</Badge>
              <span className="rede-mascara muted" aria-label="Endereço do webhook, escondido">
                https://discord.com/api/webhooks/••••••
              </span>
              <Button
                tamanho="sm"
                variante="ghost"
                className="kpi-danger"
                motivoDesabilitado={ocupadoDiscord ? 'Aguarde.' : null}
                onClick={() => setRemover(true)}
              >
                Remover
              </Button>
            </div>
          ) : (
            <form className="rede-webhook" onSubmit={salvar}>
              <label htmlFor={idCampo} className="visually-hidden">
                Webhook do Discord
              </label>
              <Input
                id={idCampo}
                type="password"
                autoComplete="off"
                spellCheck={false}
                placeholder="https://discord.com/api/webhooks/…"
                value={url}
                maxLength={200}
                aria-invalid={Boolean(erro) || undefined}
                onChange={(e) => setUrl(e.target.value)}
              />
              <Button
                type="submit"
                variante="primary"
                motivoDesabilitado={ocupadoDiscord ? 'Aguarde.' : null}
              >
                Salvar
              </Button>
            </form>
          )}
          {erro && (
            <p className="field-erro" role="alert">
              {erro}
            </p>
          )}
          <ul className="rede-lista rede-avisos" aria-label="Quando avisar">
            {AVISOS.map(({ chave, rotulo }) => (
              <li key={chave} className="rede-aviso">
                <Switch
                  ligado={discord.avisos[chave]}
                  rotulo={rotulo}
                  desabilitado={ocupadoDiscord}
                  aoMudar={(ligado) => void dados.mudarAviso(chave, ligado)}
                />
                <span className="small rede-aviso-nome" aria-hidden="true">
                  {rotulo}
                </span>
                <span className="caption muted rede-aviso-texto" title={discord.textos[chave]}>
                  {discord.textos[chave]}
                </span>
                <Button
                  tamanho="sm"
                  variante="ghost"
                  aria-label={`Editar a mensagem do aviso ${rotulo}`}
                  motivoDesabilitado={ocupadoDiscord ? 'Aguarde.' : null}
                  onClick={() => setEditando(chave)}
                >
                  Editar
                </Button>
              </li>
            ))}
          </ul>
          <div className="rede-rodape rede-discord-rodape">
            <Button
              tamanho="sm"
              variante="secondary"
              motivoDesabilitado={
                !discord.configurado
                  ? 'Salve o webhook primeiro.'
                  : ocupadoDiscord
                    ? 'Aguarde.'
                    : null
              }
              onClick={() => void dados.testarDiscord()}
            >
              Testar
            </Button>
          </div>
        </div>
      )}
      <ConfirmModal
        aberto={remover}
        titulo="Remover o webhook do Discord?"
        descricao="O painel para de mandar avisos. Para voltar, cole o link de novo."
        rotuloConfirmar="Remover"
        perigoso
        aoConfirmar={() => void dados.removerWebhook()}
        aoFechar={() => setRemover(false)}
      />
      {discord && avisoEditado && (
        <ModalAviso
          rotulo={avisoEditado.rotulo}
          texto={discord.textos[avisoEditado.chave]}
          editado={discord.editados.includes(avisoEditado.chave)}
          ocupado={ocupadoDiscord}
          aoSalvar={(texto) => dados.salvarTextoAviso(avisoEditado.chave, texto)}
          aoFechar={() => setEditando(null)}
        />
      )}
    </Card>
  )
}

/** Tela Rede e Acesso: endereços para os amigos, teste das portas, mensagem pronta e Discord. */
export function TelaRede({ dados }: { dados: DadosRede }) {
  const { acesso, erroAcesso, testadoEm, testando } = dados
  const [editandoMensagem, setEditandoMensagem] = useState(false)
  const mensagem = acesso && montarMensagem(acesso.textos, acesso.detalhes)
  const radmin = acesso?.enderecos.radmin ?? null
  const local = acesso?.enderecos.local ?? null
  const portaJogo = acesso?.portaJogo ?? 25565

  const enderecos: Endereco[] = [
    {
      rotulo: 'IP do Radmin (amigos)',
      valor: radmin && `${radmin}:${portaJogo}`,
      nota: 'Use este fora de casa, pela rede Radmin.',
      vazio: SEM_RADMIN,
    },
    {
      rotulo: 'IP local (mesma casa)',
      valor: local && `${local}:${portaJogo}`,
      nota: 'Para PCs no mesmo roteador.',
      vazio: 'Não foi possível achar o IP deste PC na rede.',
    },
    {
      rotulo: 'Mapa BlueMap',
      valor: radmin && `http://${radmin}:${PORTA_MAPA}`,
      nota: 'Abre no navegador, pela rede Radmin.',
      vazio: SEM_RADMIN,
    },
  ]

  const semAcesso = Boolean(erroAcesso && !acesso)

  return (
    <div className="rede tela-compacta tela-arejada">
      {semAcesso ? (
        <ErrorState
          erro={erroAcesso}
          titulo="Não foi possível ler a rede"
          aoTentarDeNovo={dados.testarPortas}
        />
      ) : (
        <div className="rede-enderecos">
          {acesso ? (
            enderecos.map((e) => <CartaoEndereco key={e.rotulo} {...e} />)
          ) : (
            <LoadingState linhas={3} rotulo="Procurando os endereços" />
          )}
        </div>
      )}

      <div className="rede-corpo">
        {!semAcesso && (
          <div className="rede-coluna">
            <Card
              titulo="Testar portas"
              className="rede-portas"
              acoes={
                <Button
                  tamanho="sm"
                  variante="primary"
                  motivoDesabilitado={testando || !acesso ? 'Testando…' : null}
                  onClick={() => void dados.testarPortas()}
                >
                  {testando ? 'Testando…' : 'Testar agora'}
                </Button>
              }
            >
              {!acesso ? (
                <LoadingState linhas={2} rotulo="Testando as portas" />
              ) : acesso.portas.length === 0 ? (
                <p className="muted rede-texto">{SEM_RADMIN} As portas são testadas por ela.</p>
              ) : (
                <ul className="rede-lista" aria-label="Portas">
                  {acesso.portas.map((t) => (
                    <LinhaPorta key={t.porta} teste={t} portaJogo={portaJogo} />
                  ))}
                </ul>
              )}
              {testadoEm && acesso && acesso.portas.length > 0 && (
                <p className="caption subtle rede-rodape">
                  Último teste: hoje às {horario(testadoEm)}, pela rede Radmin (
                  {acesso.portas[0].ip}).
                </p>
              )}
            </Card>

            <Card
              titulo="Mensagem pronta para os amigos"
              className="rede-mensagem"
              acoes={
                acesso &&
                mensagem && (
                  <div className="rede-acoes">
                    <Button
                      tamanho="sm"
                      variante="secondary"
                      aria-label="Editar a mensagem para os amigos"
                      motivoDesabilitado={dados.salvandoMensagem ? 'Aguarde.' : null}
                      onClick={() => setEditandoMensagem(true)}
                    >
                      Editar
                    </Button>
                    <CopyButton
                      texto={mensagem}
                      variante="primary"
                      descricao="Copiar a mensagem para os amigos"
                    />
                  </div>
                )
              }
            >
              {acesso ? (
                <pre className="rede-texto-pronto rede-mensagem-texto">
                  <strong>{acesso.textos.titulo}</strong>
                  {`\n${acesso.detalhes}`}
                  {acesso.textos.recado.trim() && (
                    <span className="rede-recado">{`\n\n${acesso.textos.recado.trim()}`}</span>
                  )}
                </pre>
              ) : (
                <LoadingState linhas={4} rotulo="Montando a mensagem" />
              )}
            </Card>
          </div>
        )}

        <Discord dados={dados} />
      </div>

      {editandoMensagem && acesso && (
        <ModalMensagem
          textos={acesso.textos}
          detalhes={acesso.detalhes}
          ocupado={dados.salvandoMensagem}
          aoSalvar={dados.salvarMensagem}
          aoFechar={() => setEditandoMensagem(false)}
        />
      )}
    </div>
  )
}
