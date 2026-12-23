// Tela de apresentação (uma vez por aba do navegador).
import { $ } from './comum.ts';

// ---------------------------------------------------------------- tela de apresentacao (1x por aba do navegador)
const splashInicio = Date.now();
export const splashPasso = (pct: number, txt = '') => { const b = $('#splashBarra'); if (!b) return; b.style.width = pct + '%'; if (txt) $('#splashStatus').textContent = txt; };
export function fechaSplash() {
  const sp = $('#splash'); if (!sp || sp.classList.contains('sai')) return;
  setTimeout(() => { splashPasso(100, 'Pronto'); setTimeout(() => { sp.classList.add('sai'); setTimeout(() => sp.remove(), 800); }, 280); }, Math.max(0, 2100 - (Date.now() - splashInicio)));
}
(() => {
  const sp = $('#splash');
  let visto = false; try { visto = !!sessionStorage.getItem('splashVisto'); sessionStorage.setItem('splashVisto', '1'); } catch {}
  if (visto) { sp.remove(); return; }
  sp.onclick = () => { sp.classList.add('sai'); setTimeout(() => sp.remove(), 800); };
  setTimeout(fechaSplash, 9000);
})();
