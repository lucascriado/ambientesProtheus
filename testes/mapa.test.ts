// Confere se .specs ainda bate com o código: rotas do mapa e funções citadas.
import assert from 'node:assert/strict';
import { readdirSync, readFileSync } from 'node:fs';
import { test } from 'node:test';
import { ROTAS } from '../app/servidor/rotas.ts';

const raiz = new URL('../', import.meta.url);
const le = (p: string) => readFileSync(new URL(p, raiz), 'utf8');

test('toda rota está no mapa e vice-versa', () => {
  const noMapa = [...le('.specs/mapa.md').matchAll(/^\| `(\/api\/[\w/-]+)`/gm)].map((m) => m[1]);
  assert.deepEqual(noMapa.sort(), [...Object.keys(ROTAS), '/api/sair'].sort());
});
test('toda operação pedida pelas rotas existe no ponte.ps1', () => {
  const ponte = le('app/ponte.ps1');
  const pedidas = ['rotas', 'erros', 'principal'].flatMap((f) => [...le(`app/servidor/${f}.ts`).matchAll(/(?:motor|pede)\('\w+', '([\w/-]+)'/g)].map((m) => m[1]));
  assert.ok(pedidas.length > 20);
  for (const op of pedidas) assert.ok(ponte.includes(`\n    '${op}' {`), `falta a operação ${op}`);
});
test('funções citadas nas specs existem', () => {
  const ps = readdirSync(new URL('app/', raiz)).filter((n) => n.endsWith('.ps1')).map((n) => le(`app/${n}`)).join('\n');
  const existem = new Set([...ps.matchAll(/^\s*function ([\w-]+)/gm)].map((m) => m[1]));
  const specs = readdirSync(new URL('.specs/', raiz), { recursive: true }).map(String).filter((n) => n.endsWith('.md'));
  const citadas = specs.flatMap((n) => [...le(`.specs/${n.replaceAll('\\', '/')}`).matchAll(/`([A-Z][A-Za-z0-9]*-[A-Z][A-Za-z0-9-]*)`/g)].map((m) => m[1])).filter((n) => n !== 'ConvertFrom-Json');
  assert.ok(citadas.length > 20);
  assert.deepEqual(citadas.filter((n) => !existem.has(n)), []);
});
