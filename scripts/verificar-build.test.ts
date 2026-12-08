// @vitest-environment node
import { spawnSync } from 'node:child_process'
import { mkdtempSync, mkdirSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

import { MARCA_SIMULADO } from '@/shared/api/simulado/dados'

const PAINEL =
  'reject(new X("fora_do_app","Abra o painel pelo aplicativo para falar com o servidor."))'

function rodar(arquivos: Record<string, string>) {
  const pasta = mkdtempSync(join(tmpdir(), 'build-'))
  try {
    for (const [nome, conteudo] of Object.entries(arquivos)) {
      mkdirSync(join(pasta, nome, '..'), { recursive: true })
      writeFileSync(join(pasta, nome), conteudo)
    }
    return spawnSync(process.execPath, ['scripts/verificar-build.mjs', pasta], { encoding: 'utf8' })
  } finally {
    rmSync(pasta, { recursive: true, force: true })
  }
}

describe('scripts/verificar-build.mjs', () => {
  it('aprova um build sem o modo simulado', () => {
    const r = rodar({ 'index.html': '<div id="root">', 'assets/index.js': PAINEL })
    expect(r.status).toBe(0)
  })

  it('reprova um build que contém o modo simulado', () => {
    const r = rodar({
      'assets/index.js': PAINEL,
      'assets/simulado-x.js': `const m="${MARCA_SIMULADO}"`,
    })
    expect(r.status).toBe(1)
    expect(r.stderr).toContain('simulado-x.js')
  })

  it('reprova uma pasta que não é o build do painel', () => {
    const r = rodar({ 'assets/outro.js': 'console.log(1)' })
    expect(r.status).toBe(1)
    expect(r.stderr).toContain('não tem o código do painel')
  })

  it('reprova quando a pasta não existe', () => {
    const r = spawnSync(
      process.execPath,
      ['scripts/verificar-build.mjs', join(tmpdir(), 'nao-existe-123')],
      { encoding: 'utf8' },
    )
    expect(r.status).toBe(1)
  })

  it('usa a mesma marca do modo simulado', async () => {
    const { readFileSync } = await import('node:fs')
    expect(readFileSync('scripts/verificar-build.mjs', 'utf8')).toContain(`'${MARCA_SIMULADO}'`)
  })
})
