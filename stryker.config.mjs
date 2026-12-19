// Testes de mutação do front (#74): o Stryker muda o código de propósito e confere se algum teste
// percebe. Rodar com `npm run test:mutacao`; o relatório fica em reports/mutation.

/** O que nunca é mutado: o mesmo que a cobertura do Vitest deixa de fora (vite.config.ts) e os ajudantes de teste. */
const FORA = [
  '!src/**/*.d.ts',
  '!src/main.tsx',
  '!src/setupTests.ts',
  '!src/**/*.test.{ts,tsx}',
  '!src/**/index.ts',
  '!src/test/**',
  // O backend simulado só existe no modo de desenvolvimento e nos testes: o build de produção não o
  // leva (npm run verificar:build). A nota mede só o que vai para o app.
  '!src/shared/api/simulado/**',
]

/** Mesmos arquivos que a cobertura mede, menos o backend simulado. */
export const MUTAR = ['src/**/*.{ts,tsx}', ...FORA]

/** Componentes usados por quase todas as telas: cada mutante neles roda muitos testes. */
const UI_PESADOS = 'src/shared/ui/{DataTable,Button,Autocomplete,Modal,Card,Input,Badge}.tsx'

/**
 * Áreas de custo parecido, para o workflow rodar uma por máquina: tudo de uma vez levou 3 h 12 min em 8
 * núcleos, e uma máquina do GitHub tem 4 e para em 6 h. O custo de cada área é quantas vezes um teste
 * roda contra um mutante dela (medido na execução completa): os componentes de shared/ui sozinhos eram
 * quase metade, por isso ficam em duas áreas.
 */
export const AREAS = {
  'shared-ui-base': [UI_PESADOS],
  'shared-ui': ['src/shared/ui/**/*.{ts,tsx}', `!${UI_PESADOS}`],
  'shared-api': [
    'src/shared/api/**/*.{ts,tsx}',
    'src/shared/tema/**/*.{ts,tsx}',
    'src/shared/seguranca/**/*.{ts,tsx}',
    'src/shared/styles/**/*.{ts,tsx}',
    'src/shared/*.{ts,tsx}',
  ],
  jogadores: ['src/features/jogadores/**/*.{ts,tsx}'],
  'configuracoes-mods': [
    'src/features/configuracoes/**/*.{ts,tsx}',
    'src/features/mods/**/*.{ts,tsx}',
  ],
  'backups-console': ['src/features/backups/**/*.{ts,tsx}', 'src/features/console/**/*.{ts,tsx}'],
  'app-agendamentos': ['src/app/**/*.{ts,tsx}', 'src/features/agendamentos/**/*.{ts,tsx}'],
  'inicio-desempenho-mundo-rede': [
    'src/features/inicio/**/*.{ts,tsx}',
    'src/features/desempenho/**/*.{ts,tsx}',
    'src/features/mundo/**/*.{ts,tsx}',
    'src/features/rede/**/*.{ts,tsx}',
  ],
}

/** Sem área, o front inteiro; com uma, só ela (a variável vem da matriz fixa do workflow). */
export function arquivosDaArea(area) {
  if (area === undefined || area === '') return MUTAR
  if (!Object.hasOwn(AREAS, area)) throw new Error(`Área de mutação desconhecida: ${area}`)
  return [...AREAS[area], ...FORA]
}

const area = process.env.MUTACAO_AREA

/** @type {import('@stryker-mutator/api/core').PartialStrykerOptions} */
export default {
  testRunner: 'vitest',
  plugins: ['@stryker-mutator/vitest-runner', './scripts/stryker-fora-de-funcao.mjs'],
  ignorers: ['fora-de-funcao'],
  vitest: { configFile: 'vite.config.ts' },
  mutate: arquivosDaArea(area),
  // Cada mutante roda só os testes que passam pela linha mudada.
  coverageAnalysis: 'perTest',
  // Mutantes estáticos (constantes do módulo) obrigam a rodar a suíte inteira a cada um: eram 14% dos
  // mutantes e 72% do tempo (73 h estimadas contra 6 h). Ficam fora da nota, marcados como ignorados.
  ignoreStatic: true,
  reporters: ['html', 'json', 'clear-text', 'progress'],
  htmlReporter: { fileName: 'reports/mutation/index.html' },
  jsonReporter: { fileName: 'reports/mutation/mutation.json' },
  // Meta da #74: 70%. Abaixo disso o relatório fica vermelho, mas a execução não falha: subir a nota é
  // o trabalho da #76.
  thresholds: { high: 80, low: 70, break: null },
  // O Stryker copia o projeto para uma pasta temporária: fora as pastas geradas (só o target do Rust
  // passa de 40 GB) e o .env.local. O resto de src-tauri fica, porque testes leem a CSP e as permissões.
  ignorePatterns: [
    '/src-tauri/target',
    '/src-tauri/gen',
    '/dist',
    '/dist-portatil',
    '/coverage',
    '/reports',
    '/.env.local',
  ],
  tempDirName: '.stryker-tmp',
  cleanTempDir: 'always',
}
