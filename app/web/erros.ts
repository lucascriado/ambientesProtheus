// Aba Erros: lista e detalhe dos erro_*.log do Protheus (dados de app/servidor/erros.ts).
import { $, api, esc, ic, store, toast } from './comum.ts';

interface Ponto { funcao: string; fonte: string; linha: number; compilado?: string }
interface ItemErro extends Ponto { base: string; nome: string; bytes: number; data: string; mensagem: string; meu: Ponto | null }
interface Pista { categoria: string; titulo: string; resumo: string; conferir: string[] }

// O que cada mensagem costuma significar. São pistas, não diagnóstico.
const PISTAS: [RegExp, (m: RegExpExecArray) => Pista][] = [
  [/alias does not exist:?\s*(\w+)?/i, (m) => ({
    categoria: 'Tabela / Alias',
    titulo: m[1] ? `Alias ${m[1]} não estava aberto` : 'Alias não estava aberto',
    resumo: `A rotina tentou acessar o alias ${m[1] ? `<code>${esc(m[1])}</code>` : 'indicado'} antes de abri-lo ou depois de ele ter sido fechado.`,
    conferir: [
      `Faltou <code>DbSelectArea("${esc(m[1] || 'XXX')}")</code> ou <code>ChkFile()</code> antes do uso.`,
      'O alias foi fechado antes (<code>DbCloseArea()</code>) ou não existe no dicionário (SX2) desta base.',
    ],
  })],
  [/work area not in use/i, () => ({
    categoria: 'Área de trabalho',
    titulo: 'Nenhuma tabela selecionada na área atual',
    resumo: 'Uma operação de banco/registro (como <code>MsUnlock()</code>, <code>RecLock()</code>, <code>DbSkip()</code> ou leitura de campo) rodou sem uma área de trabalho ativa.',
    conferir: [
      'Confira se a tabela foi selecionada antes com <code>DbSelectArea()</code> ou referenciada via <code>(cAlias)-></code>.',
      'Veja se a área atual foi fechada por outra rotina chamada antes desta linha.',
    ],
  })],
  [/variable does not exist:?\s*(\w+)?/i, (m) => ({
    categoria: 'Variável',
    titulo: m[1] ? `Variável ${m[1]} não declarada` : 'Variável inexistente no escopo',
    resumo: `A variável ${m[1] ? `<code>${esc(m[1])}</code>` : 'usada na linha'} não existe neste ponto da execução.`,
    conferir: [
      'Verifique a grafia e se foi declarada como <code>Local</code>, <code>Private</code> ou <code>Public</code>.',
      'Se for uma <code>Private</code>/<code>Public</code> de outra rotina, confira se o fluxo que a cria rodou antes.',
    ],
  })],
  [/array out of bounds/i, () => ({
    categoria: 'Array',
    titulo: 'Índice fora do tamanho do array',
    resumo: 'O código acessou uma posição menor que 1 ou maior que <code>Len(aArray)</code>.',
    conferir: [
      'Inspecione as variáveis do tipo <code>A</code> abaixo para ver se o array está vazio ou menor que o esperado.',
      'Confira o limite do laço (<code>For</code>) ou o retorno de <code>aScan()</code> (que devolve <code>0</code> quando não acha).',
    ],
  })],
  [/type mismatch/i, () => ({
    categoria: 'Tipo de dado',
    titulo: 'Operação entre tipos incompatíveis',
    resumo: 'O programa tentou somar, comparar ou concatenar valores de tipos diferentes (muito comum com <code>NIL</code> ou texto + número).',
    conferir: [
      'Procure nas variáveis abaixo qualquer valor <code>U</code> (<code>NIL</code>) ou com tipo diferente do esperado (<code>C</code>, <code>N</code>, <code>D</code>, <code>L</code>, <code>A</code>, <code>O</code>).',
      'Confira se alguma função chamada antes retornou <code>NIL</code> em vez de caractere/número.',
    ],
  })],
  [/invalid field name in alias/i, () => ({
    categoria: 'Dicionário / Campo',
    titulo: 'Campo não existe na tabela aberta',
    resumo: 'O código referenciou um campo que não faz parte da estrutura atual do alias selecionado.',
    conferir: [
      'Confira o nome do campo e se o alias selecionado é realmente a tabela esperada.',
      'Verifique se o dicionário (SX3) e a estrutura física no banco desta base estão atualizados (UPDDISTR).',
    ],
  })],
  [/(invalid procedure call|cannot find (function|method)|function .* not found)/i, () => ({
    categoria: 'RPO / Função',
    titulo: 'Função ou método não encontrado no RPO',
    resumo: 'A função ou método chamado não está compilado no RPO desta base (ou não existe nessa versão/classe).',
    conferir: [
      'Confira se o fonte foi compilado no ambiente correto e se o RPO custom está carregado.',
      'Para métodos de classe, confira se o objeto abaixo não é de outro tipo ou <code>NIL</code>.',
    ],
  })],
  [/stack depth overflow/i, () => ({
    categoria: 'Recursão',
    titulo: 'Estouro de pilha de chamadas',
    resumo: 'Uma sequência de funções ficou chamando a si mesma em loop até estourar o limite da pilha.',
    conferir: [
      'Veja na pilha de chamadas abaixo qual função se repete em ciclo e confira a condição de parada.',
    ],
  })],
  [/division by zero/i, () => ({
    categoria: 'Cálculo',
    titulo: 'Divisão por zero',
    resumo: 'O divisor avaliou como <code>0</code> na expressão desta linha.',
    conferir: [
      'Confira as variáveis numéricas (<code>N</code>) abaixo para achar qual chegou zerada.',
    ],
  })],
];
const pista = (msg: string): Pista | null => { for (const [re, f] of PISTAS) { const m = re.exec(msg || ''); if (m) return f(m); } return null; };

