import assert from 'node:assert/strict';
import { mkdtemp, rm, utimes, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { test } from 'node:test';
import { criaLeitorDeErros, deAnsi, raizesDoIni, resumeErro, secoesErro } from '../app/servidor/erros.ts';

const SEM_PILHA = `
THREAD ERROR ([28620], Fulano de O. Tal, MAQUINA-1)   23/12/2026 10:20:19

Alias does not exist: VSR
 on U_MEUFONTE(MEUFONTE.PRW) 23/12/2026 10:18:51 line : 15

[TOTVS build: 7.00.240223P-20261213]

[TOTVS Environment: R2510]

Publicas
  Public 1: CPAISLOC(C) :BRA

STACK U_MEUFONTE(MEUFONTE.PRW) 23/12/2026 10:18:51

  Local 1: CCHAINT(C) :12345678

STACK { | E | ERRORDIALOG( E ) }(APLIB240.PRW) 23/10/2026 17:35:19

  Param 1: E(O) : O

Files

`.replaceAll('\n', '\r\n');
const COM_PILHA = `
THREAD ERROR ([35292], Fulano, MAQUINA-1)   21/12/2026 14:15:29
Work area not in use on MSUNLOCK(APLIB060.PRW) 23/10/2026 17:35:19 line : 728

[TOTVS build: 7.00.240223P-20261213]
Called from FM_ABREOSV(VEIFUNB.PRW) 21/12/2026 13:51:13 line : 220
Called from U_MEUFONTE(MEUFONTE.PRW) 21/12/2026 14:01:42 line : 32

Publicas
`;

test('ANSI 1252, inclusive a faixa 0x80-0x9F', () => {
  assert.equal(deAnsi(Buffer.from([0x80, 0x93, 0x94, 0x85, 0x8b, 0x9f, 0xe7, 0x41, 0x81])), '€“”…‹ŸçA\x81');
});
test('mensagem e origem em linhas separadas', () => {
  const r = resumeErro(SEM_PILHA);
  assert.equal(r.mensagem, 'Alias does not exist: VSR');
  assert.equal(r.usuario, 'Fulano de O. Tal');
  assert.deepEqual([r.funcao, r.fonte, r.linha, r.pilha.length], ['U_MEUFONTE', 'MEUFONTE.PRW', 15, 1]);
});
test('pilha completa e primeira User Function', () => {
  const r = resumeErro(COM_PILHA);
  assert.equal(r.mensagem, 'Work area not in use');
  assert.deepEqual(r.pilha.map((p) => `${p.funcao}:${p.linha}`), ['MSUNLOCK:728', 'FM_ABREOSV:220', 'U_MEUFONTE:32']);
  assert.equal(r.meu?.linha, 32);
});
test('formato desconhecido ainda mostra a mensagem', () => {
  const r = resumeErro('THREAD ERROR ([1], a, b)   21/12/2026 14:15:29\r\nMensagem fora do padrao\r\n');
  assert.equal(r.mensagem, 'Mensagem fora do padrao');
  assert.equal(r.pilha.length, 0);
  assert.equal(resumeErro('').mensagem, '');
});
test('seções e ambiente', () => {
  const s = secoesErro(SEM_PILHA);
  assert.deepEqual(s.secoes.map((x) => x.tipo), ['publicas', 'funcao', 'interno', 'arquivos']);
  assert.equal(s.secoes[2].titulo, '{ | E | ERRORDIALOG( E ) }(APLIB240.PRW)');
  assert.deepEqual(s.ambiente[1], { k: 'Environment', v: 'R2510' });
});
test('linha longa é cortada com aviso', () => {
  assert.match(secoesErro('Publicas\n  Public 1: X(C) :' + 'A'.repeat(9000)).secoes[0].linhas[0], /\(\+\d+ caracteres\)$/);
});
test('RootPath só das seções com SourcePath', () => {
  const ini = '[R1]\r\nSourcePath=x\r\nRootPath=C:\\a\\\r\n[R2]\r\nsourcepath = y\r\nROOTPATH = ..\\dados\r\n;[R9]\r\n[Outra]\r\nRootPath=C:\\nao\r\n';
  assert.deepEqual(raizesDoIni(ini, 'C:\\base\\bin'), ['C:\\a', 'C:\\base\\dados']);
});
test('lista do mais novo para o mais antigo e só lê erro_*.log', async () => {
  const dir = await mkdtemp(path.join(tmpdir(), 'erros_'));
  try {
    await writeFile(path.join(dir, 'erro_1_1.log'), SEM_PILHA, 'latin1');
    await writeFile(path.join(dir, 'erro_2_2.log'), COM_PILHA, 'latin1');
    await writeFile(path.join(dir, 'outro.log'), 'x');
    const antes = new Date(Date.now() - 3600_000);
    await utimes(path.join(dir, 'erro_1_1.log'), antes, antes);
    const leitor = criaLeitorDeErros(async () => [{ base: 'T', pasta: dir }]);
    const l = await leitor.lista();
    assert.deepEqual(l.erros.map((e: any) => e.nome), ['erro_2_2.log', 'erro_1_1.log']);
    assert.equal((await leitor.le('T', 'erro_1_1.log')).mensagem, 'Alias does not exist: VSR');
    for (const n of ['..\\erro_1.log', 'appserver.ini', 'erro_1/../x.log']) await assert.rejects(leitor.le('T', n), /Arquivo invalido/);
    await assert.rejects(leitor.le('OUTRA', 'erro_1_1.log'), /nao existe mais/);
  } finally { await rm(dir, { recursive: true }); }
});
