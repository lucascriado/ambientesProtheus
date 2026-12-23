// Aba Nova base: passos, origem dos binários (ARTE ou local), banco, ambientes, portas e acompanhamento da criação.
import { $, $$, api, esc, store, toast } from './comum.ts';
import { E } from './estado.ts';

// ---------------------------------------------------------------- passos
const PASSOS = ['Identificação', 'Binários', 'Banco', 'Ambientes', 'Portas e opções', 'Revisão'];
let passo = 0;
export function mostraPasso(n) {
  passo = Math.max(0, Math.min(PASSOS.length - 1, n));
  $$('section[data-passo]').forEach((s) => s.classList.toggle('escondido', +s.dataset.passo !== passo));
  $('#passos').innerHTML = PASSOS.map((p, i) => `<div class="passo ${i === passo ? 'atual' : i < passo ? 'feito' : ''}" data-ir="${i}"><b>${i < passo ? '✓' : i + 1}</b>${p}</div>`).join('');
  $('#btnVoltar').disabled = passo === 0;
  $('#btnAvancar').classList.toggle('escondido', passo === PASSOS.length - 1);
  if (passo === 5) { montaResumo(); $('#validacao').innerHTML = ''; $('#btnCriar').disabled = true; }
  window.scrollTo({ top: 0 });
}
$('#passos').onclick = (e) => { const p = e.target.closest('[data-ir]'); if (p) mostraPasso(+p.dataset.ir); };
$('#btnVoltar').onclick = () => mostraPasso(passo - 1);
$('#btnAvancar').onclick = () => { const erro = checaPasso(passo); if (erro) return toast(erro, 'err'); mostraPasso(passo + 1); };

const NOME_RE = /^[A-Za-z][A-Za-z0-9_]{1,29}$/;
function checaPasso(p) {
  if (p === 0 && !NOME_RE.test($('#nome').value)) return 'Nome inválido: letras, números e _, começando por letra.';
  if (p === 1 && origem() === 'arte' && !E.arteLogin) return 'Faça o login do ARTE (botão "Login do ARTE").';
  if (p === 1 && origem() === 'arte' && $('#arte_appOrigem').value === 'local' && !$('#bin_appLocal').value.trim()) return 'Escolha a pasta do AppServer (ou volte para "Do ARTE").';
  if (p === 1 && appVersaoSel() === '') return 'Escolha a versão do AppServer da pasta next (ou volte para "Do ARTE").';
  if (p === 1 && origem() === 'local' && (!binOk.appserver || !binOk.dbaccess || !binOk.rpo)) return 'Selecione AppServer, DBAccess e RPO válidos.';
  if (p === 3 && !ambientes.length) return 'Adicione pelo menos um ambiente.';
  return '';
}

// ---------------------------------------------------------------- deteccao
let det: any = null; // resposta de /api/detectar
export async function detectar() {
  det = await api(`/api/detectar?raiz=${encodeURIComponent($('#raiz').value)}`);
  $('#subtitulo').innerHTML = `<span class="lat-maq-item"><span class="lat-maq-k">Máquina</span><strong title="${esc(det.computador)}">${esc(det.computador)}</strong></span><span class="lat-maq-item"><span class="lat-maq-k">Usuário</span><strong title="${esc(det.usuario)}">${esc(det.usuario)}</strong></span>`;
  $('#dica_vscode').textContent = det.vscode ? 'Adiciona o servidor no servers.json do TDS' : 'TDS não encontrado nesta máquina — será pulado';
  if (!det.vscode) $('#o_vscode').checked = false;
  ajustaTipoBanco();
  if (!$('#p_tcp').value) sugerirPortas();
}

// ---------------------------------------------------------------- identificacao
const atualizaDestino = () => { $('#destino').textContent = $('#nome').value ? `Será criado em ${$('#raiz').value.replace(/\\$/, '')}\\${$('#nome').value}` : ''; };
$('#nome').addEventListener('input', () => {
  const v = $('#nome').value = $('#nome').value.replace(/[^A-Za-z0-9_]/g, '').toUpperCase();
  $('#nome').classList.toggle('invalido', !!v && !NOME_RE.test(v));
  atualizaDestino();
  if (ambientes.length === 1 && ambientes[0].auto) { ambientes[0] = { ...ambientes[0], nome: v, alias: v, banco: v }; renderAmb(); }
});
$('#raiz').addEventListener('change', () => { atualizaDestino(); detectar(); });

