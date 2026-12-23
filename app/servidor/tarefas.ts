// Trabalhos longos: ação numa base (um por vez) e criação de ambiente. Nunca os dois juntos.
import { trabalho } from './ponte.ts';
import type { Etapa, Json, LinhaLog } from './tipos.ts';

export const TITULOS: Record<string, string> = {
  'subir-servico': 'Subir como servico', 'subir-console': 'Subir em console', desligar: 'Desligar', reiniciar: 'Reiniciar',
  rpo: 'Atualizar RPO', binarios: 'Atualizar binarios', 'ini-rest': 'Atualizar INI (REST)',
  'gravar-limpa': 'Gravar base limpa', 'restaurar-limpa': 'Restaurar base limpa', backup: 'Backup agora',
};
// os ids são os mesmos de Rodar '<id>' em Criar-Ambiente (motor.ps1)
export const ETAPAS: [string, string][] = [
  ['download', 'Download do ARTE'], ['pastas', 'Estrutura de pastas e binarios'], ['banco', 'Banco de dados'], ['odbc', 'ODBC'],
  ['dbaccess', 'DBAccess (dbaccess.ini)'], ['monitor', 'DBMonitor / TOTVS Monitor'], ['appserver', 'AppServer (appserver.ini)'],
  ['servicos', 'Servicos do Windows'], ['vscode', 'VS Code (TDS)'], ['iniciar', 'Iniciar e testar'], ['ficha', 'Ficha do ambiente'],
];

const job = { rodando: false, fim: false, sucesso: false, id: '', titulo: '', linhas: [] as LinhaLog[] };
const criacao = { rodando: false, fim: false, sucesso: false, linhas: [] as LinhaLog[], etapas: [] as Etapa[] };

export const ocupado = () => job.rodando || criacao.rodando;
export const jobDe = (id: string) => (job.rodando && job.id.toLowerCase() === id.toLowerCase() ? job.titulo : '');
export const resumoJob = () => ({ rodando: job.rodando, fim: job.fim, sucesso: job.sucesso, id: job.id, titulo: job.titulo, total: job.linhas.length });
export const logJob = (desde: number) => ({ ...resumoJob(), linhas: job.linhas.slice(desde) });
export const progresso = (desde: number) => ({ ...criacao, total: criacao.linhas.length, linhas: criacao.linhas.slice(desde) });

const agora = () => new Date().toTimeString().slice(0, 8);
type Andamento = { rodando: boolean; fim: boolean; sucesso: boolean; linhas: LinhaLog[] };
function acompanha(alvo: Andamento, tipo: 'job' | 'criar', pedido: Json, aoReceber: (m: Json) => void = () => {}): void {
  Object.assign(alvo, { rodando: true, fim: false, sucesso: false, linhas: [] });
  trabalho(tipo, pedido, (m) => {
    if (m.linhas) alvo.linhas.push(...m.linhas);
    aoReceber(m);
    if (m.fim) Object.assign(alvo, { fim: true, sucesso: m.sucesso, rodando: false });
  }, (motivo) => {
    if (alvo.fim) return;
    alvo.linhas.push({ t: agora(), l: `ERRO: ${motivo}`, k: 'e' });
    Object.assign(alvo, { fim: true, sucesso: false, rodando: false });
  });
}

export function iniciaJob(id: string, acao: string, appLocal: string, versao: string): void {
  if (job.rodando) throw new Error(`Ja existe uma acao em andamento: ${job.titulo} em ${job.id}.`);
  if (!Object.hasOwn(TITULOS, acao)) throw new Error(`Acao invalida: ${acao}`);
  if (criacao.rodando) throw new Error('Espere a criacao de ambiente terminar.');
  job.id = id; job.titulo = TITULOS[acao];
  acompanha(job, 'job', { id, acao, titulo: job.titulo, appLocal, versao });
}
export function iniciaCriacao(cfg: Json): void {
  if (criacao.rodando) throw new Error('Ja existe uma criacao em andamento.');
  if (job.rodando) throw new Error(`Espere terminar: ${job.titulo} em ${job.id}.`);
  criacao.etapas = ETAPAS.map(([id, nome]) => ({ id, nome, estado: 'pendente' }));
  acompanha(criacao, 'criar', { cfg, etapas: criacao.etapas }, (m) => { if (m.etapas) criacao.etapas = m.etapas; });
}
