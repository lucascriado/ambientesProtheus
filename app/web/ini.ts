// Editor de appserver.ini e dbaccess.ini.
import { $, $$, api, arr, esc, toast } from './comum.ts';
import { E, type Base } from './estado.ts';
import { carregaBases } from './bases.ts';
import { mostraJob } from './job.ts';

// ---------------------------------------------------------------- editor de INI
interface Edicao { b: Base; qual: string; hash: string; original: string; info: any }
let ed: Edicao | null = null; // { b, qual, hash, original, info }
const iniTxt = $('#iniTxt');
const realcaIni = (t) => t.split('\n').map((l) => {
  if (/^\s*[;#]/.test(l)) return `<span class="h-com">${esc(l)}</span>`;
  let m = l.match(/^(\s*)(\[[^\]]*\])(.*)$/);
  if (m) return esc(m[1]) + `<span class="h-sec">${esc(m[2])}</span><span class="h-com">${esc(m[3])}</span>`;
  m = l.match(/^(\s*)([^=]+?)(\s*=\s*)(.*)$/);
  if (m) return esc(m[1]) + `<span class="h-key">${esc(m[2])}</span><span class="h-eq">${esc(m[3])}</span><span class="h-val">${esc(m[4])}</span>`;
  return esc(l);
}).join('\n') + '\n\n';
const iniSujo = () => !!ed && iniTxt.value !== ed.original;
function iniDesenha() {
  $('#iniPre').innerHTML = realcaIni(iniTxt.value);
  const n = iniTxt.value.split('\n').length;
  $('#iniGut').textContent = Array.from({ length: n }, (_, i) => i + 1).join('\n') + '\n\n';
  iniRolar();
  if (!ed) return;
  const sujo = iniSujo();
  $('#iniInfo').innerHTML = `${sujo ? '<span class="sujo">● alterado, não salvo</span> · ' : ''}${n} linhas · ${esc((ed.info.codificacao || '').toUpperCase())} · fim de linha ${esc((ed.info.eol || '').toUpperCase())} · cada gravação guarda uma cópia <span style="font-family:var(--mono)">.bak_editor_&lt;data&gt;</span>`;
  $('#iniSalvar').disabled = !sujo; $('#iniDesfazer').disabled = !sujo;
  const podeReiniciar = ed.b.modo !== 'parado' && !(E.jobAtivo && E.jobAtivo.rodando);
  $('#iniSalvarReiniciar').classList.toggle('escondido', ed.b.modo === 'parado');
  $('#iniSalvarReiniciar').disabled = !sujo || !podeReiniciar;
}
function iniRolar() { $('#iniPre').scrollTop = iniTxt.scrollTop; $('#iniPre').scrollLeft = iniTxt.scrollLeft; $('#iniGut').scrollTop = iniTxt.scrollTop; }
iniTxt.addEventListener('input', iniDesenha);
iniTxt.addEventListener('scroll', iniRolar);
export async function abreIni(b: Base, qual: string) {
  if (iniSujo() && !confirm('Descartar as alterações não salvas?')) return;
  const d = $('#dlgIni');
  try {
    const r = await api('/api/bases/ini/ler', { id: b.id, qual });
    ed = { b, qual, hash: r.hash, original: r.texto.replace(/\r\n/g, '\n'), info: r };
    iniTxt.value = ed.original;
    $('#iniTitulo').innerHTML = `Configuração de ${esc(b.id)}<small>${b.modo === 'parado' ? 'base parada: as mudanças valem na próxima subida' : 'base no ar: as mudanças só valem depois de reiniciar'}</small>`;
    $('#iniCaminho').textContent = r.caminho; $('#iniCaminho').title = r.caminho;
    $$('#iniAbas button').forEach((x) => { x.classList.toggle('atual', x.dataset.qual === qual); x.disabled = x.dataset.qual === 'dbaccess' && !r.temDbaccess; });
    const bk = arr(r.backups);
    $('#iniVersoes').innerHTML = `<option value="">${bk.length ? `Versões anteriores (${bk.length})…` : 'Nenhuma versão anterior'}</option>` + bk.map((x) => `<option value="${esc(x.nome)}">${esc(x.data)} · ${esc(x.nome)}</option>`).join('');
    $('#iniBusca').value = '';
    iniDesenha(); iniTxt.scrollTop = 0; iniTxt.scrollLeft = 0; iniRolar();
    if (!d.open) d.showModal();
    iniTxt.focus(); iniTxt.setSelectionRange(0, 0);
  } catch (x) { toast(x.message, 'err'); }
}
async function iniSalva(reiniciar: boolean) {
  if (!ed || !iniSujo()) return;
  try {
    const r = await api('/api/bases/ini/gravar', { id: ed.b.id, qual: ed.qual, texto: iniTxt.value, hash: ed.hash });
    ed.hash = r.hash; ed.original = iniTxt.value;
    const bk = arr(r.backups);
    $('#iniVersoes').innerHTML = `<option value="">Versões anteriores (${bk.length})…</option>` + bk.map((x) => `<option value="${esc(x.nome)}">${esc(x.data)} · ${esc(x.nome)}</option>`).join('');
    iniDesenha();
    toast(`${ed.qual}.ini salvo. Cópia anterior: ${r.backup}`);
    if (reiniciar) {
      const id = ed.b.id; $('#dlgIni').close(); ed = null;
      await api('/api/bases/acao', { id, acao: 'reiniciar', appLocal: '', versao: '' });
      E.jobDesde = 0; $('#jobLog').innerHTML = ''; mostraJob(); carregaBases();
    } else if (ed.b.modo !== 'parado') toast('A base está no ar: reinicie para a mudança valer.');
  } catch (x) { toast(x.message, 'err'); }
}
$('#iniSalvar').onclick = () => iniSalva(false);
$('#iniSalvarReiniciar').onclick = () => iniSalva(true);
$('#iniDesfazer').onclick = () => { if (ed && confirm('Voltar ao conteúdo que está gravado no disco?')) { iniTxt.value = ed.original; iniDesenha(); } };
$('#iniAbas').onclick = (e) => { const x = e.target.closest('[data-qual]'); if (x && ed && x.dataset.qual !== ed.qual && !x.disabled) abreIni(ed.b, x.dataset.qual); };
$('#iniPasta').onclick = () => ed && api('/api/abrir', { alvo: ed.info.caminho.replace(/\\[^\\]+$/, '') });
const fechaIni = () => { if (iniSujo() && !confirm('Fechar sem salvar as alterações?')) return false; $('#dlgIni').close(); ed = null; return true; };
$('#iniFechar').onclick = fechaIni;
$('#dlgIni').addEventListener('cancel', (e) => { e.preventDefault(); fechaIni(); });
$('#dlgIni').addEventListener('keydown', (e) => { if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 's') { e.preventDefault(); iniSalva(false); } });
$('#iniVersoes').onchange = async () => {
  const nome = $('#iniVersoes').value; if (!nome || !ed) return;
  $('#iniVersoes').value = '';
  if (iniSujo() && !confirm('Substituir o que está no editor pela versão escolhida?')) return;
  try {
    const r = await api('/api/bases/ini/backup', { id: ed.b.id, qual: ed.qual, nome });
    iniTxt.value = r.texto.replace(/\r\n/g, '\n'); iniDesenha();
    toast(`Versão ${nome} carregada no editor. Salve para restaurá-la.`);
  } catch (x) { toast(x.message, 'err'); }
};
$('#iniBusca').addEventListener('keydown', (e) => {
  if (e.key !== 'Enter') return; e.preventDefault();
  const q = $('#iniBusca').value.toLowerCase(); if (!q) return;
  const t = iniTxt.value.toLowerCase();
  let i = t.indexOf(q, iniTxt.selectionEnd); if (i < 0) i = t.indexOf(q);
  if (i < 0) return toast(`"${$('#iniBusca').value}" não encontrado.`, 'err');
  iniTxt.focus(); iniTxt.setSelectionRange(i, i + q.length);
  const linha = iniTxt.value.slice(0, i).split('\n').length - 1, lh = parseFloat(getComputedStyle(iniTxt).lineHeight) || 21;
  iniTxt.scrollTop = Math.max(0, linha * lh - iniTxt.clientHeight / 3); iniRolar();
});
