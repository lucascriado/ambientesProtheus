// Testes da verificação e aplicação de atualizações do app (sem tocar na rede).
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { test } from 'node:test';
import { criaVerificadorAtualizacao, extraiGithubRepo, parseCommitsLog, precisaReiniciarArquivos, urlWebRepo } from '../app/servidor/atualizacao.ts';

const git = (args: string[], cwd: string) => execFileSync('git', args, { cwd, stdio: 'pipe' }).toString('utf8').trim();

test('extraiGithubRepo e urlWebRepo normalizam SSH e HTTPS', () => {
  assert.equal(extraiGithubRepo('git@github.com:lucascriado/ambientesProtheus.git'), 'lucascriado/ambientesProtheus');
  assert.equal(extraiGithubRepo('https://github.com/lucascriado/ambientesProtheus.git'), 'lucascriado/ambientesProtheus');
  assert.equal(extraiGithubRepo('https://github.com/lucascriado/ambientesProtheus/'), 'lucascriado/ambientesProtheus');
  assert.equal(urlWebRepo('git@github.com:lucascriado/ambientesProtheus.git'), 'https://github.com/lucascriado/ambientesProtheus');
});

test('parseCommitsLog lê commits separados por 0x1f', () => {
  const cs = parseCommitsLog('abc1234\x1f2026-12-23T10:00:00-03:00\x1fLucas\x1ffeat: teste\n');
  assert.deepEqual(cs, [{ hash: 'abc1234', data: '2026-12-23T10:00:00-03:00', autor: 'Lucas', msg: 'feat: teste' }]);
});

test('precisaReiniciarArquivos distingue tela (app/web) de servidor', () => {
  assert.equal(precisaReiniciarArquivos(['app/web/estilo.css', 'app/web/bases.ts']), false);
  assert.equal(precisaReiniciarArquivos(['app/web/estilo.css', 'app/servidor/rotas.ts']), true);
  assert.equal(precisaReiniciarArquivos(['app/bases.ps1']), true);
});

test('verificador detecta commits atrás, bloqueia árvore suja e aplica pull ff-only', async () => {
  const base = await mkdtemp(path.join(tmpdir(), 'upd_'));
  const remoto = path.join(base, 'remoto.git');
  const dev = path.join(base, 'dev');
  const clone = path.join(base, 'clone');
  try {
    git(['init', '--bare', '-b', 'main', remoto], base);
    git(['clone', remoto, dev], base);
    git(['config', 'user.email', 't@t.com'], dev);
    git(['config', 'user.name', 'Teste'], dev);
    await writeFile(path.join(dev, 'app_web_a.txt'), 'v1');
    git(['add', '.'], dev);
    git(['commit', '-m', 'versao 1'], dev);
    git(['push', '-u', 'origin', 'main'], dev);

    git(['clone', remoto, clone], base);
    const v = criaVerificadorAtualizacao(clone);
    const st1 = await v.verificar(true);
    assert.equal(st1.estado, 'atualizado');
    assert.equal(st1.atras, 0);

    // Publica um novo commit no remoto (somente em app/web/)
    await writeFile(path.join(dev, 'README.md'), 'v2');
    git(['add', '.'], dev);
    git(['commit', '-m', 'melhoria nova'], dev);
    git(['push', 'origin', 'main'], dev);

    const st2 = await v.verificar(true);
    assert.equal(st2.estado, 'desatualizado');
    assert.equal(st2.atras, 1);
    assert.equal(st2.podeAtualizar, true);
    assert.equal(st2.novos[0].msg, 'melhoria nova');

    // Alteração local bloqueia atualização automática
    await writeFile(path.join(clone, 'sujo.txt'), 'rascunho');
    const stSujo = await v.verificar(true);
    assert.equal(stSujo.sujo, true);
    assert.equal(stSujo.podeAtualizar, false);
    await assert.rejects(v.aplicar(), /alterações locais/);
    await rm(path.join(clone, 'sujo.txt'));

    // Limpo: aplica pull --ff-only com sucesso
    const ap = await v.aplicar();
    assert.equal(ap.ok, true);
    assert.notEqual(ap.antes, ap.depois);
    assert.equal(ap.precisaReiniciar, true);
    assert.equal((await v.verificar(true)).estado, 'atualizado');
  } finally {
    await rm(base, { recursive: true, force: true });
  }
});
