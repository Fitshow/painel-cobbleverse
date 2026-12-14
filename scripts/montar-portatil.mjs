// Monta a pasta portátil do app em dist-portatil/Server Cobbleverse, depois do `tauri build`.
// Não leva `painel/` nem arquivos do servidor: extrair por cima de uma pasta em uso só troca o app.
import { copyFileSync, existsSync, mkdirSync, rmSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'

const executavel = process.argv[2] ?? 'src-tauri/target/release/painel-cobbleverse.exe'
const saida = process.argv[3] ?? 'dist-portatil'

if (!existsSync(executavel)) {
  console.error(`Não achei ${executavel}. Rode npm run tauri build antes.`)
  process.exit(1)
}

const pasta = join(saida, 'Server Cobbleverse')
rmSync(pasta, { recursive: true, force: true })
mkdirSync(join(pasta, 'servidor'), { recursive: true })
copyFileSync(executavel, join(pasta, 'Painel COBBLEVERSE.exe'))
writeFileSync(
  join(pasta, 'servidor', 'COLOQUE O SERVIDOR AQUI.txt'),
  [
    'Coloque nesta pasta os arquivos do servidor: server.jar, mods, config, world e os demais.',
    'Depois abra o "Painel COBBLEVERSE.exe", na pasta de cima.',
    'Para mudar a pasta "Server Cobbleverse" de lugar, pare o servidor e feche o painel antes.',
    '',
  ].join('\r\n'),
)
console.log(`✔ ${pasta}`)
