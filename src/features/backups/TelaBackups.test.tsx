import { cleanup, render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'

import type { Backup } from '@/shared/api'
import { ProvedorToasts } from '@/shared/ui'
import { maliciosas } from '@/test/maliciosas'

import { TelaBackups, type DadosBackups, type TelaBackupsProps } from './TelaBackups'

const AGORA = new Date(2026, 11, 11, 20, 0)
const GB = 1024 ** 3

const backups: Backup[] = [
  {
    arquivo: 'world/2026-12-11_18.00.00.zip',
    criadoEm: new Date(2026, 11, 11, 18, 0).toISOString(),
    nome: null,
    origem: 'automatico',
    tamanhoBytes: 1.6 * GB,
  },
  {
    arquivo: 'world/2026-12-10_16.12.00#antes da raid.zip',
    criadoEm: new Date(2026, 11, 10, 16, 12).toISOString(),
    nome: 'antes da raid',
    origem: 'manual',
    tamanhoBytes: 1.5 * GB,
  },
  {
    arquivo: '2026-12-03_18.20.00#antes_reset.tar.gz',
    criadoEm: new Date(2026, 11, 3, 18, 20).toISOString(),
    nome: 'antes_reset',
    origem: 'antes_reset',
    tamanhoBytes: 35 * 1024 ** 2,
  },
]

const dados: DadosBackups = {
  backups,
  espaco: { livreBytes: 412 * GB, totalBytes: 860 * GB, usadoBytes: 18.4 * GB, poucoEspaco: false },
  textile: { intervaloS: 10_800, manter: 12, backupAoDesligar: true, pularSemJogadores: true },
}

function montar(props: Partial<TelaBackupsProps> = {}) {
  const acoes = {
    aoAbrirPasta: vi.fn(),
    aoFazerBackup: vi.fn(async () => {}),
    aoApagar: vi.fn(async () => {}),
    aoRestaurar: vi.fn(async () => {}),
    aoSalvarTextile: vi.fn(async () => {}),
    aoTentarDeNovo: vi.fn(),
  }
  render(
    <ProvedorToasts>
      <TelaBackups
        situacao={{ tipo: 'pronto', dados }}
        agora={AGORA}
        servidorDesligado
        backupEmAndamento={false}
        progressoRestauracao={null}
        larguraGrafico={400}
        {...acoes}
        {...props}
      />
    </ProvedorToasts>,
  )
  return acoes
}

const linha = (nome: string) => screen.getByRole('group', { name: `Ações para ${nome}` })

describe('TelaBackups', () => {
  it('lista os backups com data, nome, origem e tamanho', () => {
    montar()
    expect(screen.getByRole('heading', { name: 'Backups salvos (3)' })).toBeInTheDocument()
    expect(screen.getByText('Hoje, 18:00')).toBeInTheDocument()
    expect(screen.getByText('Ontem, 16:12')).toBeInTheDocument()
    expect(screen.getByText('03/12, 18:20')).toBeInTheDocument()
    expect(screen.getByText('2026-12-11_18.00.00')).toBeInTheDocument()
    expect(screen.getByText('antes da raid')).toBeInTheDocument()
    expect(screen.getByText('Automático')).toHaveClass('b-neutral')
    expect(screen.getByText('Manual')).toHaveClass('b-brand')
    expect(screen.getByText('Antes de reset')).toHaveClass('b-warning')
    expect(screen.getByText('1,6 GB')).toBeInTheDocument()
    expect(screen.getByText('35 MB')).toBeInTheDocument()
  })

  it('estados da lista: carregando, erro e vazia', async () => {
    const usuario = userEvent.setup()
    const { unmount } = render(
      <ProvedorToasts>
        <TelaBackups
          situacao={{ tipo: 'carregando' }}
          agora={AGORA}
          servidorDesligado
          backupEmAndamento={false}
          progressoRestauracao={null}
          aoAbrirPasta={vi.fn()}
          aoFazerBackup={vi.fn()}
          aoApagar={vi.fn()}
          aoRestaurar={vi.fn()}
          aoSalvarTextile={vi.fn()}
        />
      </ProvedorToasts>,
    )
    expect(screen.getByText('Carregando os backups')).toBeInTheDocument()
    unmount()
    const { aoTentarDeNovo } = montar({ situacao: { tipo: 'erro', erro: new Error('x') } })
    expect(screen.getByText('Não foi possível ler os backups')).toBeInTheDocument()
    await usuario.click(screen.getByRole('button', { name: 'Tentar de novo' }))
    expect(aoTentarDeNovo).toHaveBeenCalled()
  })

  it('lista vazia explica o que fazer', () => {
    montar({ situacao: { tipo: 'pronto', dados: { ...dados, backups: [] } } })
    expect(screen.getByText('Nenhum backup ainda')).toBeInTheDocument()
  })

  it('indicadores: último backup, quantidade e espaço', () => {
    montar()
    const ultimo = screen.getByRole('group', { name: 'Último backup' })
    expect(ultimo).toHaveTextContent('há 2 h')
    expect(ultimo).toHaveTextContent('Hoje, 18:00 · Automático')
    expect(screen.getByRole('group', { name: 'Quantidade' })).toHaveTextContent(
      '3O Textile mantém até 12',
    )
    expect(screen.getByRole('group', { name: 'Usado pelos backups' })).toHaveTextContent(
      '2,1% do disco',
    )
  })

  it('gráfico do tamanho: precisa de dois backups e deixa de fora os de antes de reset', () => {
    montar()
    const grafico = screen.getByRole('figure', { name: 'Tamanho dos backups' })
    const linhas = within(grafico).getAllByRole('row', { hidden: true }).slice(1)
    expect(linhas.map((l) => l.textContent)).toEqual([
      'Backup 2 · 10/12 16:121,5',
      'Backup 3 · 11/12 18:001,6',
    ])
  })

  it('troca a visão do gráfico e lembra a escolha', async () => {
    localStorage.clear()
    const usuario = userEvent.setup()
    montar()
    const visao = screen.getByRole('combobox', { name: 'Visão do gráfico' })
    expect(visao).toHaveValue('ajustado')
    await usuario.selectOptions(visao, 'Diferença')
    const grafico = screen.getByRole('figure', { name: 'Diferença para o backup anterior' })
    expect(within(grafico).getAllByRole('row', { hidden: true })[2]).toHaveTextContent(/\+10/)
    expect(screen.getByText('Em MB, comparado ao backup anterior')).toBeInTheDocument()
    expect(grafico.querySelector('.grafico-referencia')).not.toBeNull()
    await usuario.selectOptions(visao, 'Do zero')
    expect(screen.getByRole('figure', { name: 'Tamanho dos backups' })).toBeInTheDocument()
    cleanup()
    montar()
    expect(screen.getByRole('combobox', { name: 'Visão do gráfico' })).toHaveValue('zero')
    localStorage.clear()
  })

  it('a lista numera os backups, com o mais novo em cima', () => {
    montar()
    const tabela = screen.getByRole('table', { name: 'Backups salvos' })
    const numeros = within(tabela)
      .getAllByRole('row')
      .slice(1)
      .map((l) => within(l).getAllByRole('cell')[0].textContent)
    expect(numeros).toEqual(['3', '2', '1'])
  })

  it('gráfico com um backup só explica quando aparece', () => {
    montar({ situacao: { tipo: 'pronto', dados: { ...dados, backups: [backups[0]] } } })
    expect(screen.getByText('O gráfico aparece a partir do segundo backup.')).toBeInTheDocument()
    expect(screen.queryByRole('figure')).toBeNull()
  })

  it('espaço em disco sem alerta quando há folga', () => {
    montar()
    expect(screen.getByRole('progressbar', { name: 'Disco do servidor' })).toHaveAttribute(
      'aria-valuetext',
      '448 GB usados de 860 GB (52%)',
    )
    expect(screen.getByText('412 GB')).toBeInTheDocument()
    expect(screen.getByText('18,4 GB')).toBeInTheDocument()
    expect(screen.queryByRole('alert')).toBeNull()
  })

  it('pouco espaço mostra o alerta; disco não medido fica sem dados', () => {
    montar({
      situacao: {
        tipo: 'pronto',
        dados: {
          ...dados,
          espaco: { livreBytes: null, totalBytes: null, usadoBytes: 1, poucoEspaco: true },
        },
      },
    })
    expect(screen.getByRole('alert')).toHaveTextContent('Menos de 10 GB livres')
    expect(screen.getByRole('progressbar', { name: 'Disco do servidor' })).toHaveAttribute(
      'aria-valuetext',
      'sem dados',
    )
  })

  it('restaurar desabilitado com o servidor ligado', () => {
    montar({ servidorDesligado: false })
    const botao = within(linha('2026-12-11_18.00.00')).getByRole('button', { name: 'Restaurar' })
    expect(botao).toBeDisabled()
    expect(botao).toHaveAccessibleDescription('Restaurar exige o servidor desligado.')
  })

  it('backup que não é zip não restaura pelo painel', () => {
    montar()
    const botao = within(linha('antes_reset')).getByRole('button', { name: 'Restaurar' })
    expect(botao).toHaveAccessibleDescription('Só backups .zip podem ser restaurados pelo painel.')
  })

  it('restaurar com RESTAURAR chama o backend e mostra o progresso', async () => {
    const usuario = userEvent.setup()
    const { aoRestaurar } = montar({ progressoRestauracao: { feitoBytes: GB, totalBytes: 2 * GB } })
    await usuario.click(within(linha('antes da raid')).getByRole('button', { name: 'Restaurar' }))
    const modal = screen.getByRole('dialog', { name: 'Restaurar este backup?' })
    expect(modal).toHaveTextContent('Ontem, 16:12 (antes da raid)')
    expect(
      within(modal).getByRole('progressbar', { name: 'Restaurando o backup' }),
    ).toHaveAttribute('aria-valuetext', '1 GB de 2 GB (50%)')
    await usuario.type(within(modal).getByLabelText(/Digite RESTAURAR/), 'RESTAURAR')
    await usuario.click(within(modal).getByRole('button', { name: 'Restaurar backup' }))
    expect(aoRestaurar).toHaveBeenCalledWith('world/2026-12-10_16.12.00#antes da raid.zip')
  })

  it('segurança: restaurar não chama o backend sem RESTAURAR exato; Enter não confirma', async () => {
    const usuario = userEvent.setup()
    const { aoRestaurar } = montar()
    await usuario.click(
      within(linha('2026-12-11_18.00.00')).getByRole('button', { name: 'Restaurar' }),
    )
    const modal = screen.getByRole('dialog')
    const campo = within(modal).getByLabelText(/Digite RESTAURAR/)
    for (const texto of ['', 'CONFIRMAR', 'restaurar', 'RESTAURAR ', ' RESTAURAR', 'RESTAURA']) {
      await usuario.clear(campo)
      if (texto) await usuario.type(campo, texto)
      const botao = within(modal).getByRole('button', { name: 'Restaurar backup' })
      expect(botao, texto).toBeDisabled()
      await usuario.click(botao)
    }
    await usuario.clear(campo)
    await usuario.type(campo, 'RESTAURAR{Enter}')
    expect(aoRestaurar).not.toHaveBeenCalled()
  })

  it('segurança: apagar só depois da confirmação', async () => {
    const usuario = userEvent.setup()
    const { aoApagar } = montar()
    await usuario.click(within(linha('antes da raid')).getByRole('button', { name: 'Apagar' }))
    const modal = screen.getByRole('dialog', { name: 'Apagar este backup?' })
    expect(modal).toHaveTextContent('Não dá para desfazer')
    expect(aoApagar).not.toHaveBeenCalled()
    await usuario.click(within(modal).getByRole('button', { name: 'Cancelar' }))
    expect(aoApagar).not.toHaveBeenCalled()
    await usuario.click(within(linha('antes da raid')).getByRole('button', { name: 'Apagar' }))
    await usuario.click(screen.getByRole('button', { name: 'Apagar backup' }))
    expect(aoApagar).toHaveBeenCalledWith('world/2026-12-10_16.12.00#antes da raid.zip')
  })

  it('salvar configuração do Textile', async () => {
    const usuario = userEvent.setup()
    const { aoSalvarTextile } = montar()
    const salvar = screen.getByRole('button', { name: 'Salvar configuração' })
    expect(salvar).toHaveAccessibleDescription('Nada mudou.')
    await usuario.selectOptions(screen.getByLabelText('Intervalo entre backups'), 'Uma vez por dia')
    await usuario.selectOptions(screen.getByLabelText('Quantos manter'), '24 backups')
    await usuario.click(screen.getByRole('switch', { name: 'Backup ao desligar o servidor' }))
    await usuario.click(
      screen.getByRole('switch', { name: 'Pular se ninguém jogou desde o último' }),
    )
    await usuario.click(salvar)
    expect(aoSalvarTextile).toHaveBeenCalledWith({
      intervaloS: 86_400,
      manter: 24,
      backupAoDesligar: false,
      pularSemJogadores: false,
    })
  })

  it('fazer backup agora com comentário validado', async () => {
    const usuario = userEvent.setup()
    const { aoFazerBackup, aoAbrirPasta } = montar()
    await usuario.click(screen.getByRole('button', { name: 'Abrir pasta' }))
    expect(aoAbrirPasta).toHaveBeenCalled()
    await usuario.click(screen.getByRole('button', { name: 'Fazer backup agora' }))
    const campo = screen.getByLabelText('Comentário (opcional)')
    expect(campo).toHaveAttribute('maxLength', '32')
    await usuario.type(campo, 'raid; stop')
    expect(screen.getByRole('button', { name: 'Fazer backup' })).toBeDisabled()
    await usuario.clear(campo)
    await usuario.type(campo, ' antes da raid ')
    await usuario.click(screen.getByRole('button', { name: 'Fazer backup' }))
    expect(aoFazerBackup).toHaveBeenCalledWith('antes da raid')
  })

  it('backup em andamento mostra no botão', () => {
    montar({ backupEmAndamento: true })
    expect(screen.getByRole('button', { name: /Fazendo backup…/ })).toBeDisabled()
  })

  it('segurança: nome vindo do servidor aparece como texto', () => {
    const nome = maliciosas('textoServidor')[1]
    montar({
      situacao: {
        tipo: 'pronto',
        dados: { ...dados, backups: [{ ...backups[0], nome, origem: 'manual' }] },
      },
    })
    expect(screen.getByText(nome)).toBeInTheDocument()
    expect(document.querySelector('img[src="x"]')).toBeNull()
  })
})