// ---------------------------------------------------------------- seletores de arquivo
document.addEventListener('click', async (e) => {
  const b = (e.target as HTMLElement).closest<HTMLElement>('[data-escolher]'); if (!b) return;
  const alvo = $('#' + b.dataset.escolher);
  const r = await api('/api/escolher', { tipo: b.dataset.tipo, titulo: b.closest('.campo, td')?.querySelector('label')?.textContent || 'Selecionar', filtro: b.dataset.filtro || '', inicial: alvo.value || '' });
  if (r.caminho) { alvo.value = r.caminho; alvo.dispatchEvent(new Event('change', { bubbles: true })); }
});

// ---------------------------------------------------------------- binarios
const binOk: Record<string, boolean> = {};
const binCampos = ['appserver', 'dbaccess', 'rpo', 'webapp', 'webagent', 'rpoCustom'];
export const origem = () => $('input[name=origem]:checked').value;
const bins = (): Record<string, any> => ({ ...Object.fromEntries(binCampos.map((c) => [c, origem() === 'arte' && c !== 'rpoCustom' ? '' : $(`#bin_${c}`).value.trim()])), origem: origem(), release: $('#arte_release').value, appLocal: origem() === 'arte' && $('#arte_appOrigem').value === 'local' ? $('#bin_appLocal').value.trim() : '', appVersao: appVersaoSel() || '', rpoOrigem: rpoOrigemSel() });
const rpoOrigemSel = () => (origem() === 'arte' ? $('#arte_rpoOrigem').value : '');
// versao escolhida da pasta next ('next/X'); '' = falta escolher; null = nao usa a next
const appVersaoSel = () => (origem() === 'arte' && $('#arte_appOrigem').value === 'next' ? $('#arte_appNext').value : null);
// opcoes do <select> de versoes do AppServer (telas de criacao e de atualizar binarios)
export const opcoesVersao = (vs, atual) => {
  const ia = vs.findIndex((v) => v.versao.replace('next/', '') === atual);
  return vs.map((v, i) => `<option value="${esc(v.versao)}">${esc(v.versao.replace('next/', ''))}${v.rc ? ' · candidata' : v.ts ? ' · teste' : ''}${v.data ? ' · ' + new Date(v.data).toLocaleDateString('pt-BR') : ''}${i === ia ? ' · instalada' : ia > i ? ' · mais nova que a instalada' : ''}</option>`).join('');
};
// opcoes do <select> de RPO: '' = D-1 da release; 'auto/pais/pasta' = pasta da automacao no ARTE
export const opcoesRpo = (rs, pais) => `<option value="">D-1 da release (padrão)</option>` + (rs.length ? rs.map((x) => `<option value="${esc(x.rpo)}">Automação · ${esc(x.rpo.split('/')[1])} · ${esc(x.pasta)} · ${new Date(x.data).toLocaleDateString('pt-BR')} · ${(x.tamanho / 1048576).toFixed(0)} MB</option>`).join('') : pais ? `<option value="" disabled>Nenhum RPO da automação para ${esc(pais)} nesta release</option>` : '');
export const opcoesPais = (ps, atual) => (ps.includes(atual) ? ps : [...ps, atual]).map((p) => `<option value="${esc(p)}">${esc(p)}</option>`).join('');
// pais da base: o escolhido antes; senao um codigo de pais no nome (ex.: DEVARG -> arg); senao bra
export const paisDaBase = (id, ps) => store.get('rpoPais:' + id, '') || ps.find((p) => p !== 'bra' && id.toLowerCase().includes(p)) || 'bra';
let rpoPedido = 0;
export async function carregaRpos() {
  const sel = $('#arte_rpoOrigem'), rel = $('#arte_release').value, n = ++rpoPedido;
  const pais = store.get('rpoPais', 'bra'), quer = store.get('rpoOrigem:' + rel, '');
  $('#arte_rpoPais').innerHTML = opcoesPais(E.paisesAuto, pais); $('#arte_rpoPais').value = pais;
  sel.innerHTML = opcoesRpo([], '');
  if (!E.arteLogin || !rel) return;
  try {
    const r = await api('/api/arte/rpos', { release: rel, pais });
    if (n !== rpoPedido) return;
    E.paisesAuto = r.paises; $('#arte_rpoPais').innerHTML = opcoesPais(r.paises, pais); $('#arte_rpoPais').value = pais;
    sel.innerHTML = opcoesRpo(r.rpos, pais);
    if ([...sel.options].some((o) => o.value === quer)) sel.value = quer;
    if (sel.value && origem() === 'arte') arteInfo();
  } catch (x) { if (n === rpoPedido) toast(`RPOs da automação: ${x.message}`, 'err'); }
}
$('#arte_rpoPais').onchange = () => { store.set('rpoPais', $('#arte_rpoPais').value); store.set('rpoOrigem:' + $('#arte_release').value, ''); carregaRpos(); if (E.arteLogin) arteInfo(); };
$('#arte_rpoOrigem').onchange = () => { store.set('rpoOrigem:' + $('#arte_release').value, $('#arte_rpoOrigem').value); if (E.arteLogin) arteInfo(); };
let nextPedido = 0;
async function carregaNext() {
  const sel = $('#arte_appNext'), n = ++nextPedido;
  sel.disabled = true; sel.innerHTML = '<option value="">Consultando o ARTE…</option>';
  try {
    const r = await api('/api/arte/next', { release: $('#arte_release').value });
    if (n !== nextPedido) return;
    sel.innerHTML = `<option value="">${r.versoes.length ? 'Escolha…' : 'Nenhuma versão na pasta next'}</option>` + opcoesVersao(r.versoes, '');
    sel.disabled = false;
  } catch (x) { if (n === nextPedido) { sel.innerHTML = '<option value="">Não foi possível listar</option>'; toast(x.message, 'err'); } }
}
// AppServer de uma pasta local no lugar do ARTE (lembrado por release)
function ajustaAppLocal() {
  const r = $('#arte_release').value;
  $('#arte_appOrigem').value = store.get('appOrigem:' + r, 'arte');
  $('#bin_appLocal').value = store.get('appLocal:' + r, '');
  mostraAppOrigem();
}
function mostraAppOrigem() {
  const o = $('#arte_appOrigem').value;
  $('#campoAppLocal').classList.toggle('escondido', o !== 'local');
  $('#campoAppNext').classList.toggle('escondido', o !== 'next');
}
$('#arte_appNext').onchange = () => { if (E.arteLogin) arteInfo(); };
// a next nao fica lembrada: cada ambiente novo volta para a origem de sempre
$('#arte_appOrigem').onchange = () => {
  if ($('#arte_appOrigem').value === 'next') { $('#arte_appNext').innerHTML = ''; mostraAppOrigem(); return carregaNext(); }
  const eraNext = !!$('#arte_appNext').value; $('#arte_appNext').innerHTML = ''; if (eraNext && E.arteLogin) arteInfo();
  store.set('appOrigem:' + $('#arte_release').value, $('#arte_appOrigem').value); ajustaAppLocal(); };
