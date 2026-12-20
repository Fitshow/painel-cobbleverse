import pacote from '../../package.json?raw'
import cargo from '../../src-tauri/Cargo.toml?raw'
import tauri from '../../src-tauri/tauri.conf.json?raw'

const notas = import.meta.glob<string>('../../docs/release/*.md', {
  query: '?raw',
  import: 'default',
  eager: true,
})

const versao = (JSON.parse(pacote) as { version: string }).version

describe('versão do app', () => {
  it('é a mesma no package.json, no tauri.conf.json e no Cargo.toml', () => {
    expect(versao).toMatch(/^\d+\.\d+\.\d+$/)
    expect((JSON.parse(tauri) as { version: string }).version).toBe(versao)
    expect(/^version = "([^"]+)"/m.exec(cargo)?.[1]).toBe(versao)
  })

  it('tem notas da release para a versão atual', () => {
    expect(notas[`../../docs/release/v${versao}.md`]).toContain(`# Painel COBBLEVERSE v${versao}`)
  })
})
