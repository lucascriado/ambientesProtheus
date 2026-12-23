// Criador de Ambientes Protheus - servidor local. Aberto pelo CriadorAmbientes.bat (como administrador).
//   --fixo            "sempre ligado" (tarefa agendada): porta fixa 18150, sem botão de encerrar
//   --sem-navegador   não abre o navegador
import { spawn } from 'node:child_process';
import { randomBytes } from 'node:crypto';
import { writeFileSync } from 'node:fs';
import type { Server } from 'node:http';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { criaServidor } from './http.ts';
import { encerraTudo, pede, prepara, preparaTarefa } from './ponte.ts';
import { ocupado } from './tarefas.ts';

const PORTA_FIXA = 18150;
const fixo = process.argv.includes('--fixo');
const token = randomBytes(16).toString('hex');

const escuta = (s: Server, porta: number, host: string) => new Promise<void>((ok, falha) => {
  s.once('error', falha); s.listen({ port: porta, host, exclusive: true }, () => { s.off('error', falha); ok(); });
});
async function abre(porta: number): Promise<void> {
  const cria = () => criaServidor({ porta, token, fixo, aoSair: () => !fixo && !ocupado() });
  const v4 = cria();
  await escuta(v4, porta, '127.0.0.1');
  // "localhost" pode virar ::1 no navegador; máquina sem IPv6 segue só com o IPv4
  await escuta(cria(), porta, '::1').catch((e) => { if (e.code === 'EADDRINUSE') { v4.close(); throw e; } });
}
async function abreEmPortaLivre(): Promise<number> {
  if (fixo) { await abre(PORTA_FIXA); return PORTA_FIXA; }
  for (let p = PORTA_FIXA + 1; p <= PORTA_FIXA + 200; p++) {
    try { await abre(p); return p; } catch (e: any) { if (e.code !== 'EADDRINUSE' && e.code !== 'EACCES') throw e; }
  }
  throw new Error('Nenhuma porta livre para o app.');
}

process.on('exit', encerraTudo);
for (const s of ['SIGINT', 'SIGTERM', 'SIGHUP'] as const) process.on(s, () => process.exit(0)); // SIGHUP = janela fechada

process.title = 'Criador de Ambientes Protheus';
try {
  const porta = await abreEmPortaLivre();
  const url = `http://localhost:${porta}/?t=${token}`;
  writeFileSync(path.join(process.env.TEMP || tmpdir(), 'criador_ambientes_url.txt'), url);
  console.log(`\n  Criador de Ambientes Protheus\n  Aberto no navegador: ${url}\n  Mantenha esta janela aberta enquanto usa o app. Feche-a para encerrar.\n`);
  prepara('bases', 'maquina');
  pede('bases', 'eco').then(preparaTarefa, () => {}); // só depois, para não disputar com a primeira tela
  if (!process.argv.includes('--sem-navegador')) {
    spawn('rundll32.exe', ['url.dll,FileProtocolHandler', url], { stdio: 'ignore' }).on('error', () => console.error('Abra o endereco acima no navegador.'));
  }
} catch (e: any) {
  console.error(e.code === 'EADDRINUSE' ? `A porta ${PORTA_FIXA} ja esta em uso.` : `ERRO: ${e.message}`);
  process.exit(1);
}