$('#bin_appLocal').onchange = () => store.set('appLocal:' + $('#arte_release').value, $('#bin_appLocal').value.trim());

// ---------------------------------------------------------------- ARTE
export function ajustaOrigem() {
  const arte = origem() === 'arte';
  $('#blocoArte').classList.toggle('escondido', !arte);
  $('#blocoLocal').classList.toggle('escondido', arte);
  store.set('origem', origem());
}
$$('input[name=origem]').forEach((r) => { r.checked = r.value === store.get('origem', 'arte'); r.onchange = ajustaOrigem; });
export async function arteEstado() {
  const e = await api('/api/arte/estado');
  E.arteLogin = e.login;
  $('#arte_login').innerHTML = e.login ? '<span class="ok">✓ gravado</span>' : '<span class="err">✗ não configurado</span>';
  $('#arte_cache').textContent = `Cache dos downloads: ${e.cache} (reaproveitado enquanto o arquivo do ARTE não mudar)`;
  if (!$('#arte_release').options.length) {
    const rels = Array.isArray(e.releases) ? e.releases : [e.releases];
    $('#arte_release').innerHTML = rels.map((r) => `<option value="${esc(r)}">12.1.${esc(r)}</option>`).join('');
    const pref = store.get('release', rels[rels.length - 1]);
    if (rels.includes(pref)) $('#arte_release').value = pref;
    ajustaAppLocal();
  }
  return e;
}
const NOMES_ARTE: Record<string, string> = { appserver: 'AppServer', dbaccess: 'DBAccess', webapp: 'WebApp', webagent: 'Web-agent', rpo: 'RPO', dicionario: 'Dicionário → systemload', help: 'Helps → systemload', menus: 'Menus → system' };
let infoPedido = 0;
export async function arteInfo() {
  if (!E.arteLogin) { $('#tbArte').innerHTML = '<tr><td colspan="5" class="err">Faça o login do ARTE primeiro.</td></tr>'; return; }
  $('#tbArte').innerHTML = '<tr><td colspan="5" class="mut">Consultando o ARTE…</td></tr>';
  try {
    const n = ++infoPedido;
    const r = await api('/api/arte/info', { release: $('#arte_release').value, appVersao: appVersaoSel() || '', rpoOrigem: rpoOrigemSel() });
    if (n !== infoPedido) return;
    $('#tbArte').innerHTML = Object.keys(NOMES_ARTE).filter((k) => r[k]).map((k) => {
      const x = r[k];
      if (x.erro) return `<tr><td>${NOMES_ARTE[k]}</td><td colspan="4" class="err">${esc(x.erro)}</td></tr>`;
      const dt = new Date(x.data).toLocaleString('pt-BR', { dateStyle: 'short', timeStyle: 'short' });
      return `<tr><td>${NOMES_ARTE[k]}</td><td style="font-family:var(--mono);font-size:12px">${esc(x.versao || x.nome)}</td><td>${dt}</td><td>${(x.tamanho / 1048576).toFixed(0)} MB</td><td>${x.emCache ? '<span class="ok">✓ no cache</span>' : '<span class="mut">baixar</span>'}</td></tr>`;
    }).join('');
  } catch (e) { $('#tbArte').innerHTML = `<tr><td colspan="5" class="err">${esc(e.message)}</td></tr>`; }
}
$('#arte_release').onchange = () => { store.set('release', $('#arte_release').value); ajustaAppLocal(); arteInfo(); carregaRpos(); };
$('#btnArteInfo').onclick = arteInfo;
$('#btnArteLogin').onclick = async () => {
  await api('/api/arte/login', {});
  toast('Abri a janela de login do ARTE (pode aparecer atrás do navegador).');
  for (let i = 0; i < 60; i++) {
    await new Promise((ok) => setTimeout(ok, 2000));
    const antes = E.arteLogin; await arteEstado();
    if (E.arteLogin && !antes) { toast('Login do ARTE gravado.'); arteInfo(); carregaRpos(); return; }
  }
};
let tBin;
async function inspecionaBins() {
  const r = await api('/api/binarios', bins());
  const fmtMB = (n) => n ? ` · ${(n / 1048576).toFixed(0)} MB` : '';
  const st = (id: string, ok: boolean, txtOk: string, txtErr: string, vazio = '') => { $(`#st_${id}`).innerHTML = !$(`#bin_${id}`).value ? `<span class="mut">${vazio || ''}</span>` : ok ? `<span class="ok">✓ ${esc(txtOk)}</span>` : `<span class="err">✗ ${esc(txtErr)}</span>`; };
  binOk.appserver = r.appserver.ok; binOk.dbaccess = r.dbaccess.ok && !!r.dbaccess.cfg; binOk.rpo = r.rpo.ok;
  st('appserver', r.appserver.ok, `${r.appserver.exe}${r.appserver.versao ? ' · versão ' + r.appserver.versao : ''}`, 'appserver.exe não encontrado nesta pasta');
  st('dbaccess', binOk.dbaccess, `${r.dbaccess.exe}${r.dbaccess.versao ? ' · versão ' + r.dbaccess.versao : ''}`, r.dbaccess.ok ? 'dbaccesscfg.exe não encontrado no pacote' : 'dbaccess64.exe não encontrado nesta pasta');
  st('rpo', r.rpo.ok, `será copiado como ${r.rpo.destino} · RpoLanguage=${r.rpo.linguagem}${fmtMB(r.rpo.tamanho)}`, 'arquivo não encontrado');
  st('webapp', r.webapp.ok, 'será copiado para a pasta do AppServer', 'arquivo não encontrado', 'sem webapp.dll o WebApp só abre se ela já vier no pacote do AppServer');
  st('webagent', r.webagent.ok, 'será copiado para Protheus\\bin\\web-agent', 'arquivo não encontrado');
  st('rpoCustom', r.rpoCustom.ok, 'será copiado como custom.rpo (RpoCustom)', 'arquivo não encontrado');
}
binCampos.forEach((c) => $(`#bin_${c}`).addEventListener('change', () => { clearTimeout(tBin); tBin = setTimeout(inspecionaBins, 150); }));
binCampos.forEach((c) => $(`#bin_${c}`).addEventListener('input', () => { clearTimeout(tBin); tBin = setTimeout(inspecionaBins, 600); }));

