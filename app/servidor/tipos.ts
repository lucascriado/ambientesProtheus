export type Json = Record<string, any>;

export interface LinhaLog { t: string; l: string; k?: string }
export interface Etapa { id: string; nome: string; estado: string }

export interface BaseResumo { id: string; dir: string; ini: string }

export interface PontoPilha { funcao: string; fonte: string; compilado: string; linha: number }
export interface ResumoErro {
  mensagem: string; thread: string; usuario: string; maquina: string; quando: string;
  funcao: string; fonte: string; linha: number; compilado: string;
  pilha: PontoPilha[];
  /** primeira User Function da pilha: em geral é por onde começar a olhar */
  meu: PontoPilha | null;
}
export type TipoSecao = 'publicas' | 'arquivos' | 'interno' | 'funcao';
export interface Secao { tipo: TipoSecao; titulo: string; linhas: string[] }

/** Erro com o código HTTP que a rota deve responder. */
export class ErroHttp extends Error {
  codigo: number;
  extra: Json;
  constructor(codigo: number, mensagem: string, extra: Json = {}) { super(mensagem); this.codigo = codigo; this.extra = extra; }
}
