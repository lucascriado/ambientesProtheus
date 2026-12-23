// Aba Minhas bases: cards, indicadores e ações.
import { $, api, esc, ic, store, toast } from './comum.ts';
import { E, type Base } from './estado.ts';
import { abreParametros, abrirPrograma, agentePorta, alternaRel, progsRecentes, progTxt, relFechada, waEscolhido } from './abrir.ts';
import { pedeOrigemBin, pedeOrigemRpo } from './dialogos.ts';
import { abreIni } from './ini.ts';
import { mostraJob } from './job.ts';

const NOMES_MODO = { servico: 'serviço', console: 'console', parado: 'parado' };
export const PROGRAMAS = ['SIGAMDI', 'SIGACFG', 'APSDU', 'FWMYTESTRUNNER', 'UPDDISQA', 'UPDDISTR'];
export const ambEscolhido: Record<string, string> = {};
export const ambDe = (b: Base): string => { const a = ambEscolhido[b.id] || store.get('amb:' + b.id, ''); return b.ambientes.includes(a) ? a : b.ambientes[0]; };
const ACOES: Record<string, { txt: string; conf?: (b: Base) => string }> = {
  'subir-servico': { txt: 'Subir como serviço' },
  'subir-console': { txt: 'Subir em console' },
  'desligar': { txt: 'Desligar' },
  'ini-rest': { txt: 'Atualizar INI (REST)', conf: (b) => `Atualizar o appserver.ini de ${b.id} para o formato de REST que funciona na 2610 (o da Base_Congelada)?\n\n[OnStart] com httpjob, [HTTPV11] com Sockets=HTTPREST, [HTTPREST] e [HTTPURI], e [WEBMONITOR] ENABLE=1 com porta. As portas de REST e chaves extras (ex.: PUBLIC) são mantidas.${Number(b.release) >= 2610 ? '\nTambém coloca LocalFiles=SQLITE.' : ''}\n\nO INI atual fica como appserver.ini.bak_rest_<data>. Se a base estiver no ar, ela para e volta sozinha.` },
  'backup': { txt: 'Backup agora', conf: (b) => `Fazer agora um backup do banco de ${b.id}?\n\nA base continua no ar. ${b.tipo === 'POSTGRES' ? 'Vai para ' + b.raiz + '\\backups (pg_dump).' : 'Vai para a pasta de backup padrão do SQL Server.'} O nome leva a data e a hora, então não sobrescreve nada.` },
  'rpo': { txt: 'Atualizar RPO' },
  'binarios': { txt: 'Atualizar binários', conf: (b) => `Atualizar AppServer, DBAccess, WebApp e web-agent de ${b.id} (release ${b.release}) pelo ARTE?\n\nOs arquivos atuais ficam em *_bak_binarios.${b.dividido.length ? '\nSe o DBAccess mudar, também param e voltam: ' + b.dividido.join(', ') + '.' : ''}` },
  'gravar-limpa': { txt: 'Gravar base limpa', conf: (b) => `Gravar o estado atual do banco de ${b.id} como base limpa?\n\nA base limpa anterior é substituída.` },
  'restaurar-limpa': { txt: 'Restaurar base limpa', conf: (b) => `Restaurar a base limpa de ${b.id}?\n\nTUDO o que foi feito no banco desde a gravação da base limpa será perdido.` },
};