// ---------------------------------------------------------------- banco
function ajustaTipoBanco() {
  const pg = $('#db_tipo').value === 'POSTGRES';
  $('#campoPorta').classList.toggle('escondido', !pg);
  $('#campoAuth').classList.toggle('escondido', pg);
  if (pg && $('#db_usuario').value === 'sa') $('#db_usuario').value = 'postgres';
  if (!pg && $('#db_usuario').value === 'postgres') $('#db_usuario').value = 'sa';
  if (!det) return;
  if (pg) $('#db_dica').textContent = det.postgres.length ? `Postgres: ${det.postgres.map((p) => `${p.servico} (${p.status})`).join(', ')}` : '⚠ PostgreSQL não encontrado nesta máquina';
  else $('#db_dica').textContent = det.sqlServer.length ? `Instâncias: ${det.sqlServer.map((s) => s.instancia).join(', ')}${det.sqlcmd ? '' : ' · ⚠ sqlcmd não encontrado'}` : '⚠ SQL Server não encontrado nesta máquina';
  $('#st_banco').textContent = '';
}
$('#db_tipo').onchange = ajustaTipoBanco;
const banco = () => ({ tipo: $('#db_tipo').value, servidor: $('#db_servidor').value.trim(), porta: +$('#db_porta').value || 5432, usuario: $('#db_usuario').value.trim(), senha: $('#db_senha').value, authWindows: $('#db_auth').value === '1' });
$('#btnTestaBanco').onclick = async () => {
  $('#st_banco').innerHTML = '<span class="mut">Testando…</span>';
  try { const r = await api('/api/testar-banco', banco()); $('#st_banco').innerHTML = r.ok ? '<span class="ok">✓ Conectou</span>' : `<span class="err">✗ ${esc(r.erro)}</span>`; }
  catch (e) { $('#st_banco').innerHTML = `<span class="err">✗ ${esc(e.message)}</span>`; }
};

