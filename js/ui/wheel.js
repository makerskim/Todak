// 고르는 바퀴: 칸(열)마다 글자 목록을 굴려 하나를 고른다. 원통처럼 기울어 보이고 한 칸마다 짧게 진동.
// timeWheel = 시(0–23) : 분(0–59), 1분 단위. pickWheel = 아무 열이나(생일의 연·월·일 등).
import { h, whenLaid, dragScroll } from './dom.js';

const H = 40;

/**
 * pickWheel(el, {cols:[{cls, items:[글자], i}], sep, onChange(idx[])}) -> {get(), set(idx[]), setItems(열, 글자[])}
 * sep: 열 사이 글자(시간의 ':'). loop: true면 끝에서 처음으로 이어 돌아감. 목록이 바뀌어 고른 자리가 없어지면 마지막 칸으로.
 */
export function pickWheel(el, { cols, sep, onChange } = {}) {
  el.classList.add('wheel'); el.innerHTML = '';
  // loop 열: 끝(59분·23시·12월·31일)에서 더 돌리면 처음(00·1)으로 이어짐. 목록을 여러 벌 붙이고, 멈추면 가운데 벌로 조용히 옮김
  const R = 9, MID = 4;
  const ns = cols.map((c) => c.items.length);
  const colEls = cols.map((c) => h('div', { class: 'col ' + (c.cls || ''), 'aria-label': c.label || null }));
  const fill = (k, items) => {
    ns[k] = items.length;
    const all = cols[k].loop ? Array.from({ length: R }, () => items).flat() : items;
    colEls[k].replaceChildren(h('div', { class: 'pd' }), ...all.map((t) => h('div', { class: 'w8' }, t)), h('div', { class: 'pd' }));
  };
  colEls.forEach((ce, k) => fill(k, cols[k].items));
  el.append(h('div', { class: 'band' }));
  colEls.forEach((ce, k) => { if (k && sep) el.append(h('div', { class: 'colon' }, sep)); el.append(ce); });
  const raw = (k) => { const c = colEls[k]; const total = c.querySelectorAll('.w8').length; return Math.max(0, Math.min(total - 1, Math.round(c.scrollTop / H))); };
  const idx = (k) => (cols[k].loop ? raw(k) % ns[k] : raw(k));
  const get = () => colEls.map((_, k) => idx(k));
  const onEl = [];
  const paint = (k) => {
    const c = colEls[k], i = raw(k), ws = c.querySelectorAll('.w8');
    if (onEl[k] && onEl[k] !== ws[i]) onEl[k].classList.remove('on'); // 멀리 옮긴 뒤 남은 표시 지움
    onEl[k] = ws[i];
    for (let j = Math.max(0, i - 5); j <= Math.min(ws.length - 1, i + 5); j++) {
      const e = ws[j], d = (j * H - c.scrollTop) / H;
      e.classList.toggle('on', j === i);
      e.style.transform = `perspective(300px) rotateX(${(-d * 22).toFixed(1)}deg) scale(${(1 - Math.min(Math.abs(d), 2.5) * 0.08).toFixed(3)})`;
      e.style.opacity = (1 - Math.min(Math.abs(d), 2.5) * 0.3).toFixed(2);
    }
  };
  const home = (k, v) => (cols[k].loop ? MID * ns[k] + v : v); // 값 v를 놓을 자리(가운데 벌)
  const recentre = (k) => {
    if (!cols[k].loop) return;
    const r = raw(k), n = ns[k];
    if (r >= MID * n && r < (MID + 1) * n) return;
    colEls[k].scrollTop = home(k, r % n) * H; paint(k);
  };
  let ready = false;
  const last = cols.map((c) => c.i || 0);
  colEls.forEach((c, k) => {
    let t = 0;
    c.addEventListener('scroll', () => {
      paint(k);
      const i = idx(k);
      if (i !== last[k]) { last[k] = i; navigator.vibrate?.(3); if (ready) onChange?.(get()); }
      clearTimeout(t); t = setTimeout(() => recentre(k), 180);
    }, { passive: true });
    dragScroll(c, H);
  });
  const set = (is) => { colEls.forEach((c, k) => { if (is[k] == null) return; c.scrollTop = home(k, is[k]) * H; last[k] = is[k]; paint(k); }); };
  const setItems = (k, items) => {
    const keep = Math.min(idx(k), items.length - 1);
    fill(k, items); colEls[k].scrollTop = home(k, keep) * H; last[k] = keep; paint(k);
  };
  whenLaid(el, () => { set(cols.map((c) => c.i || 0)); ready = true; });
  return { get, set, setItems };
}

const nums = (n) => Array.from({ length: n }, (_, i) => String(i).padStart(2, '0'));

/** timeWheel(el, {hh, mm, onChange(hh, mm)}) -> {get(), set(hh, mm)} */
export function timeWheel(el, { hh = 0, mm = 0, onChange } = {}) {
  const w = pickWheel(el, { cols: [{ cls: 'h', items: nums(24), i: hh, loop: true }, { cls: 'm', items: nums(60), i: mm, loop: true }], sep: ':', onChange: ([a, b]) => onChange?.(a, b) });
  return { get: () => { const [a, b] = w.get(); return { hh: a, mm: b }; }, set: (a, b) => w.set([a, b]) };
}
