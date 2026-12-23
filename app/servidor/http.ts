// Servidor HTTP só para esta máquina: confere o Host, exige o token nas rotas /api e entrega a página.
import { createServer, type IncomingMessage, type ServerResponse } from 'node:http';
import { readdirSync } from 'node:fs';
import { readFile } from 'node:fs/promises';
import { stripTypeScriptTypes } from 'node:module';
import { ROTAS } from './rotas.ts';
import { ErroHttp, type Json } from './tipos.ts';

const WEB = new URL('../web/', import.meta.url);
const MAX_CORPO = 20 * 1024 * 1024;
export interface Opcoes { porta: number; token: string; fixo: boolean; aoSair: () => boolean }

function envia(r: ServerResponse, codigo: number, tipo: string, corpo: string | Buffer): void {
  r.writeHead(codigo, { 'Content-Type': tipo, 'Cache-Control': 'no-store', 'Content-Length': Buffer.byteLength(corpo) }).end(corpo);
}
const enviaJson = (r: ServerResponse, codigo: number, obj: unknown) => envia(r, codigo, 'application/json; charset=utf-8', JSON.stringify(obj));

async function leCorpo(req: IncomingMessage): Promise<Json> {
  const partes: Buffer[] = []; let n = 0;
  for await (const p of req) { n += p.length; if (n > MAX_CORPO) throw new ErroHttp(413, 'Pedido grande demais.'); partes.push(p); }
  const t = Buffer.concat(partes).toString('utf8');
  return t ? JSON.parse(t) ?? {} : {};
}

// O navegador recebe os .ts da tela já sem os tipos; não há etapa de build.
async function arquivoWeb(nome: string): Promise<[string, string]> {
  const txt = await readFile(new URL(nome, WEB), 'utf8');
  return nome.endsWith('.css') ? ['text/css; charset=utf-8', txt] : ['text/javascript; charset=utf-8', stripTypeScriptTypes(txt)];
}

export function criaServidor(o: Opcoes) {
  const hosts = [`localhost:${o.porta}`, `127.0.0.1:${o.porta}`];
  const arquivos = new Set(readdirSync(WEB).filter((n) => /\.(ts|css)$/.test(n))); // lista fechada

  async function atende(req: IncomingMessage, r: ServerResponse): Promise<void> {
    if (!hosts.includes((req.headers.host ?? '').toLowerCase())) return envia(r, 403, 'text/plain', 'Host nao permitido');
    const url = new URL(req.url ?? '/', `http://localhost:${o.porta}`), rota = url.pathname;
    if (rota === '/' || rota === '/index.html') {
      // o token vai dentro da página: outro site não consegue ler a resposta, e o Host já foi validado
      const html = (await readFile(new URL('index.html', WEB), 'utf8')).replace('<head>', `<head>\n<meta name="token" content="${o.token}"><meta name="fixo" content="${o.fixo ? 1 : 0}">`);
      return envia(r, 200, 'text/html; charset=utf-8', html);
    }
    // sem token: a tag <script> não manda cabeçalho
    if (rota.startsWith('/web/') && arquivos.has(rota.slice(5))) return envia(r, 200, ...(await arquivoWeb(rota.slice(5))));
    if (req.headers['x-token'] !== o.token) return enviaJson(r, 403, { erro: 'Token invalido. Abra o app pelo CriadorAmbientes.bat.' });
    if (rota === '/api/sair') { enviaJson(r, 200, { ok: true }); if (o.aoSair()) r.on('close', () => process.exit(0)); return; }
    if (!Object.hasOwn(ROTAS, rota)) return enviaJson(r, 404, { erro: 'Rota nao encontrada.' });
    enviaJson(r, 200, await ROTAS[rota](await leCorpo(req), url.searchParams));
  }

  return createServer((req, r) => {
    atende(req, r).catch((e: unknown) => {
      const erro = e instanceof Error ? e : new Error(String(e));
      if (!(erro instanceof ErroHttp)) console.error(`ERRO: ${req.url}: ${erro.message}`);
      if (r.headersSent) return void r.destroy();
      enviaJson(r, erro instanceof ErroHttp ? erro.codigo : 500, { erro: erro.message, ...(erro instanceof ErroHttp ? erro.extra : {}) });
    });
  });
}