// ---------------------------------------------------------------- ambientes
interface Ambiente { nome: string; alias: string; banco: string; modo: string; backup: string; restPorta: string | number; auto?: boolean }
let ambientes: Ambiente[] = [{ nome: '', alias: '', banco: '', modo: 'vazio', backup: '', restPorta: '', auto: true }];
export function renderAmb() {
  const rest = $('#o_rest').checked;
  $$('.col-rest').forEach((c) => c.classList.toggle('escondido', !rest));
  $('#tbAmb').innerHTML = ambientes.map((a, i) => `<tr data-i="${i}">
    <td><input type="text" data-f="nome" value="${esc(a.nome)}" placeholder="R2510_BRA"></td>
    <td><input type="text" data-f="alias" value="${esc(a.alias)}"></td>
    <td><input type="text" data-f="banco" value="${esc(a.banco)}"></td>
    <td><select data-f="modo"><option value="vazio" ${a.modo === 'vazio' ? 'selected' : ''}>novo, vazio</option><option value="backup" ${a.modo === 'backup' ? 'selected' : ''}>novo, de backup</option><option value="existente" ${a.modo === 'existente' ? 'selected' : ''}>já existente</option></select></td>
    <td>${a.modo === 'backup' ? `<div class="arquivo"><input type="text" id="bk_${i}" data-f="backup" value="${esc(a.backup)}" placeholder=".bak/.dump/.sql/.zip" style="min-width:180px"><button class="btn peq" data-escolher="bk_${i}" data-tipo="arquivo" data-filtro="Backups (*.bak;*.dump;*.backup;*.sql;*.zip;*.7z)|*.bak;*.dump;*.backup;*.sql;*.zip;*.7z|Todos (*.*)|*.*">…</button></div>` : '<span class="mut">—</span>'}</td>
    <td class="col-rest ${rest ? '' : 'escondido'}"><input type="number" data-f="restPorta" value="${esc(a.restPorta)}" style="width:100px"></td>
    <td>${ambientes.length > 1 ? `<button class="btn peq" data-del="${i}" title="Remover">✕</button>` : ''}</td></tr>`).join('');
}
$('#tbAmb').addEventListener('input', (e) => {
  const tr = e.target.closest('tr'); const f = e.target.dataset.f; if (!tr || !f) return;
  const a = ambientes[+tr.dataset.i];
  let v = e.target.value;
  if (['nome', 'alias', 'banco'].includes(f)) { v = e.target.value = v.replace(/[^A-Za-z0-9_]/g, '').toUpperCase(); }
  if (f === 'nome' && a.alias === a.nome) { a.alias = v; tr.querySelector('[data-f=alias]').value = v; }
  if (f === 'nome' && a.banco === a.nome) { a.banco = v; tr.querySelector('[data-f=banco]').value = v; }
  a[f] = v; a.auto = false;
});
$('#tbAmb').addEventListener('change', (e) => {
  const tr = e.target.closest('tr'); if (!tr) return;
  const a = ambientes[+tr.dataset.i];
  if (e.target.dataset.f === 'modo') { a.modo = e.target.value; renderAmb(); }
  if (e.target.dataset.f === 'backup') a.backup = e.target.value;
});
$('#tbAmb').addEventListener('click', (e) => { const d = e.target.closest('[data-del]'); if (d) { ambientes.splice(+d.dataset.del, 1); renderAmb(); } });
$('#btnAddAmb').onclick = () => {
  const base = $('#nome').value || 'AMB';
  const sufixos = ['BRA', 'ARG', 'MEX', 'CHI', 'PAR', 'URU'];
  const suf = sufixos.find((s) => !ambientes.some((a) => a.nome === `${base}_${s}`)) || String(ambientes.length + 1);
  if (ambientes.length === 1 && ambientes[0].nome === base) { ambientes[0] = { ...ambientes[0], nome: `${base}_BRA`, alias: `${base}_BRA`, banco: `${base}_BRA`, auto: false }; }
  const n = `${base}_${ambientes.length === 1 && suf === 'BRA' ? 'ARG' : suf}`;
  ambientes.push({ nome: n, alias: n, banco: n, modo: 'vazio', backup: '', restPorta: '' });
  sugerirPortasRest(); renderAmb();
};

