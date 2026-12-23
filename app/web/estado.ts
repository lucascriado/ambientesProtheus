// Estado que mais de um arquivo da tela lê ou altera.
export interface DBAccess { dir: string; porta: number; servico: string; servicoExiste: boolean; modo: Modo; portaAberta: boolean; data: string }
export type Modo = 'servico' | 'console' | 'parado';
export interface Base {
  id: string; raiz: string; dir: string; ini: string; servico: string; servicoExiste: boolean; modo: Modo;
  tcp: number; tcpAberta: boolean; webapp: string; ambientes: string[]; aliases: string[]; tipo: string; release: string | null; releaseSalva: boolean;
  dbServidor: string; dbPorta: number; dbLocal: boolean; dbManual: string; dbaccess: DBAccess | null; dividido: string[];
  rpo: { arquivo: string; data: string; mb: number } | null; appData: string;
}
export interface Job { rodando: boolean; fim: boolean; sucesso: boolean; id: string; titulo: string; total: number }

export const E = {
  bases: [] as Base[],
  releasesArte: ['2410', '2510', '2610'],
  arteLogin: false,
  paisesAuto: ['arg', 'bol', 'bra', 'chi', 'col', 'mex', 'par', 'per'],
  jobAtivo: null as Job | null,
  jobDesde: 0,    // linhas do log já mostradas
  jobVisto: '',   // último job que a pessoa já viu terminar
};
