// 고르는 바퀴: 칸(열)마다 글자 목록을 굴려 하나를 고른다. 원통처럼 기울어 보이고 한 칸마다 짧게 진동.
// timeWheel = 시(0–23) : 분(0–59), 1분 단위. pickWheel = 아무 열이나(생일의 연·월·일 등).
import { h, whenLaid, dragScroll } from './dom.js';

const H = 40;

/**
 * pickWheel(el, {cols:[{cls, items:[글자], i}], sep, onChange(idx[])}) -> {get(), set(idx[]), setItems(열, 글자[])}
 * sep: 열 사이 글자(시간의 ':'). 목록이 바뀌어 고른 자리가 없어지면 마지막 칸으로.
 */
export function pickWheel(el, { cols, sep, onChange } = {}) {
  el.classList.add('wheel'); el.innerHTML = '';
  const colEls = cols.map((c) => h('div', { class: 'col ' + (c.cls || ''), 'aria-label': c.label || null }));
  const fill = (ce, items) => ce.replaceChildren(h('div', { class: 'pd' }), ...items.map((t) => h('div', { class: 'w8' }, t)), h('div', { class: 'pd' }));
  colEls.forEach((ce, k) => fill(ce, cols[k].items));
  el.append(h('div', { class: 'band' }));
  colEls.forEach((ce, k) => { if (k && sep) el.append(h('div', { class: 'colon' }, sep)); el.append(ce); });
  const count = (c) => c.querySelectorAll('.w8').length;
  const idx = (c) => Math.max(0, Math.min(count(c) - 1, Math.round(c.scrollTop / H)));
  const get = () => colEls.map(idx);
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
  const last = cols.map((c) => c.i || 0);
  colEls.forEach((c, k) => {
    c.addEventListener('scroll', () => {
      paint(c);
      const i = idx(c);
      if (i !== last[k]) { last[k] = i; navigator.vibrate?.(3); if (ready) onChange?.(get()); }
    }, { passive: true });
    dragScroll(c, H);
  });
  const set = (is) => { colEls.forEach((c, k) => { if (is[k] == null) return; c.scrollTop = is[k] * H; last[k] = is[k]; paint(c); }); };
  const setItems = (k, items) => {
    const c = colEls[k], keep = Math.min(idx(c), items.length - 1);
    fill(c, items); c.scrollTop = keep * H; last[k] = keep; paint(c);
  };
  whenLaid(el, () => { set(cols.map((c) => c.i || 0)); ready = true; });
  return { get, set, setItems };
}

const nums = (n) => Array.from({ length: n }, (_, i) => String(i).padStart(2, '0'));

/** timeWheel(el, {hh, mm, onChange(hh, mm)}) -> {get(), set(hh, mm)} */
export function timeWheel(el, { hh = 0, mm = 0, onChange } = {}) {
  const w = pickWheel(el, { cols: [{ cls: 'h', items: nums(24), i: hh }, { cls: 'm', items: nums(60), i: mm }], sep: ':', onChange: ([a, b]) => onChange?.(a, b) });
  return { get: () => { const [a, b] = w.get(); return { hh: a, mm: b }; }, set: (a, b) => w.set([a, b]) };
}
