// 양 눈금: 세로로 끌어 1ml 단위로 고른다(위가 큰 값). 한 칸마다 짧게 진동.
import { h, whenLaid, dragScroll } from './dom.js';

const TICK = 12;

/**
 * mlRuler(el, {value, min:0, max:300, step:1, label:10, fmt, onChange(v)}) -> {get(), set(v)}
 * label: 이 값의 배수마다 긴 눈금 + 숫자(fmt(v)). 체온은 소수 오차를 피하려고 10배 한 정수(340~420, step 1, label 10)로 씀.
 */
export function mlRuler(el, { value = 0, min = 0, max = 300, step = 1, label = 10, fmt = String, onChange } = {}) {
  el.classList.add('ruler'); el.innerHTML = '';
  const ticks = [];
  for (let v = max; v >= min; v -= step) ticks.push(h('div', { class: 'tk' + (v % label === 0 ? ' m' : (label % 2 === 0 && v % (label / 2) === 0 ? ' h' : '')) }, v % label === 0 ? h('span', {}, fmt(v)) : null));
  const rs = h('div', { class: 'rs' }, h('div', { class: 'pad' }), ticks, h('div', { class: 'pad' }));
  el.append(rs, h('div', { class: 'mark' }));
  const get = () => Math.max(min, Math.min(max, max - Math.round(rs.scrollTop / TICK) * step));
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
