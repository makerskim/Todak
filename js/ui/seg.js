// 고르기 칸: 선택 표시가 미끄러져 움직임(css의 --n 칸 수, --i 지금 칸).
import { h } from './dom.js';

/** seg(el, labels, index, onChange(i), {again}) -> {get(), set(i), items}. again: 이미 고른 칸을 다시 눌러도 onChange 를 부름 */
export function seg(el, labels, index = 0, onChange, { again = false } = {}) {
  el.classList.add('seg'); el.innerHTML = '';
  let cur = index;
  const items = labels.map((l, i) => h('button', { type: 'button', class: 'tap', onclick: () => { if (i === cur && !again) return; set(i); onChange?.(i); } }, l));
  el.append(...items);
  el.style.setProperty('--n', labels.length);
  function set(i) { cur = i; el.style.setProperty('--i', i); items.forEach((x, j) => { x.classList.toggle('sel', j === i); x.setAttribute('aria-pressed', j === i); }); }
  set(index);
  return { get: () => cur, set, items };
}
