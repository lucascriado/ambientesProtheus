// Andamento da ação em curso numa base (log no topo da aba).
import { $, api, esc } from './comum.ts';
import { E } from './estado.ts';
import { carregaBases } from './bases.ts';

let jobTimer: ReturnType<typeof setInterval> | null = null;

export function mostraJob() {
  $('#jobCard').classList.remove('escondido');
  if (!jobTimer) jobTimer = setInterval(pollJob, 1000);
  pollJob();
}
async function pollJob() {
  try {
    const r = await api(`/api/bases/log?desde=${E.jobDesde}`);
    if (E.jobDesde > r.total) { E.jobDesde = 0; $('#jobLog').innerHTML = ''; return; }
    const el = $('#jobLog');
    for (const l of r.linhas) {
      const k = /^ERRO/.test(l.l) ? 'e' : /^AVISO/.test(l.l) ? 'w' : /^(<<<|>>>)/.test(l.l) ? 'h' : '';
      el.insertAdjacentHTML('beforeend', `<span class="t">${l.t}</span> <span class="${k}">${esc(l.l)}</span>\n`);
    }
    E.jobDesde = r.total; if (r.linhas.length) el.scrollTop = el.scrollHeight;
    $('#jobTitulo').textContent = `${r.titulo}: ${r.id}${r.rodando ? '' : r.sucesso ? ' · concluído' : ' · falhou'}`;
    const card = $('#jobCard'); card.classList.toggle('executando', r.rodando); card.classList.toggle('ok', !r.rodando && r.sucesso); card.classList.toggle('erro', !r.rodando && !r.sucesso);
    $('#btnFecharJob').disabled = r.rodando;
    if (!r.rodando) { clearInterval(jobTimer!); jobTimer = null; E.jobVisto = r.id + r.titulo; if (E.jobAtivo && E.jobAtivo.rodando) { E.jobAtivo.rodando = false; carregaBases(); } }
  } catch {}
}
$('#btnFecharJob').onclick = () => { $('#jobCard').classList.add('escondido'); };
