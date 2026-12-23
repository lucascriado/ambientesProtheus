// Verificação e aplicação de atualizações do app (botão na barra lateral + diálogo de novidades).
import { $, api, esc, ic, toast } from './comum.ts';

interface CommitInfo { hash: string; data: string; autor: string; msg: string }
interface EstadoUpd {
  estado: 'atualizado' | 'desatualizado' | 'sem-git' | 'erro';
  verificadoEm: string;
  branch: string;
  repoUrl: string;
  local: CommitInfo | null;
  remoto: CommitInfo | null;
  atras: number;
  adiante: number;
  sujo: boolean;
  podeAtualizar: boolean;
  novos: CommitInfo[];
  aviso: string;
  erro: string;
}

let ultimo: EstadoUpd | null = null;
let verificando = false;
let aplicando = false;
let aplicadoInfo: { antes: string; depois: string; precisaReiniciar: boolean; mensagem: string } | null = null;
let avisouHash = '';

const formataData = (iso: string) => {
  if (!iso) return '';
  const d = new Date(iso);
  return isNaN(+d) ? iso : d.toLocaleString('pt-BR', { day: '2-digit', month: '2-digit', year: 'numeric', hour: '2-digit', minute: '2-digit' });
};

function atualizaBotao() {
  const btn = $('#btnAtualizar');
  const lbl = $('#updLabel');
  const badge = $('#updBadge');
  btn.classList.remove('novo', 'ok', 'checando');
  if (verificando && !ultimo) {
    btn.classList.add('checando');
    lbl.textContent = 'Verificando…';
    badge.textContent = '';
    btn.title = 'Verificando se há uma nova versão do app…';
    return;
  }
  if (aplicadoInfo) {
    btn.classList.add('ok');
    lbl.textContent = aplicadoInfo.precisaReiniciar ? 'Reinicie o app' : 'Recarregue (F5)';
    badge.textContent = aplicadoInfo.depois;
    btn.title = aplicadoInfo.mensagem;
    return;
  }
  if (!ultimo) {
    lbl.textContent = 'Verificar atualização';
    badge.textContent = '';
    return;
  }
  if (ultimo.estado === 'desatualizado') {
    btn.classList.add('novo');
    lbl.textContent = 'Nova versão';
    badge.textContent = ultimo.atras > 0 ? `+${ultimo.atras}` : 'nova';
    btn.title = `Há ${ultimo.atras || 1} atualização(ões) disponível(is) em ${ultimo.branch}. Clique para ver o que mudou.`;
  } else if (ultimo.estado === 'atualizado') {
    btn.classList.add('ok');
    lbl.textContent = 'Atualizado';
    badge.textContent = ultimo.local?.hash || '';
    btn.title = `Você está na versão mais recente (${ultimo.local?.hash || ''}). Clique para verificar novamente.`;
  } else if (ultimo.estado === 'sem-git') {
    lbl.textContent = 'Versão do app';
    badge.textContent = ultimo.remoto?.hash || 'GitHub';
    btn.title = 'Esta pasta não tem Git. Clique para conferir a última versão no GitHub.';
  } else {
    lbl.textContent = 'Verificar atualização';
    badge.textContent = ultimo.local?.hash || '';
    btn.title = ultimo.erro || 'Clique para verificar atualizações';
  }
}

