// Aba Erros: lista e detalhe dos erro_*.log do Protheus (dados de app/servidor/erros.ts).
import { $, api, esc, ic, store, toast } from './comum.ts';

interface Ponto { funcao: string; fonte: string; linha: number }
interface ItemErro extends Ponto { base: string; nome: string; bytes: number; data: string; mensagem: string; meu: Ponto | null }

// O que cada mensagem costuma significar. São pistas, não diagnóstico.
const PISTAS: [RegExp, (m: RegExpExecArray) => string][] = [
  [/alias does not exist:?\s*(\w+)?/i, (m) => `O alias ${m[1] || ''} não estava aberto quando a linha rodou. Costuma faltar DbSelectArea("${m[1] || 'XXX'}") antes do uso, o alias ter sido fechado antes, ou a tabela não existir no dicionário (SX2) desta base.`],
  [/work area not in use/i, () => 'O programa usou uma área de trabalho sem nenhuma tabela aberta. Veja se a área atual foi fechada (DbCloseArea) ou se faltou selecionar a tabela antes da chamada.'],
  [/variable does not exist:?\s*(\w+)?/i, (m) => `A variável ${m[1] || ''} não existe nesse ponto. Confira se foi declarada, o nome, e se é uma Private/Public criada por uma rotina que não passou por aqui.`],
  [/array out of bounds/i, () => 'O programa acessou uma posição que o array não tem. Confira o tamanho dele nas variáveis da função abaixo.'],
  [/type mismatch/i, () => 'Operação entre tipos diferentes (ex.: texto com número, ou NIL). Confira o tipo entre parênteses nas variáveis: C, N, D, L, A, O ou U (NIL).'],
  [/invalid field name in alias/i, () => 'O campo não existe na tabela aberta. Confira o nome e se o dicionário (SX3) e o banco desta base estão atualizados.'],
  [/(invalid procedure call|cannot find (function|method)|function .* not found)/i, () => 'A função ou o método não está no RPO desta base. Confira se o fonte foi compilado neste ambiente.'],
];
const pista = (msg: string): string => { for (const [re, f] of PISTAS) { const m = re.exec(msg || ''); if (m) return f(m); } return ''; };

const chave = (e: { base: string; nome: string }) => `${e.base}|${e.nome}`;
const dataHora = (iso: string) => { const d = new Date(iso); return isNaN(+d) ? iso : d.toLocaleString('pt-BR', { dateStyle: 'short', timeStyle: 'medium' }); };
const local = (p: Ponto) => `${p.funcao} (${p.fonte}) linha ${p.linha}`;
const visivel = () => !$('#abaErros').classList.contains('escondido');
let lista: ItemErro[] = [], total = 0, pastas: { base: string; pasta: string }[] = [], aberto = '', detalhe: any = null, conhecidos: Set<string> | null = null, lendo = false, pedido = 0;

function marcaVistos() {
  if (lista.length) store.set('errosVisto', lista[0].data);
  $('#contErros').textContent = '';
}
function contaNovos() {
  const visto = store.get('errosVisto', '');
  const n = lista.filter((e) => e.data > visto).length;
  $('#contErros').textContent = n || '';
}

function desenhaLista() {
  const bases = [...new Set(pastas.map((p) => p.base))];
  const sel = $('#errBase'), atual = sel.value;
  sel.innerHTML = '<option value="">Todas as bases</option>' + bases.map((b) => `<option ${b === atual ? 'selected' : ''}>${esc(b)}</option>`).join('');
  sel.classList.toggle('escondido', bases.length < 2);
  const q = $('#errBusca').value.trim().toLowerCase();
  const vis = lista.filter((e) => (!sel.value || e.base === sel.value) && (!q || [e.mensagem, e.funcao, e.fonte, e.nome, e.meu?.funcao, e.meu?.fonte].join(' ').toLowerCase().includes(q)));
  $('#errInfo').textContent = total > lista.length ? `mostrando os ${lista.length} mais recentes de ${total}` : `${total} erro(s)`;
  $('#errLista').innerHTML = vis.map((e) => {
    const onde = e.meu || e;
    return `<button class="err-item ${chave(e) === aberto ? 'atual' : ''}" data-erro="${esc(chave(e))}"><b>${esc(e.mensagem || '(sem mensagem)')}</b>
      <span>${onde.funcao ? esc(local(onde)) : esc(e.nome)}</span><small>${esc(dataHora(e.data))}${bases.length > 1 ? ' · ' + esc(e.base) : ''}</small></button>`;
  }).join('') || `<p class="mut err-nada">${lista.length ? 'Nada com esse filtro.' : pastas.length ? 'Nenhum erro gravado. Quando o Protheus gerar um, ele aparece aqui sozinho.' : 'Nenhuma base encontrada. Escolha a pasta em "Minhas bases".'}</p>`;
  if (!aberto) $('#errDetalhe').innerHTML = '<div class="vazio mut">Escolha um erro na lista.</div>';
}

