// Formata os arquivos Rust do commit. Se o Rust não estiver instalado nesta máquina,
// avisa e segue: o CI roda `cargo fmt --check` de qualquer forma.
import { spawnSync } from 'node:child_process'

const arquivos = process.argv.slice(2)
const resultado = spawnSync('rustfmt', ['--edition', '2024', ...arquivos], { stdio: 'inherit' })

if (resultado.error?.code === 'ENOENT') {
  console.warn('⚠ rustfmt não encontrado: instale o Rust (https://rustup.rs) para formatar os .rs.')
  process.exit(0)
}
process.exit(resultado.status ?? 1)
