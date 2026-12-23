// Abrir o WebApp: programas, parâmetros iniciais, web-agent e navegador. Também recolhe os grupos de release.
import { $, $$, api, arr, esc, store, toast } from './comum.ts';
import { E, type Base } from './estado.ts';
import { ambDe, ambEscolhido, carregaBases, gruposHtml, PROGRAMAS } from './bases.ts';

// ---------------------------------------------------------------- abrir programa (link direto ou web-agent launch)
export const progTxt: Record<string, string> = {};
export const progsRecentes = () => { try { const a = JSON.parse(store.get('progsRecentes', '[]')); return Array.isArray(a) ? a.slice(0, 8) : []; } catch { return []; } };
const lembraProg = (p) => { const a = [p, ...progsRecentes().filter((x) => x.toUpperCase() !== p.toUpperCase())].slice(0, 8); store.set('progsRecentes', JSON.stringify(a)); };
$('#grade').addEventListener('input', (e) => { const i = e.target.closest('[data-proglivre]'); if (i) progTxt[i.closest('.base').dataset.id] = i.value; });
$('#grade').addEventListener('keydown', (e) => {
  const i = e.target.closest('[data-proglivre]'); if (!i || e.key !== 'Enter') return;
  e.preventDefault(); const b = E.bases.find((x) => x.id === i.closest('.base').dataset.id); if (b) abrirPrograma(b, i.value, true);
});
export async function abrirPrograma(b: Base, prog: string, livre: boolean) {
  prog = String(prog || '').trim().replace(/\(\s*\)\s*;?$/, '').toUpperCase();
  if (!/^[A-Z0-9_.]{1,120}$/.test(prog)) return toast('Digite o nome do programa ou da função (letras, números, _ e .). Ex.: U_MEUPROG', 'err');
  const wa = waEscolhido();
  const url = urlWebApp(b, prog, ambDe(b), !wa);
  if (livre) { lembraProg(prog); progTxt[b.id] = ''; (document.activeElement as HTMLElement | null)?.blur(); }
  if (!wa) window.open(url, '_blank');
  else {
    try { await api('/api/webagent/abrir', { exe: wa.exe, url, browser: $('#abrirNav').value }); toast(`Abrindo ${prog} pelo web-agent ${wa.versao}… (a primeira abertura pode demorar alguns segundos)`); }
    catch (x) { toast(x.message, 'err'); }
  }
  if (livre) carregaBases();
}

// ---------------------------------------------------------------- releases recolhiveis
export const relFechada = (r) => store.get('relFechada:' + (r || '-'), '') === '1';
export function alternaRel(g: HTMLElement | null, fechar?: boolean) {
  if (!g) return;
  const f = fechar === undefined ? !g.classList.contains('fechado') : fechar;
  g.classList.toggle('fechado', f); store.set('relFechada:' + (g.dataset.rel || '-'), f ? '1' : '');
  const h = g.querySelector('header')!; h.title = `Clique para ${f ? 'mostrar' : 'recolher'} as bases`; h.querySelector('.rel-acao')!.textContent = f ? 'mostrar' : 'recolher';
}
$('#btnExpTudo').onclick = () => $$('#grade .grupo-rel').forEach((g) => alternaRel(g, false));
$('#btnRecTudo').onclick = () => $$('#grade .grupo-rel').forEach((g) => alternaRel(g, true));

