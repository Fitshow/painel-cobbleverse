import { linhasQueCabem, vagasDePagina } from './useMedidaLista'

describe('medida das listas', () => {
  it('conta as linhas que cabem, de 1 até o máximo', () => {
    expect(linhasQueCabem(180, 36, 5)).toBe(5)
    expect(linhasQueCabem(179.6, 36, 5)).toBe(5)
    expect(linhasQueCabem(150, 36, 5)).toBe(4)
    expect(linhasQueCabem(500, 36, 6)).toBe(6)
    expect(linhasQueCabem(10, 36, 5)).toBe(1)
    // Sem linha para medir, fica no máximo.
    expect(linhasQueCabem(100, 0, 5)).toBe(5)
  })

  it('cartão estreito mostra menos números de página', () => {
    expect(vagasDePagina(320)).toBe(7)
    expect(vagasDePagina(252)).toBe(7)
    expect(vagasDePagina(240)).toBe(5)
    expect(vagasDePagina(196)).toBe(5)
    expect(vagasDePagina(180)).toBe(3)
  })
})
