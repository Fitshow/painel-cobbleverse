import type { DadosInicio } from './tipos'

const GB = 1024 ** 3

/**
 * Dados de exemplo da tela Início até a ligação com o backend (#35). Não é o modo simulado:
 * é só o conteúdo provisório da tela, sem a marca do adaptador simulado.
 */
export const dadosExemplo: DadosInicio = {
  versoes: 'Servidor COBBLEVERSE · Minecraft 1.21.1 · Fabric · Java 21',
  jogadores: [
    {
      nome: 'Fitshow',
      sessaoMin: 134,
      dimensao: 'Overworld',
      bioma: 'Picos Congelados',
      time: { quantidade: 6, destaque: 'Mega Golurk nv. 72' },
      pingMs: 18,
    },
    {
      nome: 'ViviEluxy',
      sessaoMin: 112,
      dimensao: 'Overworld',
      bioma: 'Floresta',
      time: { quantidade: 5, destaque: 'Sylveon nv. 58' },
      pingMs: 24,
    },
    {
      nome: 'Jhanos_',
      sessaoMin: 38,
      dimensao: 'Nether',
      bioma: 'Vale das Almas',
      time: { quantidade: 4, destaque: 'Arcanine nv. 51' },
      pingMs: 41,
    },
  ],
  maximoJogadores: 20,
  pico: { quantidade: 4, hora: '21:10' },
  tps: 19.8,
  msptMs: 31,
  memoria: { usadaBytes: 7.2 * GB, maximaBytes: 12 * GB },
  disco: { livreBytes: 412 * GB, backupsBytes: 18.4 * GB },
  ultimoBackup: { quando: '2026-12-10T21:00:00Z', origem: 'automatico', tamanhoBytes: 1.6 * GB },
  agendamentos: [
    { nome: 'Backup automático', daquiA: 'em 1 h 12 min' },
    { nome: 'Reinício diário (06:00)', daquiA: 'em 11 h 30 min' },
  ],
  historico: [
    {
      quando: '2026-12-10T21:00:00Z',
      acao: 'Backup automático',
      nivel: 'O',
      resultado: 'sucesso',
      detalhe: null,
    },
    {
      quando: '2026-12-10T18:58:00Z',
      acao: 'Servidor iniciado',
      nivel: 'O',
      resultado: 'sucesso',
      detalhe: null,
    },
    {
      quando: '2026-12-10T18:40:00Z',
      acao: 'Chance de captura das Raids alterada',
      nivel: 'A',
      resultado: 'sucesso',
      detalhe: null,
    },
    {
      quando: '2026-12-10T18:31:00Z',
      acao: 'Mod Essential Commands adicionado',
      nivel: 'A',
      resultado: 'sucesso',
      detalhe: null,
    },
  ],
}
