// Conversa com o motor em PowerShell (app/ponte.ps1). O protocolo está descrito lá.
import { spawn, type ChildProcess } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import type { Json } from './tipos.ts';

const PONTE = fileURLToPath(new URL('../ponte.ps1', import.meta.url));
const MARCA = '@@CA ';
const vivos = new Set<ChildProcess>();

function abre(papel: string, recebe: (msg: Json) => void, terminou: (motivo: string) => void): ChildProcess {
  const p = spawn('powershell.exe', ['-NoProfile', '-STA', '-ExecutionPolicy', 'Bypass', '-File', PONTE, '-Papel', papel], { windowsHide: true, stdio: ['pipe', 'pipe', 'pipe'] });
  vivos.add(p);
  let resto = '', erros = '', acabou = false;
  const fim = (motivo: string) => { if (acabou) return; acabou = true; vivos.delete(p); terminou(motivo); };
  p.stdout!.setEncoding('latin1').on('data', (d: string) => {
    const partes = (resto + d).split('\n'); resto = partes.pop()!;
    for (const l of partes) if (l.startsWith(MARCA)) recebe(JSON.parse(Buffer.from(l.slice(MARCA.length).trim(), 'base64').toString('utf8')));
  });
  p.stderr!.on('data', (d) => { erros = (erros + d).slice(-2000); });
  p.stdin!.on('error', () => {}); // o processo morreu; quem trata é o 'close'
  p.on('error', (e) => fim(`Nao consegui abrir o PowerShell: ${e.message}`));
  p.on('close', (c) => fim(`O motor em PowerShell parou (codigo ${c}). ${erros.trim()}`.trim()));
  return p;
}
const linha = (o: Json) => Buffer.from(JSON.stringify(o), 'utf8').toString('base64') + '\n';

/** Um PowerShell que fica no ar e atende um pedido por vez. Abre no primeiro uso e reabre se cair. */
class Fila {
  #p: ChildProcess | null = null;
  #n = 0;
  #esperando = new Map<number, { ok: (r: any) => void; falha: (e: Error) => void }>();

  prepara(): ChildProcess {
    if (this.#p) return this.#p;
    const p = abre('atender', (m) => {
      const q = this.#esperando.get(m.id); if (!q) return;
      this.#esperando.delete(m.id);
      if (m.erro !== undefined) q.falha(new Error(m.erro)); else q.ok(m.r);
    }, (motivo) => {
      if (this.#p === p) this.#p = null;
      const todos = [...this.#esperando.values()]; this.#esperando.clear();
      for (const q of todos) q.falha(new Error(motivo));
    });
    return (this.#p = p);
  }
  pede(op: string, b: Json): Promise<any> {
    const p = this.prepara(), id = ++this.#n;
    return new Promise((ok, falha) => { this.#esperando.set(id, { ok, falha }); p.stdin!.write(linha({ id, op, b })); });
  }
}

// Filas separadas para uma não segurar a outra: o ARTE depende da rede e a janela de escolher pasta
// espera a pessoa. Tudo o que grava o bases.json fica em 'bases', para não haver duas gravações juntas.
const filas = { bases: new Fila(), maquina: new Fila(), arte: new Fila(), janela: new Fila() };
export type NomeFila = keyof typeof filas;
export const pede = (fila: NomeFila, op: string, b: Json = {}): Promise<any> => filas[fila].pede(op, b);
export const prepara = (...nomes: NomeFila[]) => { for (const n of nomes) filas[n].prepara(); };

// Trabalho longo roda num processo só dele. Abrir o PowerShell pode levar segundos (antivírus), então fica
// sempre um já aberto, de reserva, esperando o próximo.
interface Reserva { p: ChildProcess; recebe: (m: Json) => void; terminou: (motivo: string) => void }
let reserva: Reserva | null = null;
export function preparaTarefa(): Reserva {
  if (reserva) return reserva;
  const r = { recebe: () => {}, terminou: () => { if (reserva === r) reserva = null; } } as unknown as Reserva;
  r.p = abre('tarefa', (m) => r.recebe(m), (motivo) => r.terminou(motivo));
  return (reserva = r);
}
/** `recebe` leva cada mensagem; `terminou` é chamado uma vez, quando o processo acaba. */
export function trabalho(tipo: 'job' | 'criar', pedido: Json, recebe: (m: Json) => void, terminou: (motivo: string) => void): void {
  const r = preparaTarefa(); reserva = null;
  r.recebe = recebe;
  r.terminou = (motivo) => { terminou(motivo); if (!encerrando) preparaTarefa(); };
  r.p.stdin!.end(linha({ ...pedido, tipo }));
}
let encerrando = false;
export function encerraTudo(): void { encerrando = true; for (const p of vivos) p.kill(); }
