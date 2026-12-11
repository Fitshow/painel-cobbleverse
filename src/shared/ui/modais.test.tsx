import { act, fireEvent, render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { useState } from 'react'

import { Button, ConfirmModal, Modal, TypedConfirmModal, textoConfere } from '.'
import { normalizarMensagem } from './confirmacao'

function ComModal({ travado = false }: { travado?: boolean }) {
  const [aberto, setAberto] = useState(false)
  return (
    <>
      <Button onClick={() => setAberto(true)}>Abrir</Button>
      <Button>Fora</Button>
      <Modal
        aberto={aberto}
        titulo="Detalhes"
        aoFechar={() => setAberto(false)}
        travado={travado}
        acoes={<Button onClick={() => setAberto(false)}>Ok</Button>}
      >
        <p>Texto do modal</p>
        <input aria-label="Campo" />
      </Modal>
    </>
  )
}

describe('Modal', () => {
  it('abre com aria-modal, título e descrição, e foca o primeiro controle', async () => {
    render(<ComModal />)
    expect(screen.queryByRole('dialog')).toBeNull()
    await userEvent.click(screen.getByRole('button', { name: 'Abrir' }))
    const dialogo = screen.getByRole('dialog', { name: 'Detalhes' })
    expect(dialogo).toHaveAttribute('aria-modal', 'true')
    expect(dialogo).toHaveAccessibleDescription(/Texto do modal/)
    expect(screen.getByRole('button', { name: 'Fechar' })).toHaveFocus()
    expect(document.body.style.overflow).toBe('hidden')
  })

  it('prende o foco nos dois sentidos e deixa o resto inerte', async () => {
    render(<ComModal />)
    await userEvent.click(screen.getByRole('button', { name: 'Abrir' }))
    const fechar = screen.getByRole('button', { name: 'Fechar' })
    const ok = screen.getByRole('button', { name: 'Ok' })
    await userEvent.tab()
    expect(screen.getByLabelText('Campo')).toHaveFocus()
    await userEvent.tab()
    expect(ok).toHaveFocus()
    await userEvent.tab()
    expect(fechar).toHaveFocus()
    await userEvent.tab({ shift: true })
    expect(ok).toHaveFocus()
    expect(
      screen.getByRole('button', { name: 'Fora', hidden: true }).closest('[inert]'),
    ).not.toBeNull()
  })

  it('Esc fecha e devolve o foco a quem abriu', async () => {
    render(<ComModal />)
    const abrir = screen.getByRole('button', { name: 'Abrir' })
    await userEvent.click(abrir)
    await userEvent.keyboard('{Escape}')
    expect(screen.queryByRole('dialog')).toBeNull()
    expect(abrir).toHaveFocus()
    expect(document.body.style.overflow).toBe('')
    expect(document.querySelector('[inert]')).toBeNull()
  })

  it('travado ignora Esc e o botão de fechar', async () => {
    render(<ComModal travado />)
    await userEvent.click(screen.getByRole('button', { name: 'Abrir' }))
    await userEvent.keyboard('{Escape}')
    expect(screen.getByRole('dialog')).toHaveAttribute('aria-busy', 'true')
    expect(screen.getByRole('button', { name: 'Fechar' })).toBeDisabled()
  })

  it('sem nada focável o Tab fica no diálogo', () => {
    render(
      <Modal aberto titulo="Vazio" aoFechar={vi.fn()} travado>
        <p>Só texto</p>
      </Modal>,
    )
    const dialogo = screen.getByRole('dialog')
    expect(dialogo).toHaveFocus()
    const evento = fireEvent.keyDown(dialogo, { key: 'Tab' })
    expect(evento).toBe(false)
    fireEvent.keyDown(dialogo, { key: 'a' })
    expect(dialogo).toHaveFocus()
  })
})

interface PropsConfirmar {
  aoConfirmar: () => void | Promise<void>
  perigoso?: boolean
}

function ComConfirmacao({ aoConfirmar, perigoso }: PropsConfirmar) {
  const [aberto, setAberto] = useState(true)
  return (
    <ConfirmModal
      aberto={aberto}
      titulo="Banir ViviEluxy?"
      descricao="Ela será desconectada e não poderá voltar até ser desbanida."
      rotuloConfirmar="Banir"
      aoConfirmar={aoConfirmar}
      aoFechar={() => setAberto(false)}
      perigoso={perigoso}
    />
  )
}

function promessaControlada() {
  let resolver!: () => void
  let rejeitar!: (e: unknown) => void
  const promessa = new Promise<void>((ok, falha) => {
    resolver = ok
    rejeitar = falha
  })
  return { promessa, resolver, rejeitar }
}

describe('ConfirmModal', () => {
  it('foca Cancelar, mostra o que vai acontecer e o botão de perigo', () => {
    render(<ComConfirmacao aoConfirmar={vi.fn()} />)
    expect(screen.getByRole('button', { name: 'Cancelar' })).toHaveFocus()
    expect(screen.getByRole('dialog')).toHaveAccessibleDescription(/não poderá voltar/)
    expect(screen.getByRole('button', { name: 'Banir' })).toHaveClass('btn-danger')
  })

  it('usa o botão primário quando não é perigoso', () => {
    render(<ComConfirmacao aoConfirmar={vi.fn()} perigoso={false} />)
    expect(screen.getByRole('button', { name: 'Banir' })).toHaveClass('btn-primary')
  })

  it('Cancelar e Esc fecham sem confirmar', async () => {
    const aoConfirmar = vi.fn()
    const { unmount } = render(<ComConfirmacao aoConfirmar={aoConfirmar} />)
    await userEvent.click(screen.getByRole('button', { name: 'Cancelar' }))
    expect(screen.queryByRole('dialog')).toBeNull()
    unmount()
    render(<ComConfirmacao aoConfirmar={aoConfirmar} />)
    await userEvent.keyboard('{Escape}')
    expect(screen.queryByRole('dialog')).toBeNull()
    expect(aoConfirmar).not.toHaveBeenCalled()
  })

  it('confirma e fecha', async () => {
    const aoConfirmar = vi.fn()
    render(<ComConfirmacao aoConfirmar={aoConfirmar} />)
    await userEvent.click(screen.getByRole('button', { name: 'Banir' }))
    expect(aoConfirmar).toHaveBeenCalledTimes(1)
    expect(screen.queryByRole('dialog')).toBeNull()
  })

  it('segurança: clique duplo e ação em andamento não disparam duas vezes', async () => {
    const { promessa, resolver } = promessaControlada()
    const aoConfirmar = vi.fn(() => promessa)
    render(<ComConfirmacao aoConfirmar={aoConfirmar} />)
    const banir = screen.getByRole('button', { name: 'Banir' })
    fireEvent.click(banir)
    fireEvent.click(banir)
    await userEvent.dblClick(banir)
    expect(aoConfirmar).toHaveBeenCalledTimes(1)

    expect(banir).toBeDisabled()
    expect(banir).toHaveAttribute('aria-busy', 'true')
    expect(screen.getByRole('button', { name: 'Cancelar' })).toBeDisabled()
    expect(screen.getByRole('dialog')).toHaveFocus()
    await userEvent.keyboard('{Escape}')
    expect(screen.getByRole('dialog')).toBeInTheDocument()

    await act(async () => resolver())
    expect(screen.queryByRole('dialog')).toBeNull()
    expect(aoConfirmar).toHaveBeenCalledTimes(1)
  })

  it('mostra o erro, destrava e permite tentar de novo', async () => {
    const { promessa, rejeitar } = promessaControlada()
    const aoConfirmar = vi.fn(() => promessa)
    render(<ComConfirmacao aoConfirmar={aoConfirmar} />)
    await userEvent.click(screen.getByRole('button', { name: 'Banir' }))
    await act(async () => rejeitar(new Error('Servidor parado.')))
    expect(screen.getByRole('alert')).toHaveTextContent('Servidor parado.')
    const banir = screen.getByRole('button', { name: 'Banir' })
    expect(banir).toBeEnabled()
    expect(screen.getByRole('button', { name: 'Fechar' })).toHaveFocus()
    aoConfirmar.mockResolvedValueOnce(undefined)
    await userEvent.click(banir)
    expect(aoConfirmar).toHaveBeenCalledTimes(2)
    expect(screen.queryByRole('dialog')).toBeNull()
  })
})

function ComTexto({ aoConfirmar }: { aoConfirmar: () => void }) {
  const [aberto, setAberto] = useState(true)
  return (
    <>
      <Button onClick={() => setAberto(true)}>Reabrir</Button>
      <TypedConfirmModal
        aberto={aberto}
        titulo="Resetar o mundo?"
        descricao="O mundo atual será apagado. Faça um backup antes."
        rotuloConfirmar="Resetar mundo"
        textoEsperado="world_lumymon"
        aoConfirmar={aoConfirmar}
        aoFechar={() => setAberto(false)}
      />
    </>
  )
}

describe('TypedConfirmModal', () => {
  it('mostra os campos extras antes da confirmação', () => {
    render(
      <TypedConfirmModal
        aberto
        titulo="Banir Fitshow?"
        descricao="Não poderá mais entrar."
        rotuloConfirmar="Banir Fitshow"
        textoEsperado="CONFIRMAR"
        aoConfirmar={vi.fn()}
        aoFechar={vi.fn()}
      >
        <input aria-label="Motivo" />
      </TypedConfirmModal>,
    )
    const campos = screen.getAllByRole('textbox')
    expect(campos[0]).toHaveAccessibleName('Motivo')
    expect(campos[1]).toHaveAccessibleName(/Digite CONFIRMAR para confirmar/)
  })

  it.each([
    ['vazio', ''],
    ['minúsculas/maiúsculas', 'World_Lumymon'],
    ['espaço no fim', 'world_lumymon '],
    ['espaço no começo', ' world_lumymon'],
    ['parecido', 'world_lumymom'],
    ['incompleto', 'world_lumy'],
  ])('não libera com texto %s', async (_, texto) => {
    const aoConfirmar = vi.fn()
    render(<ComTexto aoConfirmar={aoConfirmar} />)
    const campo = screen.getByRole('textbox', { name: /para confirmar/ })
    if (texto) await userEvent.type(campo, texto)
    const botao = screen.getByRole('button', { name: 'Resetar mundo' })
    expect(botao).toBeDisabled()
    expect(botao).toHaveAccessibleDescription('Digite world_lumymon para liberar.')
    await userEvent.click(botao)
    expect(aoConfirmar).not.toHaveBeenCalled()
  })

  it('libera só com o texto exato; Enter no campo não confirma', async () => {
    const aoConfirmar = vi.fn()
    render(<ComTexto aoConfirmar={aoConfirmar} />)
    const campo = screen.getByRole('textbox', { name: /Digite world_lumymon para confirmar/ })
    await userEvent.type(campo, 'world_lumymon{Enter}')
    expect(aoConfirmar).not.toHaveBeenCalled()
    const botao = screen.getByRole('button', { name: 'Resetar mundo' })
    expect(botao).toBeEnabled()
    await userEvent.click(botao)
    expect(aoConfirmar).toHaveBeenCalledTimes(1)
  })

  it('limpa o texto ao cancelar', async () => {
    render(<ComTexto aoConfirmar={vi.fn()} />)
    await userEvent.type(screen.getByRole('textbox'), 'world_lumymon')
    await userEvent.click(screen.getByRole('button', { name: 'Cancelar' }))
    await userEvent.click(screen.getByRole('button', { name: 'Reabrir' }))
    expect(screen.getByRole('textbox')).toHaveValue('')
    expect(screen.getByRole('button', { name: 'Resetar mundo' })).toBeDisabled()
  })
})

describe('regras de confirmação', () => {
  it('textoConfere exige igualdade exata e texto esperado não vazio', () => {
    expect(textoConfere('CONFIRMAR', 'CONFIRMAR')).toBe(true)
    expect(textoConfere('confirmar', 'CONFIRMAR')).toBe(false)
    expect(textoConfere('', '')).toBe(false)
  })

  it('normalizarMensagem', () => {
    expect(normalizarMensagem(new Error('x'))).toBe('x')
    expect(normalizarMensagem('falhou')).toBe('falhou')
    expect(normalizarMensagem(null)).toBe('Não foi possível concluir a ação.')
  })
})
