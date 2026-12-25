// 아래에서 잠깐 뜨는 알림. [수정][취소] 같은 버튼이 있으면 6초, 없으면 3초. 남은 시간 줄은 css의 --tl.
import { h } from './dom.js';

let cur = null, hideCur = null;

/** 떠 있는 알림을 닫음(새 창이 열릴 때: 창의 머리를 가리지 않게) */
export function hideToast() { if (cur) hideCur(); }

/** toast(글, {sub, actions:[{label, fn}], ms}) -> hide() */
export function toast(text, { sub, actions = [], ms } = {}) {
  if (cur) cur.remove();
  const time = ms ?? (actions.length ? 6000 : 3000);
  let timer;
  const hide = () => {
    clearTimeout(timer);
    if (cur === el) cur = null;
    el.classList.add('hide'); setTimeout(() => el.remove(), 260);
  };
  const el = h('div', { class: 'toast show', role: 'status', 'aria-live': 'polite', style: { '--tl': time + 'ms' } },
    h('div', { class: 't' }, text, sub ? h('small', {}, sub) : null),
    actions.length ? h('div', { class: 'tb' }, actions.map((a) => h('button', { type: 'button', class: 'pill tap', onclick: () => { hide(); a.fn?.(); } }, a.label))) : null);
  document.body.append(el);
  cur = el; hideCur = hide;
  timer = setTimeout(hide, time);
  return hide;
}
