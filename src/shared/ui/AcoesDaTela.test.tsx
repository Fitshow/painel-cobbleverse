import { render, screen } from '@testing-library/react'

import { AcoesDaTela } from './AcoesDaTela'
import { EncaixeAcoesDaTela } from './encaixeAcoes'

describe('AcoesDaTela', () => {
  it('sem o layout, aparece no próprio lugar', () => {
    const { container } = render(
      <AcoesDaTela>
        <button>Salvar</button>
      </AcoesDaTela>,
    )
    expect(container.querySelector('.acoes-da-tela')).toContainElement(
      screen.getByRole('button', { name: 'Salvar' }),
    )
  })

  it('com o layout, vai para o encaixe do cabeçalho', () => {
    const encaixe = document.createElement('div')
    document.body.append(encaixe)
    const { container } = render(
      <EncaixeAcoesDaTela.Provider value={encaixe}>
        <AcoesDaTela>
          <button>Salvar</button>
        </AcoesDaTela>
      </EncaixeAcoesDaTela.Provider>,
    )
    expect(container).toBeEmptyDOMElement()
    expect(encaixe).toContainElement(screen.getByRole('button', { name: 'Salvar' }))
    encaixe.remove()
  })
})