// ---------------------------------------------------------------- portas
function usadas(): Set<number> { return new Set<number>((det?.portasUsadas || []).map((p) => +p.porta)); }
function livre(ini, ocupadas) { let p = ini; while (ocupadas.has(p)) p++; ocupadas.add(p); return p; }
function sugerirPortas() {
  const oc = usadas();
  $('#p_tcp').value = livre(2150, oc); $('#p_webapp').value = livre(2250, oc); $('#p_dbaccess').value = livre(7890, oc);
  sugerirPortasRest(oc); renderAmb();
}
function sugerirPortasRest(oc?: Set<number>) {
  const uso = oc || new Set<number>([...usadas(), +$('#p_tcp').value, +$('#p_webapp').value, +$('#p_dbaccess').value]);
  ambientes.forEach((a) => { if (!a.restPorta) a.restPorta = livre(8100, uso); else uso.add(+a.restPorta); });
}
$('#btnSugerir').onclick = () => { ambientes.forEach((a) => { a.restPorta = ''; }); sugerirPortas(); toast('Portas livres sugeridas.'); };
$('#o_rest').onchange = renderAmb;
$('#o_totvsMonitor').onchange = () => $('#campoSmart').classList.toggle('escondido', !$('#o_totvsMonitor').checked);
$('#o_servicos').onchange = () => { if (!$('#o_servicos').checked) $('#o_iniciar').checked = false; };