function linhaInfo(k, v) { return v ? `<dt>${k}</dt><dd>${v}</dd>` : ''; }
function cardBase(b: Base): string {
  const rodando = b.modo !== 'parado';
  const ocupado = !!(E.jobAtivo && E.jobAtivo.rodando);
  const dis = ocupado ? 'disabled' : '';
  const semRel = !b.release ? 'disabled title="Escolha a release no topo do card"' : !E.arteLogin ? 'disabled title="Faça o login do ARTE (botão no topo)"' : '';
  const db = b.dbaccess;
  const dbLinks = `<span class="dblinks"><a data-dbpasta title="Escolher a pasta onde está o dbaccess64.exe desta base">${db || b.dbManual ? 'trocar pasta' : 'indicar pasta do DBAccess'}</a>${b.dbManual ? ` · <a data-dbauto title="Voltar a achar o DBAccess pela porta, dentro da pasta das bases">automático</a>` : ''}</span>`;
  const dbTxt = (db ? `${NOMES_MODO[db.modo]}${db.portaAberta ? '' : ' (porta fechada)'} · porta ${db.porta || b.dbPorta}${db.porta && b.dbPorta && db.porta !== b.dbPorta ? ` <span class="warn">(a base procura ${b.dbPorta})</span>` : ''}${b.dividido.length ? ` · dividido com ${esc(b.dividido.join(', '))}` : ''}`
    : b.dbManual ? `<span class="warn">pasta indicada sem dbaccess64.exe/dbaccess.ini</span>`
    : b.dbLocal ? `<span class="warn">dbaccess.ini com PORT=${b.dbPorta} não encontrado</span>` : `remoto ${esc(b.dbServidor)}:${b.dbPorta}`) + ' · ' + dbLinks;
  const dbDir = db && (b.dbManual || !db.dir.toLowerCase().startsWith(b.raiz.toLowerCase() + '\\')) ? db.dir : (b.dbManual && !db ? b.dbManual : '');
  const limpa = db && /^(MSSQL|POSTGRES)$/.test(b.tipo);
  const opts = ['<option value="">release?</option>'].concat(E.releasesArte.map((r) => `<option ${r === b.release ? 'selected' : ''}>${r}</option>`)).join('');
  const progs = PROGRAMAS.map((p, i) => `<button class="btn ${i ? '' : 'pri'}" data-prog="${p}" ${b.tcpAberta ? '' : 'disabled'}>${p}</button>`).join('');
  const offTcp = b.tcpAberta ? '' : 'disabled';
  const recentes = progsRecentes();
  const wa = waEscolhido();
  return `<div class="base ${rodando ? 'ativa' : ''}" data-modo="${b.modo}" data-id="${esc(b.id)}">
    <div class="base-topo">
      <span class="bola ${b.modo}"></span>
      <div class="base-nome">
        <div class="l1"><h3 title="${esc(b.id)}">${esc(b.id)}</h3><span class="selo ${b.modo}">${rodando ? 'no ar · ' + NOMES_MODO[b.modo] : 'parada'}</span></div>
        <div class="l2"><span>TCP ${b.tcp}</span><span class="pt"></span><span>${esc(b.tipo || 'banco ?')}</span><span class="pt"></span><span class="meta-rel"><span>release</span><select data-release title="Release (define o RPO e os binários do ARTE)">${opts}</select></span></div>
      </div>
      <div class="acoes">${rodando
        ? `<button class="btn" data-acao="${b.modo === 'servico' ? 'subir-console' : 'subir-servico'}" ${dis}>${ic('troca')}Passar para ${b.modo === 'servico' ? 'console' : 'serviço'}</button>
           <button class="btn perigo" data-acao="desligar" ${dis}>${ic('power')}Desligar</button>`
        : `<button class="btn" data-acao="subir-console" ${dis}>${ic('terminal')}Subir em console</button>
           <button class="btn pri" data-acao="subir-servico" ${dis}>${ic('play')}Subir como serviço</button>`}</div>
    </div>
    <div class="base-corpo">
      <dl class="info">
        ${linhaInfo('AppServer', `${b.servicoExiste ? 'serviço instalado' : '<span class="mut">sem serviço instalado</span>'}${rodando && !b.tcpAberta ? ' · <span class="warn">subindo…</span>' : ''}`)}
        ${linhaInfo('DBAccess', dbTxt)}
        ${dbDir ? linhaInfo('Pasta DBA', `<a data-abrir="${esc(dbDir)}" title="Abrir no Explorer">${esc(dbDir)}</a>`) : ''}
        ${linhaInfo('Banco', esc([b.tipo, b.aliases.join(', ')].filter(Boolean).join(' · ')))}
        ${linhaInfo('Ambientes', esc(b.ambientes.join(', ')))}
        ${linhaInfo('RPO', b.rpo ? `${b.rpo.data} · ${b.rpo.mb} MB` : '<span class="mut">não encontrado</span>')}
        ${linhaInfo('Binários', `AppServer ${b.appData}${db ? ' · DBAccess ' + db.data : ''}`)}
        ${linhaInfo('Pasta', `<a data-abrir="${esc(b.dir)}" title="Abrir no Explorer">${esc(b.dir)}</a>`)}
      </dl>
      ${rodando ? `<div class="abrir">
          <div class="cab"><span class="rot">Abrir no WebApp</span><span class="cab-dir">${b.ambientes.length > 1 ? `<select data-amb title="Ambiente">${b.ambientes.map((a) => `<option ${a === ambDe(b) ? 'selected' : ''}>${esc(a)}</option>`).join('')}</select>` : ''}<button class="icone-btn engr" data-wapar title="Parâmetros iniciais (programa, ambiente, porta do web-agent)" ${offTcp}>${ic('engr')}</button></span></div>
          <div class="progs">${progs}</div>
          <div class="prog-livre"><input type="text" data-proglivre placeholder="Outro programa ou função — ex.: U_MEUPROG" value="${esc(progTxt[b.id] || '')}" spellcheck="false" autocomplete="off" ${offTcp}><button class="btn pri" data-progabrir title="Abrir (Enter)" ${offTcp}>${ic('seta')}</button></div>
          ${recentes.length ? `<div class="prog-rec">${recentes.map((p) => `<button class="chip" data-prog="${esc(p)}" title="Abrir ${esc(p)}" ${offTcp}>${esc(p)}</button>`).join('')}</div>` : ''}
          <div class="abrir-via">${ic(wa ? 'agente' : 'rest')}abre ${wa ? `pelo <b>web-agent ${esc(wa.versao)}</b>` : `no <b>navegador</b> (link direto)${agentePorta() ? ` · web-agent local na porta <b>${agentePorta()}</b>` : ''}`}</div>
        </div>`
        : '<div class="abrir vazio"><b>Base parada</b>Suba a base para abrir SIGAMDI, SIGACFG, APSDU…</div>'}
    </div>
    <div class="base-manut">
      <span class="rot">Manutenção</span>
      <div class="manut-grupos">
        <div class="manut-grupo"><span class="sub">Atualizar</span><div class="acoes">
          <button class="btn" data-acao="rpo" ${dis} ${semRel} title="Trocar o RPO: D-1 da release ou um da pasta da automação no ARTE">${ic('rpo')}RPO</button>
          <button class="btn" data-acao="binarios" ${dis} ${semRel}>${ic('bin')}Binários</button>
          <button class="btn" data-acao="ini-rest" ${dis} title="Refaz o REST do appserver.ini no formato da Base_Congelada">${ic('rest')}INI (REST)</button>
        </div></div>
        <div class="manut-grupo"><span class="sub">Configurar</span><div class="acoes">
          <button class="btn" data-ini="appserver" title="Editar o appserver.ini desta base">${ic('ini')}appserver.ini</button>
          ${db ? `<button class="btn" data-ini="dbaccess" title="Editar o dbaccess.ini do DBAccess desta base">${ic('ini')}dbaccess.ini</button>` : ''}
        </div></div>
        ${limpa ? `<div class="manut-grupo"><span class="sub">Banco</span><div class="acoes">
          <button class="btn" data-acao="backup" ${dis} title="Backup do banco neste momento, sem parar a base">${ic('banco')}Backup agora</button>
          <button class="btn" data-acao="gravar-limpa" ${dis}>${ic('salvar')}Gravar limpa</button>
          <button class="btn perigo" data-acao="restaurar-limpa" ${dis}>${ic('voltar')}Restaurar limpa</button>
        </div></div>` : ''}
      </div>
    </div>
  </div>`;
}
function mostraKpis() {
  const servico = E.bases.filter((b) => b.modo === 'servico').length, console_ = E.bases.filter((b) => b.modo === 'console').length;
  const rels = [...new Set(E.bases.map((b) => b.release).filter(Boolean))].sort().reverse();
  const k = (cor, ico, rot, n, d) => `<div class="kpi" style="--k:${cor}"><span class="ico">${ic(ico)}</span><div class="r">${rot}</div><div class="n">${n}</div><div class="d">${d}</div></div>`;
  $('#kpis').innerHTML = k('var(--acc)', 'servidor', 'Bases', E.bases.length, rels.length ? 'releases ' + rels.join(', ') : 'nesta pasta')
    + k('var(--ok)', 'pulso', 'No ar', servico + console_, `${servico} serviço · ${console_} console`)
    + k('var(--txt3)', 'pausa', 'Paradas', E.bases.length - servico - console_, 'prontas para subir')
    + k(E.arteLogin ? 'var(--vio)' : 'var(--warn)', 'nuvem', 'ARTE', E.arteLogin ? 'ok' : '—', E.arteLogin ? 'login gravado' : 'faça o login');
}
export function gruposHtml() {
  const rels = [...new Set(E.bases.map((b) => b.release || ''))].sort((a, c) => (a === '' ? 1 : c === '' ? -1 : c.localeCompare(a)));
  return rels.map((r) => {
    const lista = E.bases.filter((b) => (b.release || '') === r);
    const no = lista.filter((b) => b.modo !== 'parado').length;
    const fechado = relFechada(r);
    const mini = lista.map((b) => `<span class="pill" data-irbase="${esc(b.id)}" title="${b.modo !== 'parado' ? 'no ar' : 'parada'}"><span class="bola ${b.modo}"></span>${esc(b.id)}</span>`).join('');
    return `<section class="grupo-rel ${fechado ? 'fechado' : ''}" data-rel="${esc(r)}"><header data-reltoggle title="Clique para ${fechado ? 'mostrar' : 'recolher'} as bases"><span class="chev">${ic('chev')}</span><h2>${r ? 'Release 12.1.' + r : 'Sem release definida'}</h2><span>${lista.length} base(s) · ${no} no ar</span><span class="rel-acao">${fechado ? 'mostrar' : 'recolher'}</span><div class="rel-mini">${mini}</div></header>
      <div class="cards-rel">${lista.map(cardBase).join('')}</div></section>`;
  }).join('');
}
function mostraArte() {
  $('#arteSelo').className = 'selo ' + (E.arteLogin ? 'servico' : 'console');
  $('#arteSelo').textContent = E.arteLogin ? 'ARTE: conectado' : 'ARTE: sem login';
  $('#btnArteLogin2').textContent = E.arteLogin ? 'Trocar login do ARTE' : 'Login do ARTE';
  $('#btnArteLogin2').classList.toggle('pri', !E.arteLogin);
}
$('#btnArteLogin2').onclick = async () => {
  try { await api('/api/arte/login', {}); } catch (e) { return toast(e.message, 'err'); }
  toast('Abri a janela de login do ARTE (pode aparecer atrás do navegador). Use o seu usuário e senha do ARTE.');
  const antes = (await api('/api/arte/estado').catch(() => ({}))).login;
  for (let i = 0; i < 90; i++) {
    await new Promise((ok) => setTimeout(ok, 2000));
    const e = await api('/api/arte/estado').catch(() => null);
    if (e && e.login && (!antes || i > 5)) { E.arteLogin = true; mostraArte(); carregaBases(); if (!antes) toast('Login do ARTE gravado.'); return; }
  }
};
let carregando = false, basesProntas: (v?: unknown) => void = () => {};
export const basesOk = new Promise((ok) => { basesProntas = ok; setTimeout(ok, 8000); });
export async function carregaBases() {
  if (carregando) return; carregando = true;
  try {
    const r = await api('/api/bases/estado');
    E.bases = r.bases || []; if (r.releases && r.releases.length) E.releasesArte = r.releases;
    E.jobAtivo = r.job; E.arteLogin = !!r.login; mostraArte();
    $('#semPasta').classList.toggle('escondido', !!r.pasta);
    $('#comPasta').classList.toggle('escondido', !r.pasta);
    const pastaTxt = r.pasta ? `${r.pasta} · ${E.bases.length} base(s)` : '';
    $('#pastaBases').textContent = pastaTxt;
    $('#pastaBases').title = pastaTxt;
    $('#contBases').textContent = E.bases.length || '';
    mostraKpis();
    if (!(document.activeElement && document.activeElement.matches('#grade select, #grade input'))) $('#grade').innerHTML = E.bases.length ? gruposHtml() : '<p class="mut">Nenhum appserver.ini com appserver.exe encontrado nessa pasta.</p>';
    if (r.job && r.job.id && (r.job.rodando || E.jobVisto !== r.job.id + r.job.titulo)) mostraJob();
  } catch (e) { toast(`Falha ao ler as bases: ${e.message}`, 'err'); }
  finally { carregando = false; basesProntas(); }
}
async function escolhePasta() {
  const r = await api('/api/escolher', { tipo: 'pasta', titulo: 'Pasta onde ficam as bases', inicial: $('#pastaBases').textContent.split(' · ')[0] || 'C:\\' });
  if (!r.caminho) return;
  await api('/api/bases/pasta', { pasta: r.caminho });
  carregaBases();
}
$('#btnEscolherPasta').onclick = () => escolhePasta().catch((e) => toast(e.message, 'err'));
$('#btnTrocarPasta').onclick = () => escolhePasta().catch((e) => toast(e.message, 'err'));
$('#btnReler').onclick = () => carregaBases();
$('#grade').onchange = async (e) => {
  const am = e.target.closest('[data-amb]');
  if (am) { const id = am.closest('.base').dataset.id; ambEscolhido[id] = am.value; store.set('amb:' + id, am.value); return; }
  const sel = e.target.closest('[data-release]'); if (!sel) return;
  const id = sel.closest('.base').dataset.id;
  await api('/api/bases/release', { id, release: sel.value }).catch((x) => toast(x.message, 'err'));
  carregaBases();
};
$('#grade').onclick = async (e) => {
  const ab = e.target.closest('[data-abrir]'); if (ab) return api('/api/abrir', { alvo: ab.dataset.abrir });
  const ir = e.target.closest('[data-irbase]');
  if (ir) { const g = ir.closest('.grupo-rel'); alternaRel(g, false); const c = [...g.querySelectorAll('.base')].find((x) => x.dataset.id === ir.dataset.irbase); if (c) { c.scrollIntoView({ behavior: 'smooth', block: 'center' }); c.classList.add('destaque'); setTimeout(() => c.classList.remove('destaque'), 1600); } return; }
  const tg = e.target.closest('[data-reltoggle]');
  if (tg && !e.target.closest('select, input, button')) return alternaRel(tg.closest('.grupo-rel'));
  const card = e.target.closest('.base'); if (!card) return;
  const b = E.bases.find((x) => x.id === card.dataset.id); if (!b) return;
  if (e.target.closest('[data-dbpasta]')) {
    try {
      const r = await api('/api/escolher', { tipo: 'pasta', titulo: `Pasta do DBAccess de ${b.id} (onde está o dbaccess64.exe)`, inicial: (b.dbaccess && b.dbaccess.dir) || b.dbManual || b.raiz });
      if (!r.caminho) return;
      await api('/api/bases/dbaccess', { id: b.id, dir: r.caminho });
      toast(`DBAccess de ${b.id}: ${r.caminho}`); carregaBases();
    } catch (x) { toast(x.message, 'err'); }
    return;
  }
  if (e.target.closest('[data-dbauto]')) {
    await api('/api/bases/dbaccess', { id: b.id, dir: '' }).catch((x) => toast(x.message, 'err'));
    return carregaBases();
  }
  if (e.target.closest('[data-wapar]')) return abreParametros(b);
  const pg = e.target.closest('[data-prog]');
  if (pg) return abrirPrograma(b, pg.dataset.prog, false);
  if (e.target.closest('[data-progabrir]')) return abrirPrograma(b, card.querySelector('[data-proglivre]').value, true);
  const ini = e.target.closest('[data-ini]');
  if (ini) return abreIni(b, ini.dataset.ini);
  const bt = e.target.closest('[data-acao]'); if (!bt) return;
  const a = ACOES[bt.dataset.acao];
  let appLocal = '', versao = '';
  if (bt.dataset.acao === 'binarios') { const o = await pedeOrigemBin(b); if (o === null) return; ({ appLocal, versao } = o); }
  else if (bt.dataset.acao === 'rpo') { const o = await pedeOrigemRpo(b); if (o === null) return; versao = o; }
  else if (a.conf && !confirm(a.conf(b))) return;
  try { await api('/api/bases/acao', { id: b.id, acao: bt.dataset.acao, appLocal, versao }); E.jobDesde = 0; $('#jobLog').innerHTML = ''; mostraJob(); carregaBases(); }
  catch (x) { toast(x.message, 'err'); }
};
