// 할 일 알림 팝업: 앱이 켜져 있을 때 시간이 되면 가운데에 뜸(꺼져 있던 동안 지난 것은 다음에 열 때).
// 아기마다 체크, [모두 완료], [10분 뒤](바깥을 눌러 닫아도 10분 뒤). 다른 창이 떠 있거나 글을 쓰는 중이면 기다림.
import * as store from '../store.js';
import { getKey } from '../api.js';
import { h } from '../ui/dom.js';
import { icon } from '../ui/icons.js';
import { toast } from '../ui/toast.js';
import { wallClock } from '../time.js';
import { sheet, sheetOpen, button, visibleBabies, babyVars, canEdit } from './home/common.js';
import { dueList, snoozedMap, snooze, check, keyOf } from '../reminders.js';

let open = null; // {o, s, paint}
const same = (a, b) => a.r.id === b.r.id && a.day === b.day;
const due = (snoozed) => dueList({ settings: store.state.settings, babies: visibleBabies(), now: Date.now(), snoozed });
const typing = () => /^(INPUT|TEXTAREA|SELECT)$/.test(document.activeElement?.tagName || '');

function tick() {
  if (open) { // 다른 휴대폰에서 다 했거나 알림을 끄면 닫고, 일부만 했으면 체크를 맞춤
    const now = getKey() && due({}).find((x) => same(x, open.o));
    if (!now) { const s = open.s; open = null; s.close(true); } else if (JSON.stringify([now.items, now.babies.map((b) => b.id)]) !== open.shape) { const s = open.s; open = null; s.close(true); setTimeout(tick, 400); } else { open.o = now; open.paint(); }
    return;
  }
  if (!getKey() || !store.isLoaded() || document.visibilityState !== 'visible' || !store.state.me || !canEdit() || sheetOpen() || typing() || document.body.classList.contains('lgn')) return;
  const [o] = due(snoozedMap());
  if (o) show(o);
}

function show(o) {
  const cells = [];
  const mark = (baby, item) => {
    const k = keyOf(baby.id, item);
    const b = h('button', { type: 'button', class: 'rck tap', role: 'checkbox', 'aria-label': `${baby.name} ${item}`, style: babyVars(baby), html: icon('tick', 3), onclick: () => check(open.o, [k], !open.o.done.has(k)) });
    cells.push([b, k]);
    return b;
  };
  const table = h('div', { class: 'rtb', style: `--n:${o.babies.length}` },
    h('span'), o.babies.map((b) => h('b', { class: 'rh', style: babyVars(b), title: b.name }, b.name)),
    o.items.map((item) => [h('b', { class: 'rn' }, item), ...o.babies.map((b) => mark(b, item))]).flat());
  const later = () => { if (open) { snooze(open.o); open = null; } }; // 버튼으로 닫을 때는 onClose가 안 불림
  const s = sheet(null, h('div', { class: 'dlgin', 'data-remind': o.r.id },
    h('div', { class: 'rtop' }, h('span', { class: 'bl', html: icon('bell') }), h('div', {}, h('small', {}, '할 일'), h('h4', { class: 'num' }, wallClock(o.at)))),
    table,
    h('div', { class: 'row2' },
      button('cta soft tap', '10분 뒤', () => { later(); s.close(true); }),
      button('cta ink tap', '모두 완료', () => {
        const cur = open.o, left = cur.keys.filter((k) => !cur.done.has(k));
        open = null; s.close(true);
        check(cur, left, true);
        toast('할 일 완료', { sub: cur.items.join(', '), actions: [{ label: '되돌리기', fn: () => check(cur, left, false) }] });
      }))),
  { onClose: later });
  s.el.classList.add('dlg', 'remind');
  s.el.setAttribute('aria-label', '할 일 알림');
  open = { o, s, shape: JSON.stringify([o.items, o.babies.map((b) => b.id)]), paint: () => cells.forEach(([b, k]) => { const on = open.o.done.has(k); b.classList.toggle('on', on); b.setAttribute('aria-checked', String(on)); }) };
  open.paint();
  if (navigator.userActivation?.hasBeenActive) navigator.vibrate?.([60, 80, 60]);
}

setInterval(tick, 5000);
document.addEventListener('visibilitychange', () => setTimeout(tick, 300));
let soon = 0;
store.subscribe(() => { // 떠 있으면 바로 맞추고, 아니면 화면이 다 그려진 뒤에(창이 뜨면 뒤 화면은 다시 그리기를 미룸)
  if (open) return queueMicrotask(tick);
  clearTimeout(soon);
  soon = setTimeout(tick, 700);
});
