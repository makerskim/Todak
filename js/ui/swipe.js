// 밀어서 버튼 보이기: 목록 줄(.it) 안의 .fg를 왼쪽으로 밀면 뒤에 있던 버튼이 나타남.
import { h } from './dom.js';

const W = 72;

/** swipeRow(el, {actions:[{label, cls, fn}]}) -> {open(), close()}. el은 .fg를 품은 .it 줄. */
export function swipeRow(el, { actions = [] } = {}) {
  const fg = el.querySelector('.fg');
  const total = W * actions.length;
  el.style.setProperty('--sw', total + 'px');
  el.prepend(h('div', { class: 'bk' }, actions.map((a) => h('button', { type: 'button', class: a.cls || '', onclick: () => { close(); a.fn?.(); } }, a.label))));
  const open = () => el.classList.add('swiped');
  const close = () => el.classList.remove('swiped');
  let x0 = null, y0 = 0, base = 0, dx = 0, moved = false;
  fg.addEventListener('pointerdown', (e) => { x0 = e.clientX; y0 = e.clientY; base = el.classList.contains('swiped') ? -total : 0; dx = 0; moved = false; });
  fg.addEventListener('pointermove', (e) => {
    if (x0 === null) return;
    const mx = e.clientX - x0;
    if (!moved) { if (Math.abs(mx) < 8 || Math.abs(e.clientY - y0) > Math.abs(mx)) return; moved = true; fg.setPointerCapture(e.pointerId); fg.style.transition = 'none'; }
    dx = Math.max(-total, Math.min(0, base + mx)); fg.style.transform = `translateX(${dx}px)`;
  });
  const end = () => {
    if (x0 === null) return; x0 = null;
    if (!moved) return;
    fg.style.transition = ''; fg.style.transform = '';
    if (dx < -total / 2) open(); else close();
    fg.addEventListener('click', (e) => e.stopPropagation(), { capture: true, once: true });
  };
  fg.addEventListener('pointerup', end); fg.addEventListener('pointercancel', end);
  return { open, close };
}