// ---------------------------------------------------------------- parametros iniciais do WebApp (P, E e agent-port na URL)
// O WebApp aceita na URL: P (programa), E (ambiente), agent-port (= tick "web-agent local" da engrenagem; ele grava a porta no navegador).
export const agentePorta = () => { if (store.get('waLocal', '') !== '1') return 0; const n = parseInt(store.get('waPorta', '21021'), 10); return n > 0 && n < 65536 ? n : 0; };
function urlWebApp(b: Base, prog: string, amb: string, comAgente: boolean): string {
  let u = `http://localhost:${b.tcp}/webapp/?P=${encodeURIComponent(prog)}&E=${encodeURIComponent(amb)}`;
  const ap = comAgente ? agentePorta() : 0;
  if (ap) u += `&agent-port=${ap}`;
  return u;
}
let wpBase: Base | null = null;
function wpAtualiza() {
  const on = $('#wp_agente').checked;
  $('#wp_linhaPorta').classList.toggle('off', !on); $('#wp_porta').disabled = !on;
  const wa = waEscolhido();
  const aberto = webagents.some((w) => w.rodando);
  $('#wp_waEstado').textContent = aberto ? 'web-agent aberto nesta máquina' : 'nenhum web-agent aberto agora';
  $('#wp_nota').textContent = wa ? `Abrindo pelo web-agent ${wa.versao} (barra lateral), o próprio launch informa a porta ao WebApp; esta opção vale para o modo "Navegador (link direto)".`
    : 'Desmarcando aqui, o app para de mandar a porta, mas o WebApp lembra a última usada: para desligar de vez, desmarque também na engrenagem do próprio WebApp.';
  if (!wpBase) return;
  const prog = ($('#wp_prog').value || 'SIGAMDI').trim().toUpperCase();
  const n = parseInt($('#wp_porta').value, 10);
  let u = `http://localhost:${wpBase.tcp}/webapp/?P=${encodeURIComponent(prog)}&E=${encodeURIComponent($('#wp_amb').value)}`;
  if (!wa && on && n > 0 && n < 65536) u += `&agent-port=${n}`;
  $('#wp_url').textContent = wa ? `web-agent.exe launch "${u}"` : u;
}
function wpGrava() {
  const on = $('#wp_agente').checked, n = parseInt($('#wp_porta').value, 10);
  if (on && !(n > 0 && n < 65536)) { toast('Porta do web-agent inválida (1 a 65535).', 'err'); return false; }
  store.set('waLocal', on ? '1' : ''); if (on) store.set('waPorta', String(n));
  if (wpBase) { ambEscolhido[wpBase.id] = $('#wp_amb').value; store.set('amb:' + wpBase.id, $('#wp_amb').value); store.set('wpProg:' + wpBase.id, ($('#wp_prog').value || '').trim().toUpperCase()); }
  return true;
}
export function abreParametros(b: Base) {
  wpBase = b;
  $('#wpSub').textContent = `${b.id} · localhost:${b.tcp}`;
  $('#wp_progs').innerHTML = [...new Set([...PROGRAMAS, ...progsRecentes()])].map((p) => `<option value="${esc(p)}">`).join('');
  $('#wp_prog').value = store.get('wpProg:' + b.id, '') || 'SIGAMDI';
  $('#wp_amb').innerHTML = b.ambientes.map((a) => `<option ${a === ambDe(b) ? 'selected' : ''}>${esc(a)}</option>`).join('');
  $('#wp_agente').checked = store.get('waLocal', '') === '1';
  $('#wp_porta').value = store.get('waPorta', '21021');
  $('#wp_cfg').open = $('#wp_agente').checked || !!waEscolhido();
  wpAtualiza();
  $('#dlgWa').showModal(); setTimeout(() => { $('#wp_prog').focus(); $('#wp_prog').select(); }, 30);
}
['wp_prog', 'wp_amb', 'wp_agente', 'wp_porta'].forEach((id) => { $('#' + id).addEventListener('input', wpAtualiza); $('#' + id).addEventListener('change', wpAtualiza); });
$('#wpCancelar').onclick = () => $('#dlgWa').close();
$('#wpSalvar').onclick = () => { if (!wpGrava()) return; $('#dlgWa').close(); toast('Parâmetros salvos.'); if (E.bases.length) $('#grade').innerHTML = gruposHtml(); };
$('#wpOk').onclick = () => { if (!wpGrava()) return; const b = wpBase; $('#dlgWa').close(); if (b) abrirPrograma(b, $('#wp_prog').value || 'SIGAMDI', true); };
$('#wp_prog').addEventListener('keydown', (e) => { if (e.key === 'Enter') { e.preventDefault(); $('#wpOk').click(); } });

// ---------------------------------------------------------------- web-agent: versoes instaladas, navegador
interface WebAgent { exe: string; pasta: string; versao: string; manual: boolean; rodando: boolean; data: string }
let webagents: WebAgent[] = [], navegadores: { nome: string; exe: string }[] = [];
export const waEscolhido = () => webagents.find((w) => w.exe === store.get('abrirCom', '')) || null;
export async function carregaWebAgents() {
  try { const r = await api('/api/webagent/lista'); webagents = arr(r.webagents); navegadores = arr(r.navegadores); }
  catch (x) { webagents = []; navegadores = []; }
  const atual = store.get('abrirCom', '');
  $('#abrirCom').innerHTML = '<option value="">Navegador (link direto)</option>' + webagents.map((w) => `<option value="${esc(w.exe)}">web-agent ${esc(w.versao)}${w.manual ? ' · adicionado' : ''}${w.rodando ? ' · aberto' : ''}</option>`).join('');
  $('#abrirCom').value = webagents.some((w) => w.exe === atual) ? atual : '';
  const nav = store.get('abrirNav', '');
  $('#abrirNav').innerHTML = '<option value="">Padrão do Windows</option>' + navegadores.map((n) => `<option value="${esc(n.exe)}">${esc(n.nome)}</option>`).join('');
  $('#abrirNav').value = navegadores.some((n) => n.exe === nav) ? nav : '';
  ajustaVia();
}
function ajustaVia() {
  const wa = waEscolhido();
  $('#latNav').classList.toggle('escondido', !wa);
  $('#waDica').textContent = wa ? `${wa.exe}` : webagents.length ? '' : 'Nenhum web-agent instalado foi encontrado.';
  $('#waDica').title = wa ? 'web-agent.exe launch "http://localhost:PORTA/webapp/?P=…&E=…"' + ($('#abrirNav').value ? ' --browser="…"' : '') : '';
}
$('#abrirCom').onchange = () => { store.set('abrirCom', $('#abrirCom').value); ajustaVia(); if (E.bases.length) $('#grade').innerHTML = gruposHtml(); };
$('#abrirNav').onchange = () => { store.set('abrirNav', $('#abrirNav').value); ajustaVia(); };
$('#btnAddWa').onclick = async () => {
  try {
    const r = await api('/api/escolher', { tipo: 'arquivo', titulo: 'Escolha o web-agent.exe', filtro: 'web-agent.exe|web-agent.exe' });
    if (!r.caminho) return;
    await api('/api/webagent/adicionar', { exe: r.caminho });
    store.set('abrirCom', r.caminho); await carregaWebAgents(); if (E.bases.length) $('#grade').innerHTML = gruposHtml();
    toast('web-agent adicionado.');
  } catch (x) { toast(x.message, 'err'); }
};
