import { useState } from 'react'

import type { Backup, ProgressoRestauracao } from '@/shared/api'
import { ConfirmModal, Field, Input, ProgressBar, TypedConfirmModal } from '@/shared/ui'

import { formatarQuando, formatarTamanho, nomeDoBackup } from './formato'

/** Mesma regra de `servidor::backups::validar_comentario` no Rust. */
const COMENTARIO = /^[A-Za-z0-9 _-]{0,32}$/
export const TAMANHO_MAXIMO_COMENTARIO = 32

export interface ModalRestaurarProps {
  backup: Backup
  agora: Date
  /** Progresso da extração enquanto a restauração roda. */
  progresso: ProgressoRestauracao | null
  aoConfirmar: () => Promise<void>
  aoFechar: () => void
}

/** Restaurar: troca o mundo pelo do backup; só libera com RESTAURAR digitado exatamente. */
export function ModalRestaurar({
  backup,
  agora,
  progresso,
  aoConfirmar,
  aoFechar,
}: ModalRestaurarProps) {
  return (
    <TypedConfirmModal
      aberto
      titulo="Restaurar este backup?"
      descricao={
        <p className="muted">
          O mundo volta para o backup de {formatarQuando(backup.criadoEm, agora)} (
          {nomeDoBackup(backup)}). O mundo atual é guardado como{' '}
          <span className="code">
            backups/mundos-antigos/antes-de-restaurar/world_antes_restaurar_&lt;data&gt;
          </span>{' '}
          antes da troca.
        </p>
      }
      rotuloConfirmar="Restaurar backup"
      textoEsperado="RESTAURAR"
      aoConfirmar={aoConfirmar}
      aoFechar={aoFechar}
    >
      {progresso && (
        <ProgressBar
          rotulo="Restaurando o backup"
          valor={progresso.feitoBytes}
          max={Math.max(progresso.totalBytes, 1)}
          textoValor={`${formatarTamanho(progresso.feitoBytes)} de ${formatarTamanho(progresso.totalBytes)}`}
          tom="brand"
        />
      )}
    </TypedConfirmModal>
  )
}

export interface ModalApagarProps {
  backup: Backup
  agora: Date
  aoConfirmar: () => Promise<void>
  aoFechar: () => void
}

/** Apagar: o arquivo sai da pasta de backups e não volta. */
export function ModalApagar({ backup, agora, aoConfirmar, aoFechar }: ModalApagarProps) {
  return (
    <ConfirmModal
      aberto
      titulo="Apagar este backup?"
      descricao={
        <p className="muted">
          O backup de {formatarQuando(backup.criadoEm, agora)} ({nomeDoBackup(backup)},{' '}
          {formatarTamanho(backup.tamanhoBytes)}) será apagado da pasta de backups. Não dá para
          desfazer.
        </p>
      }
      rotuloConfirmar="Apagar backup"
      aoConfirmar={aoConfirmar}
      aoFechar={aoFechar}
    />
  )
}

export interface ModalFazerBackupProps {
  aoConfirmar: (comentario: string) => Promise<void>
  aoFechar: () => void
}

/** Fazer backup agora, com um comentário opcional que vira parte do nome do arquivo. */
export function ModalFazerBackup({ aoConfirmar, aoFechar }: ModalFazerBackupProps) {
  const [comentario, setComentario] = useState('')
  const valido = COMENTARIO.test(comentario.trim())
  return (
    <ConfirmModal
      aberto
      perigoso={false}
      titulo="Fazer backup agora"
      descricao={
        <p className="muted">
          O Textile Backup copia o mundo agora, com o servidor ligado. Pode levar alguns minutos.
        </p>
      }
      rotuloConfirmar="Fazer backup"
      bloqueio={valido ? null : 'Corrija o comentário.'}
      aoConfirmar={() => aoConfirmar(comentario.trim())}
      aoFechar={aoFechar}
    >
      <Field
        rotulo="Comentário (opcional)"
        dica="Até 32 letras sem acento, números, espaço, _ ou -."
        erro={valido ? null : 'Use só letras sem acento, números, espaço, _ ou -.'}
      >
        <Input
          value={comentario}
          maxLength={TAMANHO_MAXIMO_COMENTARIO}
          autoComplete="off"
          placeholder="Ex.: antes da raid"
          onChange={(e) => setComentario(e.target.value)}
        />
      </Field>
    </ConfirmModal>
  )
}
