// Entrada da tela: tema, abas e carga inicial.
import { $, $$, store, toast } from './comum.ts';
import { E } from './estado.ts';
import * as erros from './erros.ts';
import { basesOk, carregaBases } from './bases.ts';
import { carregaWebAgents } from './abrir.ts';
import { ajustaOrigem, arteEstado, arteInfo, carregaRpos, detectar, mostraPasso, origem, renderAmb } from './nova.ts';
import { fechaSplash, splashPasso } from './splash.ts';

const tema = (t: string) => document.documentElement.setAttribute('data-theme', t);
tema(store.get('tema', 'dark'));
$('#btnTema').onclick = () => { const t = document.documentElement.dataset.theme === 'dark' ? 'light' : 'dark'; tema(t); store.set('tema', t); };


const ABAS: Record<string, [titulo: string, subtitulo: string]> = {
  bases: ['Minhas bases', 'Suba, desligue, atualize e configure as bases desta máquina'],
  nova: ['Nova base', 'Monte um ambiente completo a partir do ARTE ou de arquivos que você já tem'],
  erros: ['Erros', 'Os erros que o Protheus gravou em fw_error_log, com o fonte, a linha e as variáveis'],
};
function aba(n: string) {
  if (!Object.hasOwn(ABAS, n)) n = 'bases';
  $$('.aba').forEach((a) => a.classList.toggle('atual', a.dataset.aba === n));
  $('#abaBases').classList.toggle('escondido', n !== 'bases');
  $('#abaNova').classList.toggle('escondido', n !== 'nova');
  $('#abaErros').classList.toggle('escondido', n !== 'erros');
  [$('#tituloAba').textContent, $('#subAba').textContent] = ABAS[n];
  store.set('aba', n);
  if (n === 'bases') carregaBases();
  if (n === 'erros') erros.mostrar();
}
$$('.aba').forEach((a) => (a.onclick = () => aba(a.dataset.aba)));


setInterval(() => { if (!document.hidden && !$('#abaBases').classList.contains('escondido')) carregaBases(); }, 5000);
setInterval(() => { if (!document.hidden) erros.atualizar(false); }, 5000);

renderAmb(); mostraPasso(0); ajustaOrigem();
aba(Object.hasOwn(ABAS, location.hash.slice(1)) ? location.hash.slice(1) : store.get('aba', 'bases'));
if (store.get('aba', '') !== 'erros') erros.atualizar(false);
splashPasso(12, 'Conectando ao serviço local…');
let feitos = 0;
const etapa = (p: Promise<unknown>, txt: string) => p.finally(() => { feitos++; splashPasso(12 + feitos * 21, txt); });
Promise.allSettled([
  etapa(detectar().catch((e) => toast(`Falha ao detectar a máquina: ${e.message}`, 'err')), 'Máquina identificada'),
  etapa(arteEstado().then(() => { carregaRpos(); if (E.arteLogin && origem() === 'arte') arteInfo(); }).catch((e) => toast(`ARTE: ${e.message}`, 'err')), 'ARTE verificado'),
  etapa(carregaWebAgents(), 'web-agent verificado'),
  etapa(basesOk, 'Bases carregadas'),
]).then(fechaSplash);