function desenhaDialogo() {
  const corpo = $('#updCorpo');
  const sub = $('#updSub');
  const btnAplicar = $('#updAplicar');
  const btnRecarregar = $('#updRecarregar');
  const btnRechecar = $('#updRechecar');
  const linkGh = $('#updGithub');

  btnRechecar.disabled = verificando || aplicando;
  btnRechecar.textContent = verificando ? 'Verificando…' : 'Verificar agora';
  btnAplicar.classList.add('escondido');
  btnRecarregar.classList.add('escondido');

  if (ultimo?.repoUrl) linkGh.href = ultimo.repoUrl;

  if (aplicadoInfo) {
    sub.textContent = `Atualizado: ${aplicadoInfo.antes} → ${aplicadoInfo.depois}`;
    corpo.innerHTML = `<div class="upd-banner ok">
      <span class="upd-ico">${ic('check')}</span>
      <div>
        <b>${aplicadoInfo.precisaReiniciar ? 'Atualização baixada! Reinicie o app' : 'Atualização concluída!'}</b>
        <p>${esc(aplicadoInfo.mensagem)}</p>
      </div>
    </div>`;
    if (!aplicadoInfo.precisaReiniciar) btnRecarregar.classList.remove('escondido');
    return;
  }

  if (verificando && !ultimo) {
    sub.textContent = 'Consultando o repositório…';
    corpo.innerHTML = '<div class="upd-vazio mut">Verificando se existem commits mais novos no repositório…</div>';
    return;
  }

  if (!ultimo) {
    sub.textContent = 'Ainda não verificado';
    corpo.innerHTML = '<div class="upd-vazio mut">Clique em “Verificar agora” para conferir se existe uma versão nova.</div>';
    return;
  }

  const u = ultimo;
  sub.textContent = u.local
    ? `Branch ${u.branch} · sua versão ${u.local.hash}${u.local.data ? ' · ' + formataData(u.local.data) : ''}`
    : `Repositório no GitHub · branch ${u.branch}`;

  if (u.estado === 'atualizado') {
    corpo.innerHTML = `<div class="upd-banner ok">
      <span class="upd-ico">${ic('check')}</span>
      <div>
        <b>Você já está na versão mais recente</b>
        <p>${u.local ? `Commit <code>${esc(u.local.hash)}</code> — ${esc(u.local.msg)}` : 'Nenhuma atualização pendente.'}</p>
      </div>
    </div>`;
    return;
  }

  if (u.estado === 'desatualizado') {
    const listaHtml = u.novos.length
      ? `<div class="upd-sec-tit">O que mudou (${u.atras > u.novos.length ? `mostrando ${u.novos.length} de ${u.atras}` : `${u.novos.length} commit(s)`})</div>
         <ul class="upd-commits">${u.novos.map((c) => `<li>
           <span class="upd-hash">${esc(c.hash)}</span>
           <div class="upd-cmsg"><b>${esc(c.msg)}</b><small>${esc(c.autor)}${c.data ? ' · ' + esc(formataData(c.data)) : ''}</small></div>
         </li>`).join('')}</ul>`
      : '';
    const avisoHtml = u.aviso ? `<div class="upd-nota warn">${ic('alerta')}<span>${esc(u.aviso)}</span></div>` : '';
    const versoesHtml = u.local && u.remoto
      ? `<div class="upd-versoes"><span>Sua versão <code>${esc(u.local.hash)}</code></span><span class="mut">→</span><span>Mais recente <code class="novo">${esc(u.remoto.hash)}</code></span></div>`
      : '';

    corpo.innerHTML = `<div class="upd-banner novo">
      <span class="upd-ico">${ic('baixar')}</span>
      <div>
        <b>${u.atras > 1 ? `Há ${u.atras} novas atualizações disponíveis` : 'Há uma nova versão disponível'}</b>
        <p>Atualize para receber as correções e melhorias mais recentes do repositório.</p>
      </div>
    </div>${versoesHtml}${avisoHtml}${listaHtml}`;

    if (u.podeAtualizar) {
      btnAplicar.classList.remove('escondido');
      btnAplicar.disabled = aplicando;
      btnAplicar.textContent = aplicando ? 'Atualizando…' : 'Atualizar agora';
    }
    return;
  }

  if (u.estado === 'sem-git') {
    corpo.innerHTML = `<div class="upd-banner aviso">
      <span class="upd-ico">${ic('alerta')}</span>
      <div>
        <b>Pasta sem Git (.zip)</b>
        <p>${esc(u.aviso)}</p>
      </div>
    </div>${u.remoto ? `<div class="upd-remoto-box"><span class="rot">Última versão no GitHub</span><div class="upd-cmsg"><b><code>${esc(u.remoto.hash)}</code> — ${esc(u.remoto.msg)}</b><small>${esc(u.remoto.autor)}${u.remoto.data ? ' · ' + esc(formataData(u.remoto.data)) : ''}</small></div></div>` : ''}${u.erro ? `<div class="upd-nota err">${ic('alerta')}<span>${esc(u.erro)}</span></div>` : ''}`;
    return;
  }

  corpo.innerHTML = `<div class="upd-banner erro">
    <span class="upd-ico">${ic('alerta')}</span>
    <div>
      <b>Não foi possível verificar agora</b>
      <p>${esc(u.erro || 'Sem acesso ao GitHub/Git.')}</p>
    </div>
  </div>`;
}

export async function verificarAtualizacao(forcar = false, silencioso = true) {
  if (verificando) return;
  verificando = true;
  if (forcar) aplicadoInfo = null;
  atualizaBotao();
  if ($('#dlgUpd').open) desenhaDialogo();
  try {
    const r: EstadoUpd = await api('/api/atualizacao' + (forcar ? '?forcar=1' : ''));
    ultimo = r;
    if (r.estado === 'desatualizado' && r.remoto?.hash && avisouHash !== r.remoto.hash && silencioso) {
      avisouHash = r.remoto.hash;
      toast(`Nova versão do app disponível (${r.atras > 1 ? '+' + r.atras + ' commits' : r.remoto.hash}). Veja em “Nova versão” na barra lateral.`);
    }
  } catch (e: any) {
    if (!silencioso) toast(`Falha ao verificar atualizações: ${e.message}`, 'err');
  } finally {
    verificando = false;
    atualizaBotao();
    if ($('#dlgUpd').open) desenhaDialogo();
  }
}

$('#btnAtualizar').onclick = () => {
  $('#dlgUpd').showModal();
  desenhaDialogo();
  if (!aplicadoInfo) verificarAtualizacao(true, false);
};
$('#updRechecar').onclick = () => verificarAtualizacao(true, false);
$('#updFechar').onclick = () => $('#dlgUpd').close();
$('#updFecharX').onclick = () => $('#dlgUpd').close();
$('#updRecarregar').onclick = () => location.reload();
$('#updAplicar').onclick = async () => {
  if (aplicando) return;
  aplicando = true;
  desenhaDialogo();
  try {
    const r = await api('/api/atualizacao/aplicar', {});
    aplicadoInfo = r;
    ultimo = null;
    toast(r.mensagem);
  } catch (e: any) {
    toast(e.message, 'err');
  } finally {
    aplicando = false;
    atualizaBotao();
    desenhaDialogo();
  }
};