function secaoHtml(s, i, q) {
  const nomes = { publicas: 'Variáveis públicas', arquivos: 'Tabelas abertas', funcao: 'Variáveis de ' + s.titulo, interno: 'Janela de erro: ' + s.titulo };
  const linhas = q ? s.linhas.filter((l) => l.toLowerCase().includes(q)) : s.linhas;
  if (q && !linhas.length) return '';
  const meu = detalhe.meu && s.titulo === `${detalhe.meu.funcao}(${detalhe.meu.fonte})`;
  return `<details class="err-sec" data-sec="${i}" ${q || meu ? 'open' : ''}><summary>${ic('chev')}${esc(nomes[s.tipo] || s.titulo)}<span class="selo">${linhas.length}</span></summary><pre>${linhas.length ? linhas.map(esc).join('\n') : '(vazio)'}</pre></details>`;
}
function desenhaSecoes() {
  const q = $('#errProcura').value.trim().toLowerCase();
  // primeiro as funções (a mais próxima do erro antes), depois tabelas e públicas; a janela de erro por último
  const ordem = { funcao: 0, arquivos: 1, publicas: 2, interno: 3 };
  const ss = detalhe.secoes.map((s, i) => ({ s, i })).sort((a, b) => ordem[a.s.tipo] - ordem[b.s.tipo] || b.i - a.i);
  const amb = detalhe.ambiente.filter((x) => !q || `${x.k} ${x.v}`.toLowerCase().includes(q));
  $('#errSecoes').innerHTML = (ss.map(({ s, i }) => secaoHtml(s, i, q)).join('')
    + (amb.length ? `<details class="err-sec" ${q ? 'open' : ''}><summary>${ic('chev')}Ambiente e versões<span class="selo">${amb.length}</span></summary><dl class="resumo">${amb.map((x) => `<dt>${esc(x.k)}</dt><dd>${esc(x.v)}</dd>`).join('')}</dl></details>` : ''))
    || '<p class="mut">Nada encontrado neste log.</p>';
}
function desenhaDetalhe() {
  const d = detalhe, p = pista(d.mensagem);
  $('#errDetalhe').innerHTML = `
    <h2 class="err-msg">${esc(d.mensagem || '(sem mensagem)')}</h2>
    <div class="err-sub">${esc(d.quando)} · base ${esc(d.base)} · ${esc(d.usuario)} em ${esc(d.maquina)}</div>
    ${d.meu ? `<div class="err-onde"><span class="rot">No seu fonte</span><b>${esc(d.meu.fonte)}, linha ${d.meu.linha}</b><span>${esc(d.meu.funcao)} · compilado em ${esc(d.meu.compilado)}</span></div>` : ''}
    ${p ? `<p class="err-pista">${esc(p)}</p>` : ''}
    ${d.pilha.length ? `<span class="rot">Pilha de chamadas</span><ol class="err-pilha">${d.pilha.map((x, i) => `<li class="${/^U_/i.test(x.funcao) ? 'meu' : ''}"><b>${esc(x.funcao)}</b><span>${esc(x.fonte)} : ${x.linha}</span><small>${i ? 'compilado' : 'erro aqui · compilado'} ${esc(x.compilado)}</small></li>`).join('')}</ol>` : ''}
    <div class="acoes"><button class="btn" data-err="copiar">Copiar resumo</button><button class="btn" data-err="arquivo">Abrir o log</button><button class="btn" data-err="pasta">Abrir a pasta</button></div>
    <input type="text" id="errProcura" placeholder="Procurar neste log: variável, campo, tabela…" spellcheck="false">
    <div id="errSecoes"></div>
    <div class="err-sub mono">${esc(d.caminho)}</div>`;
  let t; $('#errProcura').oninput = () => { clearTimeout(t); t = setTimeout(desenhaSecoes, 150); };
  desenhaSecoes();
}
async function abre(k: string) {
  const e = lista.find((x) => chave(x) === k); if (!e) return;
  const meuPedido = ++pedido; aberto = k; detalhe = null; desenhaLista();
  $('#errDetalhe').innerHTML = '<div class="vazio mut">Lendo o log…</div>';
  try {
    const d = await api('/api/erros/ler', { base: e.base, nome: e.nome });
    if (meuPedido !== pedido) return; // clicou em outro enquanto este carregava
    detalhe = d; desenhaDetalhe();
  } catch (x) {
    if (meuPedido === pedido) $('#errDetalhe').innerHTML = `<div class="vazio err">${esc(x.message)}</div>`;
  }
}

export async function atualizar(reler = false) {
  if (lendo) return; lendo = true;
  try {
    const r = await api('/api/erros' + (reler ? '?reler=1' : ''));
    lista = r.erros || []; total = r.total; pastas = r.pastas || [];
    const antes = conhecidos;
    const novos = antes ? lista.filter((e) => !antes.has(chave(e))) : [];
    conhecidos = new Set(lista.map(chave));
    if (novos.length) toast(`Novo erro em ${novos[0].base}: ${novos[0].mensagem}`, 'err');
    if (visivel()) { desenhaLista(); marcaVistos(); if (!aberto && lista.length) abre(chave(lista[0])); }
    else contaNovos();
  } catch (e) { if (reler || visivel()) toast(`Falha ao ler os erros: ${e.message}`, 'err'); }
  finally { lendo = false; }
}
function copiar() {
  const d = detalhe;
  const txt = [d.mensagem, `${d.quando} · base ${d.base}`, '', ...d.pilha.map((p, i) => (i ? '  chamado por ' : '  em ') + local(p)), '', d.caminho].join('\n');
  navigator.clipboard.writeText(txt).then(() => toast('Resumo copiado.'), () => toast('O navegador não deixou copiar.', 'err'));
}

$('#errLista').onclick = (e) => { const b = e.target.closest('[data-erro]'); if (b) abre(b.dataset.erro); };
$('#errDetalhe').onclick = (e) => {
  const b = e.target.closest('[data-err]'); if (!b || !detalhe) return;
  if (b.dataset.err === 'copiar') return copiar();
  api('/api/abrir', { alvo: b.dataset.err === 'pasta' ? detalhe.pasta : detalhe.caminho }).catch((x) => toast(x.message, 'err'));
};
$('#errBusca').oninput = desenhaLista;
$('#errBase').onchange = desenhaLista;
$('#errReler').onclick = () => atualizar(true);
export const mostrar = () => atualizar(false);
