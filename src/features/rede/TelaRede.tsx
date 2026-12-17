import { useId, useState, type FormEvent } from 'react'

import type { AvisosDiscord, TestePorta } from '@/shared/api'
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

import type { DadosRede } from './useRede'
import './rede.css'

const PORTA_JOGO = 25565
const PORTA_MAPA = 8100

const NOME_PORTA: Record<number, string> = {
  [PORTA_JOGO]: 'Minecraft',
  [PORTA_MAPA]: 'BlueMap',
}

const AVISOS: readonly { chave: keyof AvisosDiscord; rotulo: string }[] = [
  { chave: 'ligou', rotulo: 'Servidor ligou' },
  { chave: 'desligou', rotulo: 'Servidor desligou' },
  { chave: 'travou', rotulo: 'Servidor travou' },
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

function LinhaPorta({ teste }: { teste: TestePorta }) {
  return (
    <li className="rede-porta">
      <span>
        {teste.porta} · {NOME_PORTA[teste.porta] ?? 'Porta'}
      </span>
      <Badge tom={teste.aberta ? 'success' : 'danger'}>{teste.aberta ? 'Aberta' : 'Fechada'}</Badge>
    </li>
  )
}

function Discord({ dados }: { dados: DadosRede }) {
  const [url, setUrl] = useState('')
  const [erro, setErro] = useState('')
  const [remover, setRemover] = useState(false)
  const idCampo = useId()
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
        Cole o link de um webhook para avisar no Discord quando o servidor liga, desliga ou trava.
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
          <div className="rede-avisos" role="group" aria-label="Quando avisar">
            {AVISOS.map(({ chave, rotulo }) => (
              <span key={chave} className="rede-aviso small">
                <Switch
                  ligado={discord.avisos[chave]}
                  rotulo={rotulo}
                  desabilitado={ocupadoDiscord}
                  aoMudar={(ligado) => void dados.mudarAviso(chave, ligado)}
                />
                <span aria-hidden="true">{rotulo}</span>
              </span>
            ))}
            <Button
              tamanho="sm"
              variante="secondary"
              className="rede-testar"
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
    </Card>
  )
}

/** Tela Rede e Acesso: endereços para os amigos, teste das portas, mensagem pronta e Discord. */
export function TelaRede({ dados }: { dados: DadosRede }) {
  const { acesso, erroAcesso, testadoEm, testando } = dados
  const radmin = acesso?.enderecos.radmin ?? null
  const local = acesso?.enderecos.local ?? null

  const enderecos: Endereco[] = [
    {
      rotulo: 'IP do Radmin (amigos)',
      valor: radmin && `${radmin}:${PORTA_JOGO}`,
      nota: 'Use este fora de casa, pela rede Radmin.',
      vazio: SEM_RADMIN,
    },
    {
      rotulo: 'IP local (mesma casa)',
      valor: local && `${local}:${PORTA_JOGO}`,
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

  return (
    <div className="rede tela-compacta tela-arejada">
      {erroAcesso && !acesso ? (
        <ErrorState
          erro={erroAcesso}
          titulo="Não foi possível ler a rede"
          aoTentarDeNovo={dados.testarPortas}
        />
      ) : (
        <>
          <div className="rede-enderecos">
            {acesso ? (
              enderecos.map((e) => <CartaoEndereco key={e.rotulo} {...e} />)
            ) : (
              <LoadingState linhas={3} rotulo="Procurando os endereços" />
            )}
          </div>

          <div className="rede-meio">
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
                    <LinhaPorta key={t.porta} teste={t} />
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
                acesso && (
                  <CopyButton
                    texto={acesso.mensagem}
                    variante="primary"
                    descricao="Copiar a mensagem para os amigos"
                  />
                )
              }
            >
              {acesso ? (
                <pre className="rede-texto-pronto">{acesso.mensagem}</pre>
              ) : (
                <LoadingState linhas={4} rotulo="Montando a mensagem" />
              )}
            </Card>
          </div>
        </>
      )}

      <Discord dados={dados} />
    </div>
  )
}
