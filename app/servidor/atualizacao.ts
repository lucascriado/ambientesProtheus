// Verificação e aplicação de atualizações do próprio app via Git (com fallback para API pública do GitHub).
import { execFile } from 'node:child_process';
import { existsSync } from 'node:fs';
import path from 'node:path';
import { promisify } from 'node:util';
import { ocupado } from './tarefas.ts';

const execFileAsync = promisify(execFile);
const RAIZ_REPO = path.resolve(import.meta.dirname, '../..');
const REPO_PADRAO = 'lucascriado/ambientesProtheus';
const CACHE_MS = 5 * 60 * 1000;

export interface CommitInfo {
  hash: string;
  data: string;
  autor: string;
  msg: string;
}

export interface EstadoAtualizacao {
  estado: 'atualizado' | 'desatualizado' | 'sem-git' | 'erro';
  verificadoEm: string;
  branch: string;
  repoUrl: string;
  local: CommitInfo | null;
  remoto: CommitInfo | null;
  atras: number;
  adiante: number;
  sujo: boolean;
  podeAtualizar: boolean;
  novos: CommitInfo[];
  aviso: string;
  erro: string;
}

/** Extrai "owner/repo" de URLs SSH ou HTTPS do GitHub. */
export function extraiGithubRepo(remoteUrl: string): string {
  const s = (remoteUrl || '').trim();
  const m = /github\.com[:/]([^/\s]+\/[^/\s]+?)(?:\.git)?\/?$/i.exec(s);
  return m ? m[1] : '';
}

export function urlWebRepo(remoteUrl: string): string {
  const gh = extraiGithubRepo(remoteUrl);
  if (gh) return `https://github.com/${gh}`;
  const s = (remoteUrl || '').trim();
  if (/^https?:\/\//i.test(s)) return s.replace(/\.git$/i, '');
  return `https://github.com/${REPO_PADRAO}`;
}

export function parseCommitsLog(saida: string): CommitInfo[] {
  return saida
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter(Boolean)
    .map((l) => {
      const [hash = '', data = '', autor = '', ...resto] = l.split('\x1f');
      return { hash, data, autor, msg: resto.join('\x1f') };
    })
    .filter((c) => !!c.hash);
}

export function precisaReiniciarArquivos(arquivos: string[]): boolean {
  return arquivos.some((a) => !a.replaceAll('\\', '/').startsWith('app/web/'));
}

async function rodaGit(args: string[], cwd: string, timeout = 15000): Promise<string> {
  const { stdout } = await execFileAsync('git', args, {
    cwd,
    timeout,
    windowsHide: true,
    env: { ...process.env, GIT_TERMINAL_PROMPT: '0', GCM_INTERACTIVE: 'never' },
  });
  return stdout.trim();
}

async function consultaGithub(repoSlug: string, branch: string): Promise<{ commit: CommitInfo; fullHash: string } | null> {
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), 8000);
  try {
    const r = await fetch(`https://api.github.com/repos/${repoSlug}/commits/${encodeURIComponent(branch)}`, {
      headers: { Accept: 'application/vnd.github+json', 'User-Agent': 'criador-ambientes-protheus' },
      signal: ctrl.signal,
    });
    if (!r.ok) return null;
    const j: any = await r.json();
    const fullHash = String(j.sha || '');
    if (!fullHash) return null;
    return {
      fullHash,
      commit: {
        hash: fullHash.slice(0, 7),
        data: String(j.commit?.committer?.date || j.commit?.author?.date || ''),
        autor: String(j.commit?.author?.name || j.author?.login || ''),
        msg: String(j.commit?.message || '').split(/\r?\n/)[0],
      },
    };
  } catch {
    return null;
  } finally {
    clearTimeout(timer);
  }
}