const TIPOS_ADVPL: Record<string, [nome: string, cls: string]> = {
  C: ['Caractere (texto)', 't-c'],
  N: ['Numérico', 't-n'],
  D: ['Data', 't-d'],
  L: ['Lógico (.T./.F.)', 't-l'],
  A: ['Array', 't-a'],
  O: ['Objeto', 't-o'],
  B: ['Bloco de código', 't-b'],
  U: ['NIL (indefinido)', 't-u'],
};
const RE_VAR = /^\s*(Local|Param|Public|Private|Static)\s+(\d+)\s*:\s*([^\s(]+)\s*\(([A-Z])\)\s*:\s*(.*)$/i;

const chave = (e: { base: string; nome: string }) => `${e.base}|${e.nome}`;
const dataHora = (iso: string) => { const d = new Date(iso); return isNaN(+d) ? iso : d.toLocaleString('pt-BR', { dateStyle: 'short', timeStyle: 'medium' }); };
const tempoRelativo = (iso: string) => {
  const d = new Date(iso); if (isNaN(+d)) return iso;
  const seg = Math.floor((Date.now() - +d) / 1000);
  if (seg >= 0 && seg < 60) return 'agora';
  if (seg >= 60 && seg < 3600) return `há ${Math.floor(seg / 60)} min`;
  const hoje = new Date();
  const mesmoDia = d.getDate() === hoje.getDate() && d.getMonth() === hoje.getMonth() && d.getFullYear() === hoje.getFullYear();
  if (mesmoDia) return `hoje ${d.toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' })}`;
  return d.toLocaleString('pt-BR', { day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' });
};
const formataBytes = (b: number) => b >= 1048576 ? `${(b / 1048576).toFixed(1)} MB` : b >= 1024 ? `${(b / 1024).toFixed(1)} KB` : `${b} B`;
const local = (p: Ponto) => `${p.funcao} (${p.fonte}) linha ${p.linha}`;
const visivel = () => !$('#abaErros').classList.contains('escondido');
const destaca = (txt: string, q: string): string => {
  if (!q) return esc(txt);
  const re = new RegExp(q.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), 'gi');
  let out = '', ult = 0;
  for (const m of txt.matchAll(re)) {
    out += esc(txt.slice(ult, m.index)) + `<mark>${esc(m[0])}</mark>`;
    ult = m.index! + m[0].length;
  }
  return out + esc(txt.slice(ult));
};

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
  $('#errInfo').textContent = q || sel.value
    ? `${vis.length} de ${total} erro(s)`
    : total > lista.length ? `${lista.length} recentes de ${total}` : `${total} erro(s)`;
  $('#errLista').innerHTML = vis.map((e) => {
    const onde = e.meu || e;
    const temLocal = !!onde.fonte && !!onde.linha;
    const isMeu = !!e.meu;
    return `<button class="err-item ${chave(e) === aberto ? 'atual' : ''}" data-erro="${esc(chave(e))}">
      <div class="err-item-topo"><span class="err-dot"></span><b>${esc(e.mensagem || '(sem mensagem)')}</b><time title="${esc(dataHora(e.data))}">${esc(tempoRelativo(e.data))}</time></div>
      <div class="err-item-onde">${temLocal
        ? `<span class="err-chip ${isMeu ? 'meu' : ''}">${esc(onde.fonte)}:${onde.linha}</span><span class="err-fn">${esc(onde.funcao)}</span>`
        : `<span class="err-fn">${esc(e.nome)}</span>`}</div>
      ${bases.length > 1 ? `<div class="err-item-rod"><span class="err-base-tag">${esc(e.base)}</span></div>` : ''}
    </button>`;
  }).join('') || `<p class="mut err-nada">${lista.length ? 'Nada com esse filtro.' : pastas.length ? 'Nenhum erro gravado. Quando o Protheus gerar um, ele aparece aqui sozinho.' : 'Nenhuma base encontrada. Escolha a pasta em "Minhas bases".'}</p>`;
  if (!aberto) $('#errDetalhe').innerHTML = '<div class="vazio mut">Escolha um erro na lista para ver onde quebrou, a causa provável e as variáveis.</div>';
}

function corpoSecao(s: { tipo: string; linhas: string[] }, linhas: string[], q: string): string {
  if (!linhas.length) {
    return `<div class="err-sec-vazio">${s.tipo === 'arquivos' ? 'Nenhuma tabela aberta no momento do erro.' : 'Sem itens nesta seção.'}</div>`;
  }
  if (s.tipo === 'funcao' || s.tipo === 'publicas' || s.tipo === 'interno') {
    const linhasHtml = linhas.map((l) => {
      const m = RE_VAR.exec(l);
      if (!m) return `<div class="var-raw">${destaca(l, q)}</div>`;
      const [, escopo, num, nome, tipoRaw, valorRaw] = m;
      const tipo = tipoRaw.toUpperCase();
      const [tipNome, tipCls] = TIPOS_ADVPL[tipo] || [tipo, 't-o'];
      const valor = valorRaw.trim();
      const vazio = !valor;
      const valorHtml = tipo === 'U' && (vazio || valor.toUpperCase() === 'NIL')
        ? '<span class="var-nil">NIL</span>'
        : vazio
          ? '<span class="var-vazio">(vazio)</span>'
          : destaca(valor, q);
      return `<div class="var-row ${tipo === 'U' ? 'is-nil' : ''}">
        <span class="var-esc">${esc(escopo)} ${esc(num)}</span>
        <span class="var-nome">${destaca(nome, q)}</span>
        <span class="var-tipo ${tipCls}" title="${esc(tipNome)}">${esc(tipo)}</span>
        <span class="var-val">${valorHtml}</span>
      </div>`;
    }).join('');
    return `<div class="var-lista">${linhasHtml}</div>`;
  }
  if (s.tipo === 'arquivos') {
    return `<div class="err-files">${linhas.map((l) => `<div class="err-file-row ${/^\s*(\*|->)/.test(l) ? 'ativo' : ''}">${destaca(l, q)}</div>`).join('')}</div>`;
  }
  return `<pre>${linhas.map((l) => destaca(l, q)).join('\n')}</pre>`;
}

function secaoHtml(s: any, i: number, q: string) {
  const nomes: Record<string, string> = { publicas: 'Variáveis públicas', arquivos: 'Tabelas abertas', funcao: 'Variáveis de ' + s.titulo, interno: 'Janela de erro: ' + s.titulo };
  const linhas = q ? s.linhas.filter((l: string) => l.toLowerCase().includes(q)) : s.linhas;
  if (q && !linhas.length) return '';
  const isMeu = !!(detalhe.meu && s.titulo === `${detalhe.meu.funcao}(${detalhe.meu.fonte})`);
  const isTopo = !!(detalhe.funcao && s.titulo === `${detalhe.funcao}(${detalhe.fonte})`);
  const abrir = !!(q || isMeu || (!detalhe.meu && isTopo));
  return `<details class="err-sec ${isMeu ? 'meu' : ''}" data-sec="${i}" data-titulo="${esc(s.titulo)}" ${abrir ? 'open' : ''}>
    <summary>${ic('chev')}<span class="err-sec-tit">${esc(nomes[s.tipo] || s.titulo)}</span>${isMeu ? '<span class="err-tag meu">seu fonte</span>' : ''}<span class="selo">${linhas.length}</span></summary>
    ${corpoSecao(s, linhas, q)}
  </details>`;
}

function desenhaSecoes() {
  const q = $('#errProcura').value.trim().toLowerCase();
  const ordem: Record<string, number> = { funcao: 0, arquivos: 1, publicas: 2, interno: 3 };
  const todas = detalhe.secoes.map((s: any, i: number) => ({ s, i })).sort((a: any, b: any) => ordem[a.s.tipo] - ordem[b.s.tipo] || b.i - a.i);
  const principais = todas.filter((x: any) => x.s.tipo !== 'interno');
  const internos = todas.filter((x: any) => x.s.tipo === 'interno');
  const amb = detalhe.ambiente.filter((x: any) => !q || `${x.k} ${x.v}`.toLowerCase().includes(q));

  const htmlPrincipais = principais.map(({ s, i }: any) => secaoHtml(s, i, q)).join('');
  const htmlAmb = amb.length
    ? `<details class="err-sec" ${q ? 'open' : ''}><summary>${ic('chev')}<span class="err-sec-tit">Ambiente e versões</span><span class="selo">${amb.length}</span></summary><dl class="resumo">${amb.map((x: any) => `<dt>${destaca(x.k, q)}</dt><dd>${destaca(x.v, q)}</dd>`).join('')}</dl></details>`
    : '';
  const htmlInternosItens = internos.map(({ s, i }: any) => secaoHtml(s, i, q)).join('');
  const htmlInternos = htmlInternosItens
    ? `<details class="err-internos" ${q ? 'open' : ''}><summary>${ic('chev')}<span>Interno da janela de erro (ERRORDIALOG)</span><span class="selo">${internos.length}</span></summary><div class="err-internos-lista">${htmlInternosItens}</div></details>`
    : '';

  const corpo = htmlPrincipais + htmlAmb + htmlInternos;
  $('#errSecoes').innerHTML = corpo || '<p class="mut err-nada">Nada encontrado neste log com esse termo.</p>';
}

function cardLocal(rotulo: string, p: Ponto, destaque: 'meu' | 'estouro', temVars: boolean): string {
  return `<div class="err-onde ${destaque}">
    <div class="err-onde-topo"><span class="rot">${esc(rotulo)}</span>${temVars ? `<button class="err-ir-vars" data-irsec="${esc(`${p.funcao}(${p.fonte})`)}">Ver variáveis ↓</button>` : ''}</div>
    <div class="err-onde-linha"><b>${esc(p.fonte)}</b><span class="err-linha-badge">linha ${p.linha}</span></div>
    <span class="err-onde-sub"><code>${esc(p.funcao)}</code>${p.compilado ? ` · compilado em ${esc(p.compilado)}` : ''}</span>
  </div>`;
}

function desenhaDetalhe() {
  const d = detalhe;
  const p = pista(d.mensagem);
  const env = (d.ambiente || []).find((x: any) => /^environment$/i.test(x.k))?.v || '';
  const titulosSec = new Set((d.secoes || []).map((s: any) => s.titulo));
  const topo = d.pilha?.[0] || (d.fonte ? { funcao: d.funcao, fonte: d.fonte, linha: d.linha, compilado: d.compilado } : null);
  const meuIgualTopo = !!(d.meu && topo && d.meu.funcao === topo.funcao && d.meu.fonte === topo.fonte && d.meu.linha === topo.linha);

  let locaisHtml = '';
  if (d.meu && meuIgualTopo) {
    locaisHtml = `<div class="err-locais">${cardLocal('No seu fonte · ponto do erro', d.meu, 'meu', titulosSec.has(`${d.meu.funcao}(${d.meu.fonte})`))}</div>`;
  } else if (d.meu && topo) {
    locaisHtml = `<div class="err-locais duplo">
      ${cardLocal('No seu fonte (origem)', d.meu, 'meu', titulosSec.has(`${d.meu.funcao}(${d.meu.fonte})`))}
      ${cardLocal('Onde o erro estourou', topo, 'estouro', titulosSec.has(`${topo.funcao}(${topo.fonte})`))}
    </div>`;
  } else if (topo) {
    locaisHtml = `<div class="err-locais">${cardLocal('Onde o erro estourou', topo, 'estouro', titulosSec.has(`${topo.funcao}(${topo.fonte})`))}</div>`;
  }

  const metaChips = [
    d.quando && `<span class="err-meta-chip"><b>Quando</b> ${esc(d.quando)}</span>`,
    d.base && `<span class="err-meta-chip"><b>Base</b> ${esc(d.base)}${env ? ` · ${esc(env)}` : ''}</span>`,
    d.usuario && `<span class="err-meta-chip"><b>Usuário</b> ${esc(d.usuario)}</span>`,
    d.maquina && `<span class="err-meta-chip"><b>Máquina</b> ${esc(d.maquina)}</span>`,
    d.thread && `<span class="err-meta-chip mono">Thread #${esc(d.thread)}</span>`,
  ].filter(Boolean).join('');

  $('#errDetalhe').innerHTML = `
    <div class="err-hero">
      <div class="err-hero-topo">
        <div class="err-hero-tit">
          <div class="err-badges">
            <span class="err-badge-erro">${ic('alerta')}${esc(p ? p.categoria : 'Erro de execução')}</span>
          </div>
          <h2 class="err-msg">${esc(d.mensagem || '(sem mensagem)')}</h2>
        </div>
        <div class="err-hero-acoes">
          <button class="btn peq" data-err="copiar" title="Copiar mensagem, origem e pilha">${ic('copiar')}Copiar resumo</button>
          <button class="btn peq" data-err="arquivo" title="Abrir arquivo .log completo">${ic('ini')}Abrir log</button>
          <button class="btn peq" data-err="pasta" title="Abrir pasta fw_error_log no Explorer">${ic('pasta')}Pasta</button>
        </div>
      </div>
      <div class="err-meta">${metaChips}</div>
    </div>

    ${locaisHtml}

    ${p ? `<div class="err-pista-box">
      <div class="err-pista-ico">${ic('dica')}</div>
      <div class="err-pista-corpo">
        <div class="err-pista-tit">${esc(p.titulo)}</div>
        <p>${p.resumo}</p>
        ${p.conferir.length ? `<ul class="err-pista-lista">${p.conferir.map((c) => `<li>${c}</li>`).join('')}</ul>` : ''}
      </div>
    </div>` : ''}

    ${d.pilha.length ? `<div class="err-bloco">
      <div class="err-bloco-cab"><span class="rot">Pilha de chamadas</span><span class="mut err-bloco-dica">do ponto do erro até quem chamou</span></div>
      <ol class="err-pilha">${d.pilha.map((x: Ponto, i: number) => {
        const isMeu = /^U_/i.test(x.funcao);
        const secKey = `${x.funcao}(${x.fonte})`;
        const temVars = titulosSec.has(secKey);
        return `<li class="${isMeu ? 'meu' : ''} ${i === 0 ? 'topo' : ''} ${temVars ? 'clicavel' : ''}" ${temVars ? `data-irsec="${esc(secKey)}" title="Clique para ver as variáveis de ${esc(x.funcao)}"` : ''}>
          <span class="err-passo">${i + 1}</span>
          <div class="err-pilha-fn">
            <b>${esc(x.funcao)}</b>
            ${i === 0 ? '<span class="err-tag erro">erro aqui</span>' : ''}
            ${isMeu ? '<span class="err-tag meu">seu fonte</span>' : ''}
          </div>
          <span class="err-pilha-loc">${esc(x.fonte)}<b>:${x.linha}</b></span>
          <small>${x.compilado ? `compilado ${esc(x.compilado)}` : ''}</small>
        </li>`;
      }).join('')}</ol>
    </div>` : ''}

    <div class="err-bloco">
      <div class="err-inspec-topo">
        <span class="rot">Inspeção do log</span>
        <div class="campo-busca err-procura-wrap">${ic('busca')}<input type="text" id="errProcura" placeholder="Procurar neste log: variável, valor, campo, tabela…" spellcheck="false"></div>
      </div>
      <div id="errSecoes"></div>
    </div>

    <div class="err-rodape-arq">
      <span class="mono" title="${esc(d.caminho)}">${esc(d.caminho)}</span>
      ${d.bytes ? `<span class="selo">${esc(formataBytes(d.bytes))}</span>` : ''}
    </div>`;
  let t: ReturnType<typeof setTimeout>;
  $('#errProcura').oninput = () => { clearTimeout(t); t = setTimeout(desenhaSecoes, 150); };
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
  } catch (x: any) {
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
  } catch (e: any) { if (reler || visivel()) toast(`Falha ao ler os erros: ${e.message}`, 'err'); }
  finally { lendo = false; }
}
function copiar() {
  const d = detalhe;
  const txt = [d.mensagem, `${d.quando} · base ${d.base}`, '', ...d.pilha.map((p: Ponto, i: number) => (i ? '  chamado por ' : '  em ') + local(p)), '', d.caminho].join('\n');
  navigator.clipboard.writeText(txt).then(() => toast('Resumo copiado.'), () => toast('O navegador não deixou copiar.', 'err'));
}

