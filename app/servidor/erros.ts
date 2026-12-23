// Aba Erros: lê os erro_*.log que o Protheus grava em <RootPath>\fw_error_log. Somente leitura.
// Formato do log e regras: .specs/001-visualizador-de-erros/spec.md
import { open, readFile, readdir, stat } from 'node:fs/promises';
import { existsSync } from 'node:fs';
import path from 'node:path';
import { pede } from './ponte.ts';
import type { BaseResumo, PontoPilha, ResumoErro, Secao } from './tipos.ts';

const MAX_LISTA = 200;        // só os mais recentes entram na lista
const MAX_LINHA = 4000;       // linha maior que isso (ex.: CARQTAB) é cortada, com aviso no fim
const MAX_CABECALHO = 16384;  // bytes lidos por arquivo para montar a lista
const VALIDADE_PASTAS = 30_000;

// Windows-1252 à mão: o TextDecoder do Node (visto na 24.8) devolve 0x80-0x9F como latin1 e perde “ ” … € etc.
const ALTOS = '€\x81‚ƒ„…†‡ˆ‰Š‹Œ\x8dŽ\x8f\x90‘’“”•–—˜™š›œ\x9džŸ';
export const deAnsi = (by: Buffer): string => by.toString('latin1').replace(/[\x80-\x9f]/g, (c) => ALTOS[c.charCodeAt(0) - 0x80]);
const DATA = String.raw`\d\d/\d\d/\d{4} \d\d:\d\d:\d\d`;
// FUNCAO(FONTE.PRW) data hora   |   { | E | BLOCO( E ) }(FONTE.PRW) data hora
const LOCAL = String.raw`(?<func>\{[^\r\n]*?\}|[\w:.]+)\((?<fonte>[^()\r\n]+)\)\s+(?<comp>${DATA})`;
const RE_THREAD = new RegExp(String.raw`THREAD ERROR \(\[(\d+)\],\s*(.*?),\s*([^,\r\n]*?)\)\s+(${DATA})`);
const RE_ORIGEM = new RegExp(String.raw`^(?<msg>[^]*?)\s+on\s+${LOCAL}\s+line\s*:\s*(?<linha>\d+)`);
const RE_CHAMADA = new RegExp(String.raw`^Called from ${LOCAL}\s+line\s*:\s*(?<linha>\d+)`, 'gm');
const RE_STACK = new RegExp(`^STACK ${LOCAL}`);

const ponto = (g: Record<string, string>): PontoPilha => ({ funcao: g.func, fonte: g.fonte, compilado: g.comp, linha: +g.linha });

