import { Card } from './Card'

/** Conteúdo provisório das telas que ainda não foram construídas. */
export function EmConstrucao() {
  return (
    <Card rotulo="Em construção">
      <p className="muted">Esta tela ainda está em construção.</p>
    </Card>
  )
}
