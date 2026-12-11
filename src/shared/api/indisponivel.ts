import type { Backend } from './contrato'
import { ErroApi } from './erros'

const MENSAGEM = 'Abra o painel pelo aplicativo para falar com o servidor.'

/** Usado no build de produção fora do Tauri: toda chamada falha com uma mensagem clara. */
export function criarBackendIndisponivel(): Backend {
  const falhar = () => Promise.reject(new ErroApi('fora_do_app', MENSAGEM))
  return {
    modo: 'indisponivel',
    lerPropriedades: falhar,
    validarComando: falhar,
    interpretarLinhaLog: falhar,
    obterConfig: falhar,
    salvarConfig: falhar,
    testarConfig: falhar,
    niveisAcoes: falhar,
    iniciarServidor: falhar,
    pararServidor: falhar,
    forcarParada: falhar,
    estadoServidor: falhar,
    linhasRecentes: falhar,
    enviarComando: falhar,
    listarHistorico: falhar,
    enderecosRede: falhar,
    resumoInicio: falhar,
    catalogo: falhar,
    listasJogadores: falhar,
    acaoJogador: falhar,
    definirWhitelist: falhar,
    previaTeleporte: falhar,
    teleportar: falhar,
    previaDarItem: falhar,
    darItem: falhar,
    metricasAtuais: falhar,
    serieMetricas: falhar,
    gerarRelatorioSpark: falhar,
    estadoRelatorioSpark: falhar,
    abrirRelatorioSpark: falhar,
    listarBackups: falhar,
    espacoBackups: falhar,
    fazerBackup: falhar,
    estadoBackup: falhar,
    apagarBackup: falhar,
    abrirPastaBackups: falhar,
    obterConfigTextile: falhar,
    salvarConfigTextile: falhar,
    restaurarBackup: falhar,
    salvarPropriedades: falhar,
    listarGameRules: falhar,
    chunkyIniciar: falhar,
    chunkyAcao: falhar,
    estadoChunky: falhar,
    statusBlueMap: falhar,
    salvarGameRules: falhar,
    definirTituloJanela: falhar,
    ouvir: falhar,
  }
}