/** Cabeçalho: quem, quando, mensagem, onde e a pilha de chamadas (do erro para fora). */
export function resumeErro(txt: string): ResumoErro {
  const r: ResumoErro = { mensagem: '', thread: '', usuario: '', maquina: '', quando: '', funcao: '', fonte: '', linha: 0, compilado: '', pilha: [], meu: null };
  let cab = txt.split(/^(?:Publicas|STACK )/m, 1)[0];
  const t = RE_THREAD.exec(cab);
  if (t) { [, r.thread, r.usuario, r.maquina, r.quando] = t; cab = cab.slice(t.index + t[0].length); }
  let msg = cab.split(/^(?:\[TOTVS |Called from )/m, 1)[0];
  const o = RE_ORIGEM.exec(msg);
  if (o) { const p = ponto(o.groups!); Object.assign(r, p); r.pilha.push(p); msg = o.groups!.msg; }
  r.mensagem = msg.trim();
  for (const c of cab.matchAll(RE_CHAMADA)) r.pilha.push(ponto(c.groups!));
  r.meu = r.pilha.find((p) => /^U_/i.test(p.funcao)) ?? null;
  return r;
}

/** Corpo: ambiente (chave/valor) e as seções Publicas, STACK <função> e Files. */
export function secoesErro(txt: string): { ambiente: { k: string; v: string }[]; secoes: Secao[] } {
  const ambiente: { k: string; v: string }[] = [], secoes: Secao[] = [];
  let atual: Secao | null = null;
  for (const l of txt.split(/\r?\n/)) {
    const s = RE_STACK.exec(l);
    let novo: Secao | null = null;
    if (/^Publicas\s*$/.test(l)) novo = { tipo: 'publicas', titulo: 'Publicas', linhas: [] };
    else if (/^Files\s*$/.test(l)) novo = { tipo: 'arquivos', titulo: 'Files', linhas: [] };
    // ERRORDIALOG/ERRORDLG são da própria janela de erro, não do programa que falhou
    else if (s) novo = { tipo: /ERRORDIALOG|ERRORDLG/i.test(s.groups!.func) ? 'interno' : 'funcao', titulo: `${s.groups!.func}(${s.groups!.fonte})`, linhas: [] };
    if (novo) { secoes.push(novo); atual = novo; continue; }
    if (!atual) {
      const a = /^\[TOTVS (.+?):\s*(.*)\]\s*$/.exec(l);
      if (a) ambiente.push({ k: a[1], v: a[2] });
      continue;
    }
    const x = l.trimEnd();
    if (x) atual.linhas.push(x.length > MAX_LINHA ? `${x.slice(0, MAX_LINHA)} ... (+${x.length - MAX_LINHA} caracteres)` : x);
  }
  return { ambiente, secoes };
}

/** RootPath de cada ambiente (seção com SourcePath) de um appserver.ini. */
export function raizesDoIni(txt: string, dir: string): string[] {
  const secoes = new Map<string, Map<string, string>>(); let atual = '';
  for (const linha of txt.split(/\r?\n/)) {
    const t = linha.trim(), s = /^\[(.+)\]$/.exec(t);
    if (s) { atual = s[1].toLowerCase(); if (!secoes.has(atual)) secoes.set(atual, new Map()); continue; }
    const m = /^([^;=][^=]*?)\s*=\s*(.*)$/.exec(t);
    if (atual && m) secoes.get(atual)!.set(m[1].toLowerCase(), m[2].trim());
  }
  return [...secoes.values()].filter((s) => s.has('sourcepath') && s.get('rootpath')).map((s) => path.resolve(dir, s.get('rootpath')!));
}

export interface PastaErros { base: string; pasta: string }
async function descobrePastas(): Promise<PastaErros[]> {
  const { bases } = await pede('bases', 'bases/lista') as { bases: BaseResumo[] };
  const lista: PastaErros[] = [], vistas = new Set<string>();
  for (const b of bases) {
    for (const raiz of raizesDoIni(deAnsi(await readFile(b.ini)), b.dir)) {
      const pasta = path.join(raiz, 'fw_error_log');
      if (!vistas.has(pasta.toLowerCase())) { vistas.add(pasta.toLowerCase()); lista.push({ base: b.id, pasta }); }
    }
  }
  return lista;
}

async function leInicio(arq: string): Promise<string> {
  const f = await open(arq, 'r');
  try { const { buffer, bytesRead } = await f.read(Buffer.alloc(MAX_CABECALHO), 0, MAX_CABECALHO, 0); return deAnsi(buffer.subarray(0, bytesRead)); }
  finally { await f.close(); }
}
const p2 = (n: number) => String(n).padStart(2, '0');
const local = (d: Date) => `${d.getFullYear()}-${p2(d.getMonth() + 1)}-${p2(d.getDate())}T${p2(d.getHours())}:${p2(d.getMinutes())}:${p2(d.getSeconds())}`;

/** `buscaPastas` só muda nos testes. */
export function criaLeitorDeErros(buscaPastas: () => Promise<PastaErros[]> = descobrePastas) {
  let pastas: PastaErros[] | null = null, em = 0, cache = new Map<string, object>();
  const obtemPastas = async (reler = false) => {
    if (reler || !pastas || Date.now() - em > VALIDADE_PASTAS) { pastas = await buscaPastas(); em = Date.now(); }
    return pastas;
  };

  async function lista(reler = false) {
    const ps = await obtemPastas(reler);
    const arqs: { base: string; nome: string; arq: string; bytes: number; mudou: Date }[] = [];
    for (const p of ps) {
      if (!existsSync(p.pasta)) continue;
      for (const nome of await readdir(p.pasta)) {
        if (!/^erro_.*\.log$/i.test(nome)) continue;
        const arq = path.join(p.pasta, nome), s = await stat(arq).catch(() => null); // pode ter sido apagado agora
        if (s) arqs.push({ base: p.base, nome, arq, bytes: s.size, mudou: s.mtime });
      }
    }
    arqs.sort((a, b) => +b.mudou - +a.mudou);
    const novo = new Map<string, object>();
    for (const a of arqs.slice(0, MAX_LISTA)) {
      const chave = `${a.arq}|${a.bytes}|${+a.mudou}`;
      let item = cache.get(chave);
      if (!item) {
        const r = await leInicio(a.arq).then(resumeErro, (e) => ({ ...resumeErro(''), mensagem: `Nao consegui ler: ${e.message}` }));
        item = { base: a.base, nome: a.nome, bytes: a.bytes, data: local(a.mudou), mensagem: r.mensagem, funcao: r.funcao, fonte: r.fonte, linha: r.linha, meu: r.meu };
      }
      novo.set(chave, item);
    }
    cache = novo;
    return { total: arqs.length, erros: [...novo.values()], pastas: ps.map((p) => ({ ...p, existe: existsSync(p.pasta) })) };
  }

  // só abre erro_*.log de dentro das pastas das bases: o nome vem do navegador
  async function le(base: string, nome: string) {
    if (!/^erro_[\w-]+\.log$/i.test(nome)) throw new Error(`Arquivo invalido: ${nome}`);
    for (const p of await obtemPastas()) {
      const caminho = path.join(p.pasta, nome);
      if (p.base !== base || !existsSync(caminho)) continue;
      const by = await readFile(caminho), txt = deAnsi(by);
      return { ...resumeErro(txt), base, nome, caminho, pasta: p.pasta, bytes: by.length, ...secoesErro(txt) };
    }
    throw new Error(`O arquivo ${nome} nao existe mais na base ${base}.`);
  }
  return { lista, le };
}
