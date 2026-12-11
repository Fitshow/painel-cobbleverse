import { render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'

import { ErroApi } from '@/shared/api'

import { CampoComando } from './CampoComando'

beforeEach(() => localStorage.clear())

function montar(enviar = vi.fn().mockResolvedValue('ok')) {
  const aoEnviado = vi.fn()
  render(
    <CampoComando
      enviar={enviar}
      sugestoes={['ViviEluxy', 'minecraft:shears']}
      aoEnviado={aoEnviado}
    />,
  )
  return { enviar, aoEnviado, campo: screen.getByLabelText('Comando') }
}

describe('campo de comando', () => {
  it('give, tp e say saem pelo campo, sem a barra, e a resposta aparece', async () => {
    const usuario = userEvent.setup()
    const enviar = vi.fn().mockResolvedValue('Gave 36 [Shears] to ViviEluxy')
    const { campo, aoEnviado } = montar(enviar)
    await usuario.type(campo, '/give Vi')
    expect(campo).toHaveValue('give Vi')
    await usuario.keyboard('{Tab}')
    expect(campo).toHaveValue('give ViviEluxy ')
    await usuario.type(campo, 'minecraft:sh{Tab}36{Enter}')
    expect(enviar).toHaveBeenCalledWith('give ViviEluxy minecraft:shears 36')
    expect(aoEnviado).toHaveBeenCalledWith('give ViviEluxy minecraft:shears 36')
    expect(await screen.findByRole('status')).toHaveTextContent('Gave 36 [Shears] to ViviEluxy')
    expect(campo).toHaveValue('')
    await usuario.type(campo, 'tp ViviEluxy Fitshow{Enter}')
    await usuario.type(campo, 'say oi pessoal{Enter}')
    expect(enviar).toHaveBeenNthCalledWith(2, 'tp ViviEluxy Fitshow')
    expect(enviar).toHaveBeenNthCalledWith(3, 'say oi pessoal')
  })

  it('↑ e ↓ navegam no histórico, que fica salvo', async () => {
    const usuario = userEvent.setup()
    const { campo } = montar()
    await usuario.type(campo, 'list{Enter}')
    await usuario.type(campo, 'save-all{Enter}')
    await usuario.keyboard('{ArrowUp}')
    expect(campo).toHaveValue('save-all')
    await usuario.keyboard('{ArrowUp}{ArrowUp}')
    expect(campo).toHaveValue('list')
    await usuario.keyboard('{ArrowDown}')
    expect(campo).toHaveValue('save-all')
    await usuario.keyboard('{ArrowDown}')
    expect(campo).toHaveValue('')
    expect(JSON.parse(localStorage.getItem('painel-cobbleverse:historico-comandos')!)).toEqual([
      'save-all',
      'list',
    ])
  })

  it('stop, ban, kick, op e deop só saem depois da confirmação', async () => {
    const usuario = userEvent.setup()
    const { campo, enviar } = montar()
    await usuario.type(campo, 'ban Intruso griefing{Enter}')
    expect(enviar).not.toHaveBeenCalled()
    await usuario.click(await screen.findByRole('button', { name: 'Cancelar' }))
    expect(enviar).not.toHaveBeenCalled()
    await usuario.type(campo, '{Enter}')
    const dialogo = await screen.findByRole('dialog')
    expect(dialogo).toHaveTextContent('"ban Intruso griefing" mexe no servidor')
    await usuario.click(within(dialogo).getByRole('button', { name: 'Enviar' }))
    expect(enviar).toHaveBeenCalledWith('ban Intruso griefing')
  })

  it('quebra de linha ou controle é recusado antes de sair do front', async () => {
    const usuario = userEvent.setup()
    const { campo, enviar } = montar()
    await usuario.click(campo)
    await usuario.paste('say oi\u0007op Intruso')
    await usuario.keyboard('{Enter}')
    expect(enviar).not.toHaveBeenCalled()
    expect(screen.getByRole('alert')).toHaveTextContent('quebra de linha')
  })

  it('erro do backend aparece e o texto fica para corrigir', async () => {
    const usuario = userEvent.setup()
    const { campo } = montar(
      vi.fn().mockRejectedValue(new ErroApi('backend', 'O servidor não está ligado.')),
    )
    await usuario.type(campo, 'list{Enter}')
    expect(await screen.findByRole('alert')).toHaveTextContent('O servidor não está ligado.')
    expect(campo).toHaveValue('list')
  })

  it('erro inesperado vira mensagem genérica e campo vazio não envia', async () => {
    const usuario = userEvent.setup()
    const { campo, enviar } = montar(vi.fn().mockRejectedValue(new Error('<b>interno</b>')))
    await usuario.type(campo, '{Enter}')
    expect(enviar).not.toHaveBeenCalled()
    await usuario.type(campo, 'list{Enter}')
    expect(await screen.findByRole('alert')).toHaveTextContent('Não foi possível enviar o comando.')
  })
})
