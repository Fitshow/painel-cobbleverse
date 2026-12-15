import { useEffect } from 'react'

/** Entra na tela cheia ou sai dela. No app, o Tauri leva a janela junto. */
async function alternarTelaCheia() {
  try {
    if (document.fullscreenElement) await document.exitFullscreen()
    else await document.documentElement.requestFullscreen()
  } catch {
    // Pedido recusado pelo sistema: a janela continua como estava.
  }
}

/** F11 entra e sai da tela cheia em qualquer tela do painel. */
export function useTelaCheia() {
  useEffect(() => {
    function aoTeclar(e: KeyboardEvent) {
      if (e.key !== 'F11' || e.ctrlKey || e.altKey || e.shiftKey || e.metaKey) return
      e.preventDefault()
      if (!e.repeat) void alternarTelaCheia()
    }
    window.addEventListener('keydown', aoTeclar)
    return () => window.removeEventListener('keydown', aoTeclar)
  }, [])
}
