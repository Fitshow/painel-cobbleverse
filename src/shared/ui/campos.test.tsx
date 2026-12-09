import { fireEvent, render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { useState } from 'react'

import { CampoNumero, Field, Input, Select, Slider, Switch, validarNumero } from '.'

describe('Field + Input', () => {
  it('clicar no rótulo foca o campo', async () => {
    render(
      <Field rotulo="Nome do servidor">
        <Input />
      </Field>,
    )
    await userEvent.click(screen.getByText('Nome do servidor'))
    expect(screen.getByLabelText('Nome do servidor')).toHaveFocus()
  })

  it('liga dica e erro ao campo e anuncia o erro', () => {
    render(
      <Field rotulo="Porta" dica="Padrão 25565" erro="Porta inválida.">
        <Input />
      </Field>,
    )
    const campo = screen.getByLabelText('Porta')
    expect(campo).toHaveAttribute('aria-invalid', 'true')
    expect(campo).toHaveAccessibleDescription('Padrão 25565 Porta inválida.')
    expect(screen.getByRole('alert')).toHaveTextContent('Porta inválida.')
  })

  it('sem erro não marca inválido nem descreve', () => {
    render(
      <Field rotulo="Seed">
        <Input mono placeholder="aleatória" />
      </Field>,
    )
    const campo = screen.getByLabelText('Seed')
    expect(campo).not.toHaveAttribute('aria-invalid')
    expect(campo).not.toHaveAttribute('aria-describedby')
    expect(campo).toHaveClass('input', 'input-mono')
    expect(screen.queryByRole('alert')).not.toBeInTheDocument()
  })

  it('desabilita com motivo explicado', () => {
    render(
      <Field rotulo="Memória" motivoDesabilitado="Pare o servidor para mudar.">
        <Input />
      </Field>,
    )
    const campo = screen.getByLabelText('Memória')
    expect(campo).toBeDisabled()
    expect(campo).toHaveAccessibleDescription('Pare o servidor para mudar.')
  })

  it('Input funciona fora de um Field', () => {
    render(<Input aria-label="Busca" className="extra" disabled />)
    expect(screen.getByLabelText('Busca')).toHaveClass('input', 'extra')
    expect(screen.getByLabelText('Busca')).toBeDisabled()
  })
})

describe('Select', () => {
  const opcoes = [
    { valor: 'easy', rotulo: 'Fácil' },
    { valor: 'hard', rotulo: 'Difícil' },
  ]

  it('liga ao rótulo, lista opções e troca pelo teclado', async () => {
    const aoMudar = vi.fn()
    render(
      <Field rotulo="Dificuldade">
        <Select opcoes={opcoes} defaultValue="easy" onChange={(e) => aoMudar(e.target.value)} />
      </Field>,
    )
    const select = screen.getByLabelText('Dificuldade')
    expect(screen.getAllByRole('option')).toHaveLength(2)
    await userEvent.selectOptions(select, 'hard')
    expect(aoMudar).toHaveBeenCalledWith('hard')
  })

  it('desabilita pelo Field ou pela prop', () => {
    const { rerender } = render(
      <Field rotulo="Modo" motivoDesabilitado="Só com o servidor parado.">
        <Select opcoes={opcoes} />
      </Field>,
    )
    expect(screen.getByLabelText('Modo')).toBeDisabled()
    rerender(<Select aria-label="Modo" opcoes={opcoes} disabled />)
    expect(screen.getByLabelText('Modo')).toBeDisabled()
  })
})

function SwitchControlado({ desabilitado = false }: { desabilitado?: boolean }) {
  const [ligado, setLigado] = useState(false)
  return <Switch rotulo="PvP" ligado={ligado} aoMudar={setLigado} desabilitado={desabilitado} />
}

describe('Switch', () => {
  it('alterna com clique e com Espaço', async () => {
    render(<SwitchControlado />)
    const sw = screen.getByRole('switch', { name: 'PvP' })
    expect(sw).toHaveAttribute('aria-checked', 'false')
    await userEvent.click(sw)
    expect(sw).toHaveAttribute('aria-checked', 'true')
    expect(sw).toHaveClass('on')
    sw.focus()
    await userEvent.keyboard(' ')
    expect(sw).toHaveAttribute('aria-checked', 'false')
  })

  it('desabilitado não alterna', async () => {
    render(<SwitchControlado desabilitado />)
    const sw = screen.getByRole('switch', { name: 'PvP' })
    await userEvent.click(sw)
    expect(sw).toHaveAttribute('aria-checked', 'false')
    expect(sw).toBeDisabled()
  })

  it('usa o rótulo do Field e o motivo de desabilitado', () => {
    render(
      <Field rotulo="Whitelist" motivoDesabilitado="Sem permissão.">
        <Switch ligado aoMudar={vi.fn()} />
      </Field>,
    )
    const sw = screen.getByRole('switch', { name: 'Whitelist' })
    expect(sw).toBeDisabled()
    expect(sw).toHaveAccessibleDescription('Sem permissão.')
  })
})

describe('Slider', () => {
  it('respeita min, max e passo e anuncia a unidade', () => {
    const aoMudar = vi.fn()
    render(
      <Slider
        rotulo="Memória"
        valor={4}
        min={4}
        max={16}
        passo={2}
        unidade="GB"
        marcas={[4, 8, 12, 16]}
        aoMudar={aoMudar}
      />,
    )
    const slider = screen.getByRole('slider', { name: 'Memória' })
    expect(slider).toHaveAttribute('min', '4')
    expect(slider).toHaveAttribute('max', '16')
    expect(slider).toHaveAttribute('step', '2')
    expect(slider).toHaveAttribute('aria-valuetext', '4 GB')
    fireEvent.change(slider, { target: { value: '10' } })
    expect(aoMudar).toHaveBeenLastCalledWith(10)
    expect(document.querySelectorAll('.slider-marcas span')).toHaveLength(4)
  })

  it('limita valores de fora ao intervalo', () => {
    const aoMudar = vi.fn()
    render(<Slider rotulo="Distância" valor={99} min={2} max={32} aoMudar={aoMudar} />)
    const slider = screen.getByRole('slider', { name: 'Distância' })
    expect(slider).toHaveValue('32')
    expect(slider).toHaveAttribute('aria-valuetext', '32')
    expect(document.querySelector('.slider-marcas')).toBeNull()
  })

  it('desabilita pelo Field', () => {
    render(
      <Field rotulo="Jogadores" motivoDesabilitado="Pare o servidor.">
        <Slider valor={10} min={1} max={20} aoMudar={vi.fn()} />
      </Field>,
    )
    expect(screen.getByLabelText('Jogadores')).toBeDisabled()
  })
})

describe('validarNumero (segurança)', () => {
  it.each([
    ['', 'Informe um número.'],
    ['abc', 'Use só números.'],
    ['1e9', 'Use só números.'],
    ['25565; stop', 'Use só números.'],
    ['0', 'Use um valor entre 1 e 65535.'],
    ['70000', 'Use um valor entre 1 e 65535.'],
  ])('recusa %j', (texto, erro) => {
    expect(validarNumero(texto, { min: 1, max: 65535 })).toBe(erro)
  })

  it('aceita valores no intervalo, com vírgula ou espaços', () => {
    expect(validarNumero(' 25565 ', { min: 1, max: 65535 })).toBeNull()
    expect(validarNumero('1,5', { min: 0, max: 2, passo: 0.5 })).toBeNull()
  })

  it('verifica o passo e limites de um lado só', () => {
    expect(validarNumero('5', { min: 4, max: 16, passo: 2 })).toBe('Use múltiplos de 2.')
    expect(validarNumero('-1', { min: 0 })).toBe('Use um valor a partir de 0.')
    expect(validarNumero('11', { max: 10 })).toBe('Use um valor até 10.')
    expect(validarNumero('-3', {})).toBeNull()
  })
})

describe('CampoNumero', () => {
  it('recusa valor fora do intervalo antes de enviar e mostra o erro', async () => {
    const aoMudar = vi.fn()
    render(
      <CampoNumero rotulo="Jogadores máximos" valor={10} min={1} max={100} aoMudar={aoMudar} />,
    )
    const campo = screen.getByLabelText('Jogadores máximos')
    await userEvent.clear(campo)
    await userEvent.type(campo, '500')
    expect(screen.getByRole('alert')).toHaveTextContent('Use um valor entre 1 e 100.')
    expect(campo).toHaveAttribute('aria-invalid', 'true')
    expect(aoMudar).not.toHaveBeenCalledWith(500)
    expect(aoMudar.mock.calls.every(([v]) => v >= 1 && v <= 100)).toBe(true)
  })

  it('repassa números válidos', async () => {
    const aoMudar = vi.fn()
    render(
      <CampoNumero
        rotulo="Distância"
        valor={8}
        min={2}
        max={32}
        aoMudar={aoMudar}
        dica="Em chunks"
      />,
    )
    const campo = screen.getByLabelText('Distância')
    await userEvent.clear(campo)
    await userEvent.type(campo, '12')
    expect(aoMudar).toHaveBeenLastCalledWith(12)
    expect(screen.queryByRole('alert')).not.toBeInTheDocument()
  })
})