$('#errLista').onclick = (e: MouseEvent) => { const b = (e.target as HTMLElement).closest<HTMLElement>('[data-erro]'); if (b) abre(b.dataset.erro!); };
$('#errDetalhe').onclick = (e: MouseEvent) => {
  const ir = (e.target as HTMLElement).closest<HTMLElement>('[data-irsec]');
  if (ir) {
    const sec = [...$('#errSecoes').querySelectorAll('details.err-sec')].find((el: HTMLElement) => el.dataset.titulo === ir.dataset.irsec) as HTMLDetailsElement | undefined;
    if (sec) {
      const pai = sec.closest('details.err-internos') as HTMLDetailsElement | null;
      if (pai) pai.open = true;
      sec.open = true;
      sec.scrollIntoView({ behavior: 'smooth', block: 'center' });
      sec.classList.add('pisca'); setTimeout(() => sec.classList.remove('pisca'), 1200);
    }
    return;
  }
  const b = (e.target as HTMLElement).closest<HTMLElement>('[data-err]'); if (!b || !detalhe) return;
  if (b.dataset.err === 'copiar') return copiar();
  api('/api/abrir', { alvo: b.dataset.err === 'pasta' ? detalhe.pasta : detalhe.caminho }).catch((x) => toast(x.message, 'err'));
};
$('#errBusca').oninput = desenhaLista;
$('#errBase').onchange = desenhaLista;
$('#errReler').onclick = () => atualizar(true);
export const mostrar = () => atualizar(false);