// ---------------------------------------------------------------- config / revisao
function config() {
  return {
    nome: $('#nome').value, raiz: $('#raiz').value.trim().replace(/\\$/, ''),
    bin: bins(), banco: banco(),
    ambientes: ambientes.map((a) => ({ nome: a.nome, alias: a.alias, banco: a.banco, modo: a.modo, backup: a.modo === 'backup' ? a.backup : '', restPorta: +a.restPorta || 0 })),
    portas: { tcp: +$('#p_tcp').value, webapp: +$('#p_webapp').value, dbaccess: +$('#p_dbaccess').value },
    licenca: { servidor: $('#lic_servidor').value.trim(), porta: +$('#lic_porta').value },
    opcoes: {
      odbc: $('#o_odbc').checked, servicos: $('#o_servicos').checked, iniciar: $('#o_iniciar').checked, rest: $('#o_rest').checked,
      dbmonitor: $('#o_dbmonitor').checked, vscode: $('#o_vscode').checked, totvsMonitor: $('#o_totvsMonitor').checked,
      pastaSmartclient: $('#pastaSmartclient').value.trim(), includes: $('#includes').value.trim(), inicioServico: $('#inicioServico').value,
    },
  };
}
function montaResumo() {
  const c = config();
  const MODO = { vazio: 'novo, vazio', backup: 'novo, de backup', existente: 'já existente' };
  const itens = [
    ['Pasta', `${c.raiz}\\${c.nome}`],
    ['Binários', c.bin.origem === 'arte' ? `ARTE · release 12.1.${c.bin.release}${c.bin.appLocal ? ' · AppServer da pasta ' + c.bin.appLocal : ''}${c.bin.appVersao ? ' · AppServer ' + c.bin.appVersao.replace('next/', '') + ' (pasta next)' : ''} · RPO ${c.bin.rpoOrigem ? 'da automação (' + c.bin.rpoOrigem.replace('auto/', '') + ')' : 'D-1'} · dicionário/helps em systemload, menus em system` : `locais · AppServer ${c.bin.appserver}`],
    ['Serviços', c.opcoes.servicos ? `TOTVS-Appserver12-${c.nome} · TOTVS-DBAccess-${c.nome} (${c.opcoes.inicioServico})` : 'não instalar'],
    ['Banco', `${c.banco.tipo === 'MSSQL' ? 'SQL Server' : 'PostgreSQL'} · ${c.banco.servidor}${c.banco.tipo === 'POSTGRES' ? ':' + c.banco.porta : ''} · usuário ${c.banco.usuario}`],
    ...c.ambientes.map((a) => [`Ambiente ${a.nome}`, `alias ${a.alias} · banco ${a.banco} (${MODO[a.modo]})${a.backup ? ' ← ' + a.backup : ''}${c.opcoes.rest ? ' · REST ' + a.restPorta : ''}`]),
    ['Portas', `TCP ${c.portas.tcp} (WebApp em http://localhost:${c.portas.tcp}/webapp) · [WEBAPP] ${c.portas.webapp} · DBAccess ${c.portas.dbaccess}`],
    ['Licença', `${c.licenca.servidor}:${c.licenca.porta}`],
    ['Etapas', ['ODBC', c.opcoes.odbc, 'Serviços', c.opcoes.servicos, 'Iniciar', c.opcoes.iniciar, 'REST', c.opcoes.rest, 'DBMonitor', c.opcoes.dbmonitor, 'VS Code', c.opcoes.vscode, 'TOTVS Monitor', c.opcoes.totvsMonitor]
      .reduce((acc, v, i, arr) => (i % 2 === 0 && arr[i + 1] ? [...acc, v] : acc), []).join(' · ')],
  ];
  $('#resumo').innerHTML = itens.map(([k, v]) => `<dt>${esc(k)}</dt><dd>${esc(v)}</dd>`).join('');
}
$('#btnValidar').onclick = async () => {
  $('#btnValidar').disabled = true; $('#validacao').innerHTML = '<li class="w">Validando… (testa o banco e as portas)</li>';
  try {
    const v = await api('/api/validar', config());
    $('#validacao').innerHTML = [...v.erros.map((x) => `<li class="e">✗ ${esc(x)}</li>`), ...v.avisos.map((x) => `<li class="w">⚠ ${esc(x)}</li>`),
      ...(v.ok ? ['<li class="s">✓ Tudo certo. Pode criar o ambiente.</li>'] : [])].join('');
    $('#btnCriar').disabled = !v.ok;
  } catch (e) { $('#validacao').innerHTML = `<li class="e">${esc(e.message)}</li>`; }
  finally { $('#btnValidar').disabled = false; }
};

