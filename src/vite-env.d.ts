/// <reference types="vite/client" />

interface ImportMetaEnv {
  readonly VITE_PASTA_SERVIDOR_PADRAO?: string
}

interface ImportMeta {
  readonly env: ImportMetaEnv
}