export function criaVerificadorAtualizacao(cwd = RAIZ_REPO) {
  let cache: { em: number; valor: EstadoAtualizacao } | null = null;

  async function verificar(forcar = false): Promise<EstadoAtualizacao> {
    if (!forcar && cache && Date.now() - cache.em < CACHE_MS) return cache.valor;
    const verificadoEm = new Date().toISOString();
    const temDotGit = existsSync(path.join(cwd, '.git'));

    if (!temDotGit) {
      const gh = await consultaGithub(REPO_PADRAO, 'main');
      const res: EstadoAtualizacao = {
        estado: 'sem-git',
        verificadoEm,
        branch: 'main',
        repoUrl: `https://github.com/${REPO_PADRAO}`,
        local: null,
        remoto: gh?.commit ?? null,
        atras: 0,
        adiante: 0,
        sujo: false,
        podeAtualizar: false,
        novos: [],
        aviso: 'Esta pasta não tem histórico Git (provavelmente foi baixada em .zip). Para atualizar automaticamente, clone o repositório com git clone ou baixe a versão mais recente no GitHub.',
        erro: gh ? '' : 'Não foi possível consultar o GitHub agora (verifique sua conexão).',
      };
      cache = { em: Date.now(), valor: res };
      return res;
    }

    let branch = 'main';
    let remoteUrl = '';
    let local: CommitInfo | null = null;
    let localFull = '';
    let sujo = false;
    try {
      const b = await rodaGit(['rev-parse', '--abbrev-ref', 'HEAD'], cwd, 5000);
      if (b && b !== 'HEAD') branch = b;
      localFull = await rodaGit(['rev-parse', 'HEAD'], cwd, 5000);
      local = parseCommitsLog(await rodaGit(['log', '-1', '--format=%h%x1f%cI%x1f%an%x1f%s'], cwd, 5000))[0] ?? null;
      remoteUrl = await rodaGit(['remote', 'get-url', 'origin'], cwd, 5000).catch(() => '');
      sujo = !!(await rodaGit(['status', '--porcelain'], cwd, 5000));
    } catch (e: any) {
      return {
        estado: 'erro',
        verificadoEm,
        branch,
        repoUrl: `https://github.com/${REPO_PADRAO}`,
        local,
        remoto: null,
        atras: 0,
        adiante: 0,
        sujo: false,
        podeAtualizar: false,
        novos: [],
        aviso: '',
        erro: e?.code === 'ENOENT' ? 'Git não encontrado nesta máquina.' : `Não foi possível ler o estado do Git: ${e?.message || e}`,
      };
    }

    const repoUrl = urlWebRepo(remoteUrl);
    const ghSlug = extraiGithubRepo(remoteUrl) || REPO_PADRAO;

    // Tenta atualizar as referências remotas pelo Git primeiro
    let fetchErro = '';
    try {
      await rodaGit(['fetch', '--quiet', 'origin', branch], cwd, 12000);
    } catch (e: any) {
      fetchErro = String(e?.stderr || e?.message || 'falha no git fetch').trim();
    }

    if (!fetchErro) {
      try {
        const ref = `origin/${branch}`;
        const atras = parseInt(await rodaGit(['rev-list', '--count', `HEAD..${ref}`], cwd, 5000), 10) || 0;
        const adiante = parseInt(await rodaGit(['rev-list', '--count', `${ref}..HEAD`], cwd, 5000), 10) || 0;
        const remoto = parseCommitsLog(await rodaGit(['log', '-1', '--format=%h%x1f%cI%x1f%an%x1f%s', ref], cwd, 5000))[0] ?? null;
        const novos = atras > 0
          ? parseCommitsLog(await rodaGit(['log', '--format=%h%x1f%cI%x1f%an%x1f%s', '-n', '15', `HEAD..${ref}`], cwd, 5000))
          : [];
        const aviso = atras > 0 && sujo
          ? 'Há alterações locais não salvas nesta pasta. Salve ou descarte suas alterações antes de atualizar.'
          : atras > 0 && adiante > 0
            ? `Sua branch tem ${adiante} commit(s) local(is) que não estão no origin/${branch}. Faça o pull manualmente pelo Git.`
            : '';
        const res: EstadoAtualizacao = {
          estado: atras > 0 ? 'desatualizado' : 'atualizado',
          verificadoEm,
          branch,
          repoUrl,
          local,
          remoto,
          atras,
          adiante,
          sujo,
          podeAtualizar: atras > 0 && !sujo && adiante === 0,
          novos,
          aviso,
          erro: '',
        };
        cache = { em: Date.now(), valor: res };
        return res;
      } catch (e: any) {
        fetchErro = String(e?.message || e);
      }
    }

    // Fallback: consulta o último commit via API pública do GitHub
    const gh = await consultaGithub(ghSlug, branch);
    if (gh) {
      const diferente = !!localFull && gh.fullHash.toLowerCase() !== localFull.toLowerCase();
      const res: EstadoAtualizacao = {
        estado: diferente ? 'desatualizado' : 'atualizado',
        verificadoEm,
        branch,
        repoUrl,
        local,
        remoto: gh.commit,
        atras: diferente ? 1 : 0,
        adiante: 0,
        sujo,
        podeAtualizar: false,
        novos: diferente ? [gh.commit] : [],
        aviso: diferente
          ? 'O Git local não conseguiu falar com o remoto (ex.: autenticação SSH/HTTPS), mas o GitHub já tem uma versão mais nova. Atualize com git pull ou baixe pelo GitHub.'
          : '',
        erro: '',
      };
      cache = { em: Date.now(), valor: res };
      return res;
    }

    return {
      estado: 'erro',
      verificadoEm,
      branch,
      repoUrl,
      local,
      remoto: null,
      atras: 0,
      adiante: 0,
      sujo,
      podeAtualizar: false,
      novos: [],
      aviso: '',
      erro: 'Não foi possível verificar atualizações agora (sem acesso ao Git remoto nem ao GitHub).',
    };
  }

  async function aplicar(): Promise<{ ok: true; antes: string; depois: string; arquivos: string[]; precisaReiniciar: boolean; mensagem: string }> {
    if (ocupado()) throw new Error('Espere terminar a tarefa em andamento antes de atualizar o app.');
    const st = await verificar(true);
    if (st.estado === 'sem-git') throw new Error('Esta pasta não usa Git. Baixe a nova versão pelo GitHub.');
    if (st.estado === 'erro') throw new Error(st.erro || 'Não foi possível consultar o repositório.');
    if (st.atras === 0) {
      return { ok: true, antes: st.local?.hash || '', depois: st.local?.hash || '', arquivos: [], precisaReiniciar: false, mensagem: 'O app já está na versão mais recente.' };
    }
    if (st.sujo) throw new Error('Há alterações locais nesta pasta. Salve ou reverta antes de atualizar.');
    if (st.adiante > 0) throw new Error('Há commits locais ainda não enviados. Atualize manualmente pelo Git.');
    if (!st.podeAtualizar) throw new Error(st.aviso || 'Não é possível aplicar o git pull automaticamente nesta pasta.');

    const antesFull = await rodaGit(['rev-parse', 'HEAD'], cwd, 5000);
    const antes = antesFull.slice(0, 7);
    await rodaGit(['pull', '--ff-only', 'origin', st.branch], cwd, 30000);
    const depoisFull = await rodaGit(['rev-parse', 'HEAD'], cwd, 5000);
    const depois = depoisFull.slice(0, 7);
    const diffOut = await rodaGit(['diff', '--name-only', `${antesFull}..${depoisFull}`], cwd, 5000).catch(() => '');
    const arquivos = diffOut ? diffOut.split(/\r?\n/).filter(Boolean) : [];
    const precisaReiniciar = precisaReiniciarArquivos(arquivos);
    cache = null;

    return {
      ok: true,
      antes,
      depois,
      arquivos,
      precisaReiniciar,
      mensagem: precisaReiniciar
        ? `Atualizado (${antes} → ${depois}). Feche e abra o CriadorAmbientes.bat novamente para aplicar as mudanças do servidor.`
        : `Atualizado (${antes} → ${depois}). Recarregue a página para usar a nova versão.`,
    };
  }

  return { verificar, aplicar };
}
