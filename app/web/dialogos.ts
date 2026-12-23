// Diálogos que perguntam a origem antes de atualizar binários ou RPO de uma base.
import { $, $$, api, esc, store, toast } from './comum.ts';
import { E, type Base } from './estado.ts';
import { opcoesPais, opcoesRpo, opcoesVersao, paisDaBase } from './nova.ts';

// Atualizar binarios: AppServer do ARTE, de uma pasta da maquina (lembrada por release) ou de uma versao escolhida. null = cancelou
export function pedeOrigemBin(b: Base): Promise<{ appLocal: string; versao: string } | null> {
  const d = $('#dlgBin'), rel = b.release;
  $('#dlgBinTitulo').textContent = `Atualizar binários de ${b.id} (release ${rel})`;
  $('#dlgBinDesc').textContent = `O DBAccess e o web-agent vêm do ARTE (a webapp.dll também, se a pasta escolhida não tiver uma). Os arquivos atuais ficam em *_bak_binarios.${b.dividido.length ? ' Se o DBAccess mudar, também param e voltam: ' + b.dividido.join(', ') + '.' : ''}`;
  const orig = store.get('appOrigem:' + rel, 'arte');
  $$('input[name=binOrigem]').forEach((r) => (r.checked = r.value === orig));
  $('#bin_dlgLocal').value = store.get('appLocal:' + rel, '');
  const origemSel = () => $('input[name=binOrigem]:checked').value;
  const sel = $('#bin_dlgVersao'); let carregou = '';
  const porVersao = () => ['versao', 'next'].includes(origemSel());
  const carregaVersoes = async () => {
    const pasta = carregou = origemSel(); sel.disabled = true; sel.innerHTML = '<option value="">Consultando o ARTE…</option>';
    try {
      const r = await api('/api/bases/versoes', { id: b.id, pasta });
      if (pasta !== carregou) return;
      sel.innerHTML = `<option value="">Escolha… (instalada: ${esc(r.atual || 'não identificada')})</option>` + opcoesVersao(r.versoes, r.atual);
      sel.disabled = false;
    } catch (x) { if (pasta !== carregou) return; carregou = ''; sel.innerHTML = '<option value="">Não foi possível listar</option>'; toast(x.message, 'err'); }
  };
  const ajusta = () => {
    $('#dlgBinPasta').classList.toggle('escondido', origemSel() !== 'local');
    $('#dlgBinVersao').classList.toggle('escondido', !porVersao());
    if (porVersao() && carregou !== origemSel()) carregaVersoes();
  };
  $$('input[name=binOrigem]').forEach((r) => (r.onchange = ajusta)); ajusta();
  d.showModal();
  return new Promise((ok) => {
    $('#dlgBinCancelar').onclick = () => { d.close(); ok(null); };
    d.oncancel = () => ok(null);
    $('#dlgBinOk').onclick = () => {
      if (porVersao()) {
        if (!sel.value) return toast('Escolha a versão do AppServer.', 'err');
        d.close(); return ok({ appLocal: '', versao: sel.value });
      }
      const local = origemSel() === 'local';
      const pasta = $('#bin_dlgLocal').value.trim();
      if (local && !pasta) return toast('Escolha a pasta do AppServer.', 'err');
      store.set('appOrigem:' + rel, local ? 'local' : 'arte'); if (pasta) store.set('appLocal:' + rel, pasta);
      d.close(); ok({ appLocal: local ? pasta : '', versao: '' });
    };
  });
}
// Atualizar RPO: D-1 da release ou um da pasta da automacao no ARTE (lembrado por base). Devolve '' / 'auto/..' ou null = cancelou
export function pedeOrigemRpo(b: Base): Promise<string | null> {
  const d = $('#dlgRpo'), sel = $('#rpo_dlgOrigem'), selPais = $('#rpo_dlgPais'), quer = store.get('rpoBase:' + b.id, '');
  $('#dlgRpoTitulo').textContent = `Atualizar o RPO de ${b.id} (release ${b.release})`;
  let pedido = 0;
  const carrega = (pais) => {
    const n = ++pedido;
    selPais.innerHTML = opcoesPais(E.paisesAuto, pais); selPais.value = pais;
    sel.disabled = true; sel.innerHTML = '<option value="">Consultando o ARTE…</option>';
    api('/api/arte/rpos', { id: b.id, pais }).then((r) => {
      if (n !== pedido) return;
      E.paisesAuto = r.paises; selPais.innerHTML = opcoesPais(r.paises, pais); selPais.value = pais;
      sel.innerHTML = opcoesRpo(r.rpos, pais); sel.disabled = false;
      if ([...sel.options].some((o) => o.value === quer)) sel.value = quer;
    }).catch((x) => { if (n !== pedido) return; sel.innerHTML = opcoesRpo([], ''); sel.disabled = false; toast(`RPOs da automação: ${x.message}`, 'err'); });
  };
  selPais.onchange = () => carrega(selPais.value);
  carrega(paisDaBase(b.id, E.paisesAuto));
  d.showModal();
  return new Promise((ok) => {
    $('#dlgRpoCancelar').onclick = () => { d.close(); ok(null); };
    d.oncancel = () => ok(null);
    $('#dlgRpoOk').onclick = () => {
      if (sel.disabled) return toast('Espere a lista do ARTE.', 'err');
      store.set('rpoBase:' + b.id, sel.value); if (sel.value) store.set('rpoPais:' + b.id, selPais.value); d.close(); ok(sel.value);
    };
  });
}
