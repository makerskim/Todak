// 시간 바퀴: 시(0–23)와 분(0–59)을 1분 단위로 고른다. 원통처럼 기울어 보이고 한 칸마다 짧게 진동.
import { h, whenLaid, dragScroll } from './dom.js';

const H = 40;

/** timeWheel(el, {hh, mm, onChange(hh, mm)}) -> {get(), set(hh, mm)} */
export function timeWheel(el, { hh = 0, mm = 0, onChange } = {}) {
  el.classList.add('wheel'); el.innerHTML = '';
  const mk = (cls, n) => h('div', { class: 'col ' + cls }, h('div', { class: 'pd' }), Array.from({ length: n }, (_, i) => h('div', { class: 'w8' }, String(i).padStart(2, '0'))), h('div', { class: 'pd' }));
  const ch = mk('h', 24), cm = mk('m', 60);
  el.append(h('div', { class: 'band' }), ch, h('div', { class: 'colon' }, ':'), cm);
  const idx = (c) => Math.round(c.scrollTop / H);
  const get = () => ({ hh: idx(ch), mm: idx(cm) });
  const paint = (c) => {
    const i = idx(c);
    c.querySelectorAll('.w8').forEach((e, j) => {
      const d = (j * H - c.scrollTop) / H;
      e.classList.toggle('on', j === i);
      e.style.transform = `perspective(300px) rotateX(${(-d * 22).toFixed(1)}deg) scale(${(1 - Math.min(Math.abs(d), 2.5) * 0.08).toFixed(3)})`;
      e.style.opacity = (1 - Math.min(Math.abs(d), 2.5) * 0.3).toFixed(2);
    });
  };
  let ready = false;
  for (const c of [ch, cm]) {
    let last = c === ch ? hh : mm;
    c.addEventListener('scroll', () => {
      paint(c);
      const i = idx(c);
      if (i !== last) { last = i; navigator.vibrate?.(3); if (ready) { const v = get(); onChange?.(v.hh, v.mm); } }
    }, { passive: true });
    dragScroll(c, H);
  }
  const set = (a, b) => { ch.scrollTop = a * H; cm.scrollTop = b * H; paint(ch); paint(cm); };
  whenLaid(el, () => { set(hh, mm); ready = true; });
  return { get, set };
}