// ---------------------------------------------------------------- criacao
let lidas = 0, cfgCriada: any = null, timer: ReturnType<typeof setInterval> | undefined;
$('#btnCriar').onclick = async () => {
  cfgCriada = config();
  const r = await api('/api/criar', cfgCriada);
  if (r.validacao) { toast('A validação falhou — veja a lista.', 'err'); $('#btnValidar').click(); return; }
  $$('section[data-passo]').forEach((s) => s.classList.add('escondido'));
  $('#passos').classList.add('escondido'); $('#navPassos').classList.add('escondido');
  $('#secProgresso').classList.remove('escondido'); $('#final').className = 'final';
  $('#tituloProg').textContent = `Criando o ambiente ${cfgCriada.nome}…`;
  $('#log').innerHTML = ''; lidas = 0;
  timer = setInterval(progresso, 1000); progresso();
};
async function progresso() {
  let p; try { p = await api(`/api/progresso?desde=${lidas}`); } catch { return; }
  const lista = (x) => (Array.isArray(x) ? x : x && typeof x === 'object' && Object.keys(x).length ? [x] : []);
  p.etapas = lista(p.etapas); p.linhas = lista(p.linhas);
  $('#etapas').innerHTML = p.etapas.map((e) => `<li class="${e.estado}"><span class="ic">${e.estado === 'ok' ? '✓' : e.estado === 'erro' ? '!' : ''}</span>${esc(e.nome)}</li>`).join('');
  if (p.linhas.length) {
    const el = $('#log');
    el.insertAdjacentHTML('beforeend', p.linhas.map((l) => `<span class="t">${esc(l.t)}</span>  <span class="${esc(l.k)}">${esc(l.l)}</span>\n`).join(''));
    el.scrollTop = el.scrollHeight; lidas = p.total;
  }
  if (p.fim && !p.rodando) {
    clearInterval(timer);
    $('#final').className = `final on ${p.sucesso ? 'sucesso' : 'falha'}`;
    $('#finalMsg').textContent = p.sucesso ? `Ambiente ${cfgCriada.nome} criado.` : 'A criação parou com erro. Corrija o problema indicado no log.';
    $('#tituloProg').textContent = p.sucesso ? `Ambiente ${cfgCriada.nome} pronto` : `Falha ao criar ${cfgCriada.nome}`;
    $('#btnWebapp').classList.toggle('escondido', !p.sucesso);
  }
}
$('#btnPasta').onclick = () => api('/api/abrir', { alvo: `${cfgCriada.raiz}\\${cfgCriada.nome}` });
$('#btnWebapp').onclick = () => window.open(`http://localhost:${cfgCriada.portas.tcp}/webapp/?P=SIGAMDI&E=${encodeURIComponent(cfgCriada.ambientes[0].nome)}`, '_blank');
$('#btnNovo').onclick = () => location.reload();
$('#btnSair').onclick = async () => { if (!confirm('Encerrar o Criador de Ambientes?')) return; await api('/api/sair', {}).catch(() => {}); document.body.innerHTML = '<p style="padding:40px;text-align:center;color:var(--txt2)">App encerrado. Pode fechar esta aba.</p>'; };
