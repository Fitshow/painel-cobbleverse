import { useLayoutEffect, useState, type RefObject } from 'react'

/** Quantas linhas de `alturaLinha` cabem em `altura`, de 1 a `maximo`. */
export function linhasQueCabem(altura: number, alturaLinha: number, maximo: number): number {
  if (alturaLinha <= 0) return maximo
  return Math.max(1, Math.min(maximo, Math.floor((altura + 0.5) / alturaLinha)))
}

/**
 * Quantos números de página cabem na largura do cartão (os botões dos cartões têm 26 px): 7 em
 * cartão largo, 5 no médio e 3 no estreito.
 */
export function vagasDePagina(largura: number): number {
  if (largura >= 280) return 7
  if (largura >= 220) return 5
  return 3
}

export interface MedidaLista {
  linhas: number
  vagas: number
  /** Altura de cada linha para as `linhas` encherem a área sem sobra; `null` antes de medir. */
  alturaLinha: number | null
}

/**
 * Mede a área da lista: quantas linhas cabem na altura que sobra no cartão (até `maximo`) e
 * quantos números de página cabem na largura. Remede quando a janela muda. Sem
 * `ResizeObserver` (testes), fica no máximo.
 */
export function useMedidaLista(
  area: RefObject<HTMLElement | null>,
  maximo: number,
  temLinhas: boolean,
): MedidaLista {
  const [medida, setMedida] = useState<MedidaLista>({ linhas: maximo, vagas: 7, alturaLinha: null })

  useLayoutEffect(() => {
    const elemento = area.current
    if (!elemento || typeof ResizeObserver === 'undefined') return
    function medir() {
      if (!elemento) return
      // A altura natural vem do --row-height (as linhas esticadas não servem de régua); sem
      // ele, da maior linha na tela.
      let alturaLinha = parseFloat(getComputedStyle(elemento).getPropertyValue('--row-height'))
      if (!(alturaLinha > 0)) {
        alturaLinha = 0
        for (const linha of elemento.querySelectorAll('li')) {
          alturaLinha = Math.max(alturaLinha, linha.getBoundingClientRect().height)
        }
      }
      const linhas = temLinhas ? linhasQueCabem(elemento.clientHeight, alturaLinha, maximo) : maximo
      const vagas = vagasDePagina(elemento.clientWidth)
      const esticada = temLinhas ? Math.floor((elemento.clientHeight / linhas) * 10) / 10 : null
      setMedida((m) =>
        m.linhas === linhas && m.vagas === vagas && m.alturaLinha === esticada
          ? m
          : { linhas, vagas, alturaLinha: esticada },
      )
    }
    const observador = new ResizeObserver(medir)
    observador.observe(elemento)
    return () => observador.disconnect()
  }, [area, maximo, temLinhas])

  return medida
}
