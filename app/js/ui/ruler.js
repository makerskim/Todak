// 양 눈금: 세로로 끌어 10ml 단위로 고른다(위가 큰 값). 한 칸마다 짧게 진동.
import { h, whenLaid, dragScroll } from './dom.js';

const TICK = 12;

/** mlRuler(el, {value, max:300, step:10, onChange(v)}) -> {get(), set(v)} */
export function mlRuler(el, { value = 0, max = 300, step = 10, onChange } = {}) {
  el.classList.add('ruler'); el.innerHTML = '';
  const ticks = [];
  for (let v = max; v >= 0; v -= step) ticks.push(h('div', { class: 'tk' + (v % 50 === 0 ? ' m' : '') }, v % 50 === 0 ? h('span', {}, String(v)) : null));
  const rs = h('div', { class: 'rs' }, h('div', { class: 'pad' }), ticks, h('div', { class: 'pad' }));
  el.append(rs, h('div', { class: 'mark' }));
  const get = () => Math.max(0, Math.min(max, max - Math.round(rs.scrollTop / TICK) * step));
  let last = value;
  rs.addEventListener('scroll', () => {
    const v = get();
    if (v !== last) { last = v; navigator.vibrate?.(3); onChange?.(v); }
  }, { passive: true });
  dragScroll(rs, TICK);
  const set = (v) => { rs.scrollTop = (max - v) / step * TICK; last = get(); };
  whenLaid(el, () => set(value));
  return { get, set };
}
