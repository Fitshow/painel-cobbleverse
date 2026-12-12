// @vitest-environment node
import { spawnSync } from 'node:child_process'
import { mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

let temp: string
beforeEach(() => {
  temp = mkdtempSync(join(tmpdir(), 'portatil-'))
})
afterEach(() => rmSync(temp, { recursive: true, force: true }))

function rodar(executavel: string) {
  return spawnSync(process.execPath, ['scripts/montar-portatil.mjs', executavel, temp], {
    encoding: 'utf8',
  })
}

describe('scripts/montar-portatil.mjs', () => {
  it('monta o app com a pasta servidor ao lado e nada além disso', () => {
    const exe = join(temp, 'app.exe')
    writeFileSync(exe, 'binario')
    const pasta = join(temp, 'Server Cobbleverse')
    mkdirSync(pasta)
    writeFileSync(join(pasta, 'sobra.txt'), '')

    expect(rodar(exe).status).toBe(0)
    expect(readdirSync(pasta).sort()).toEqual(['Painel COBBLEVERSE.exe', 'servidor'])
    expect(readFileSync(join(pasta, 'Painel COBBLEVERSE.exe'), 'utf8')).toBe('binario')
    expect(readdirSync(join(pasta, 'servidor'))).toEqual(['COLOQUE O SERVIDOR AQUI.txt'])
  })

  it('para se o app ainda não foi compilado', () => {
    const r = rodar(join(temp, 'nao-existe.exe'))
    expect(r.status).toBe(1)
    expect(r.stderr).toContain('npm run tauri build')
  })
})
