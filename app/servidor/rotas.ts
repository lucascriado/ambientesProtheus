// Todas as rotas /api. A maioria só repassa para uma operação do ponte.ps1.
import { pede, type NomeFila } from './ponte.ts';
import { criaVerificadorAtualizacao } from './atualizacao.ts';
import { criaLeitorDeErros } from './erros.ts';
import { iniciaCriacao, iniciaJob, jobDe, logJob, progresso, resumoJob } from './tarefas.ts';
import { ErroHttp, type Json } from './tipos.ts';

export type Rota = (b: Json, q: URLSearchParams) => unknown;
const texto = (v: unknown) => (v === undefined || v === null ? '' : String(v));
const desde = (q: URLSearchParams) => Math.max(0, parseInt(q.get('desde') || '0', 10) || 0);
const erros = criaLeitorDeErros();
const atualizacao = criaVerificadorAtualizacao();

/** Rota que é uma operação do PowerShell com o mesmo nome. */
const motor = (fila: NomeFila, op: string): Rota => (b) => pede(fila, op, b);

export const ROTAS: Record<string, Rota> = {
  '/api/detectar': (_, q) => pede('maquina', 'detectar', { raiz: q.get('raiz') ?? '' }),
  '/api/binarios': motor('maquina', 'binarios'),
  '/api/testar-banco': motor('maquina', 'testar-banco'),
  '/api/validar': motor('maquina', 'validar'),
  '/api/criar': async (b) => {
    const v = await pede('maquina', 'validar', b);
    if (!v.ok) throw new ErroHttp(400, 'A validacao falhou.', { validacao: v });
    iniciaCriacao(b);
    return { ok: true };
  },
  '/api/progresso': (_, q) => progresso(desde(q)),
  '/api/escolher': motor('janela', 'escolher'),
  '/api/abrir': motor('bases', 'abrir'),

  '/api/arte/estado': motor('maquina', 'arte/estado'),
  '/api/arte/info': motor('arte', 'arte/info'),
  '/api/arte/next': motor('arte', 'arte/next'),
  '/api/arte/rpos': motor('arte', 'arte/rpos'),
  '/api/arte/login': motor('maquina', 'arte/login'),

  '/api/bases/estado': async () => ({ ...(await pede('bases', 'bases/estado')), job: resumoJob() }),
  '/api/bases/versoes': motor('arte', 'bases/versoes'),
  '/api/bases/pasta': motor('bases', 'bases/pasta'),
  '/api/bases/release': motor('bases', 'bases/release'),
  '/api/bases/dbaccess': motor('bases', 'bases/dbaccess'),
  '/api/bases/acao': (b) => { iniciaJob(texto(b.id), texto(b.acao), texto(b.appLocal), texto(b.versao)); return { ok: true }; },
  '/api/bases/log': (_, q) => logJob(desde(q)),
  '/api/bases/ini/ler': motor('bases', 'bases/ini/ler'),
  '/api/bases/ini/backup': motor('bases', 'bases/ini/backup'),
  '/api/bases/ini/gravar': (b) => {
    const titulo = jobDe(texto(b.id));
    if (titulo) throw new Error(`Espere terminar: ${titulo} em ${b.id}.`);
    return pede('bases', 'bases/ini/gravar', b);
  },

  '/api/erros': (_, q) => erros.lista(q.get('reler') === '1'),
  '/api/erros/ler': (b) => erros.le(texto(b.base), texto(b.nome)),

  '/api/atualizacao': (_, q) => atualizacao.verificar(q.get('forcar') === '1'),
  '/api/atualizacao/aplicar': () => atualizacao.aplicar(),

  '/api/webagent/lista': motor('bases', 'webagent/lista'),
  '/api/webagent/adicionar': motor('bases', 'webagent/adicionar'),
  '/api/webagent/remover': motor('bases', 'webagent/remover'),
  '/api/webagent/abrir': motor('bases', 'webagent/abrir'),
};
