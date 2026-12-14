import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'

import { App } from '@/app/App'
import { congelarPrototipos } from '@/shared/seguranca'
import '@/shared/styles/fontes'
import '@/shared/styles/tokens.css'
import '@/shared/styles/global.css'
import '@/shared/styles/componentes.css'
import { aplicarTemaSalvo } from '@/shared/tema'

congelarPrototipos()
aplicarTemaSalvo()

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <App />
  </StrictMode>,
)
