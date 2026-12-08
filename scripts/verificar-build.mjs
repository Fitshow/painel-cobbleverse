// Teste de segurança do build: o modo simulado não pode estar no build de produção.
import { readdirSync, readFileSync, statSync } from 'node:fs'
import { join } from 'node:path'

const MARCA = 'painel-cobbleverse:modo-simulado'
// Texto do adaptador indisponível: tem que estar no build, senão o script olhou a pasta errada.
const ESPERADO = 'Abra o painel pelo aplicativo'
const pasta = process.argv[2] ?? 'dist'

function arquivos(dir) {
  return readdirSync(dir).flatMap((nome) => {
    const caminho = join(dir, nome)
    return statSync(caminho).isDirectory() ? arquivos(caminho) : [caminho]
  })
}

let lista
try {
  lista = arquivos(pasta)
} catch {
  console.error(`Pasta ${pasta} não encontrada. Rode npm run build antes.`)
  process.exit(1)
}

const codigo = lista
  .filter((f) => /\.(js|mjs|html)$/.test(f))
  .map((f) => [f, readFileSync(f, 'utf8')])
if (!codigo.some(([, texto]) => texto.includes(ESPERADO))) {
  console.error(`O build em ${pasta} não tem o código do painel. Confira a pasta.`)
  process.exit(1)
}
const comMarca = codigo.filter(([, texto]) => texto.includes(MARCA)).map(([f]) => f)
if (comMarca.length) {
  console.error(`O modo simulado entrou no build de produção:\n- ${comMarca.join('\n- ')}`)
  process.exit(1)
}
console.log(`✔ Build sem o modo simulado (${codigo.length} arquivos verificados)`)
