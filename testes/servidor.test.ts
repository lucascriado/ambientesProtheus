// Ponte com o PowerShell e proteções do servidor HTTP. Não altera nada na máquina.
import assert from 'node:assert/strict';
import http from 'node:http';
import type { AddressInfo } from 'node:net';
import { after, test } from 'node:test';
import { criaServidor } from '../app/servidor/http.ts';
import { encerraTudo, pede } from '../app/servidor/ponte.ts';
import { ETAPAS, iniciaCriacao, iniciaJob, logJob, ocupado, progresso } from '../app/servidor/tarefas.ts';
import { readFileSync } from 'node:fs';

after(encerraTudo);

test('ponte: acentos, aspas e quebras de linha vão e voltam iguais', async () => {
  const texto = 'ação "x" \\ €\r\nlinha 2 – 日本';
  assert.equal((await pede('maquina', 'eco', { texto })).texto, texto);
});
test('ponte: erro do motor vira exceção e a fila continua', async () => {
  await assert.rejects(pede('maquina', 'nao-existe'), /Operacao invalida/);
  const r = await Promise.all([1, 2, 3].map((n) => pede('maquina', 'eco', { texto: String(n) })));
  assert.deepEqual(r.map((x) => x.texto), ['1', '2', '3']);
});
test('tarefa: base inexistente termina com erro no log e libera a fila', async () => {
  assert.throws(() => iniciaJob('X', 'acao-errada', '', ''), /Acao invalida/);
  iniciaJob('BASE_QUE_NAO_EXISTE', 'reiniciar', '', '');
  assert.throws(() => iniciaJob('Y', 'reiniciar', '', ''), /em andamento/);
  while (ocupado()) await new Promise((ok) => setTimeout(ok, 50));
  const l = logJob(0);
  assert.deepEqual([l.fim, l.sucesso], [true, false]);
  assert.match(l.linhas.at(-1)!.l, /^ERRO: Base BASE_QUE_NAO_EXISTE nao encontrada/);
});
test('criação: erro na primeira etapa pula as outras e aparece no log', async () => {
  // release inexistente: para no download, antes de criar qualquer coisa
  iniciaCriacao({ nome: 'TESTE', raiz: 'C:\\pasta_que_nao_existe', bin: { origem: 'arte', release: '9999' }, banco: { tipo: 'MSSQL' }, ambientes: [{ nome: 'TESTE' }], opcoes: {}, portas: {} });
  assert.throws(() => iniciaJob('X', 'reiniciar', '', ''), /criacao de ambiente/);
  while (ocupado()) await new Promise((ok) => setTimeout(ok, 50));
  const p = progresso(0);
  assert.deepEqual([p.fim, p.sucesso, p.etapas.length], [true, false, ETAPAS.length]);
  assert.deepEqual([...new Set(p.etapas.map((e) => e.estado))], ['erro', 'pulado']);
  assert.ok(p.linhas.some((l) => l.k === 'e' && l.l.includes('9999')));
});
test('etapas da tela são as mesmas do motor', () => {
  const motor = readFileSync(new URL('../app/motor.ps1', import.meta.url), 'utf8');
  assert.deepEqual([...motor.matchAll(/^\s*Rodar '(\w+)'/gm)].map((m) => m[1]), ETAPAS.map(([id]) => id));
});

test('http: Host, token, rota e arquivos', async () => {
  const provisorio = http.createServer().listen(0, '127.0.0.1');
  await new Promise((ok) => provisorio.once('listening', ok));
  const porta = (provisorio.address() as AddressInfo).port;
  await new Promise((ok) => provisorio.close(ok));
  const s = criaServidor({ porta, token: 'abc', fixo: false, aoSair: () => false }).listen(porta, '127.0.0.1');
  await new Promise((ok) => s.once('listening', ok));
  const chama = (caminho: string, headers: Record<string, string> = {}) => new Promise<{ codigo: number; tipo: string; corpo: string }>((ok, falha) => {
    http.get({ host: '127.0.0.1', port: porta, path: caminho, headers, agent: false }, (r) => {
      let corpo = ''; r.setEncoding('utf8').on('data', (d) => (corpo += d)).on('end', () => ok({ codigo: r.statusCode!, tipo: r.headers['content-type'] ?? '', corpo }));
    }).on('error', falha);
  });
  try {
    assert.equal((await chama('/', { Host: 'site-malicioso.com' })).codigo, 403);
    assert.equal((await chama('/api/progresso')).codigo, 403);
    assert.equal((await chama('/api/progresso', { 'X-Token': 'errado' })).codigo, 403);
    assert.equal((await chama('/api/progresso', { 'X-Token': 'abc' })).codigo, 200);
    assert.equal((await chama('/api/toString', { 'X-Token': 'abc' })).codigo, 404);
    assert.equal((await chama('/web/../servidor/http.ts')).codigo, 403);
    assert.equal((await chama('/web/%2e%2e/servidor/http.ts')).codigo, 403);
    assert.equal((await chama('/web/tsconfig.json')).codigo, 403);
    const js = await chama('/web/estado.ts');
    assert.match(js.tipo, /^text\/javascript/);
    assert.doesNotMatch(js.corpo, /interface Base/);
    assert.match((await chama('/')).corpo, /<meta name="token" content="abc">/);
  } finally { s.close(); }
});
