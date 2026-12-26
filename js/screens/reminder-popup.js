// 할 일 알림 팝업: 앱이 켜져 있을 때 시간이 되면 가운데에 뜸. 아기마다 할 일을 알려 주고 [확인]으로 닫으면 끝.
// 앱이 꺼져 있거나 화면이 꺼진 동안 지난 것은 뜨지 않음. 다른 창이 떠 있거나 글을 쓰는 중이면 끝날 때까지 기다림.
import * as store from '../store.js';
import { getKey } from '../api.js';
import { h } from '../ui/dom.js';
import { icon } from '../ui/icons.js';
import { wallClock } from '../time.js';
import { sheet, sheetOpen, button, visibleBabies, babyVars, canEdit } from './home/common.js';
import { dueList } from '../reminders.js';

const KEY = 'bl.remind.seen', TICK = 5000, ASLEEP = 90e3; // 이만큼 멈춰 있었으면 꺼져 있던 것으로 봄
const typing = () => /^(INPUT|TEXTAREA|SELECT)$/.test(document.activeElement?.tagName || '');
const seen = () => { try { return JSON.parse(localStorage.getItem(KEY) || '{}') || {}; } catch { return {}; } };
let awake = Date.now(), last = awake, shown = {}; // awake = 켜져 있기 시작한 때, shown = 저장이 막힌 기기용

function markSeen(keys, now) {
  const old = Object.entries(seen()).filter(([, t]) => now - t < 86400e3);
  shown = Object.fromEntries([...old, ...keys.map((k) => [k, now])]);
  try { localStorage.setItem(KEY, JSON.stringify(shown)); } catch { /* 저장 못 해도 이번엔 그대로 */ }
}

function tick() {
  const now = Date.now();
  if (now - last > ASLEEP) awake = now;
  last = now;
  if (document.visibilityState !== 'visible' || !getKey() || !store.isLoaded() || !store.state.me || !canEdit() || sheetOpen() || typing() || document.body.classList.contains('lgn')) return;
  const [o] = dueList({ settings: store.state.settings, babies: visibleBabies(), from: awake, now, seen: { ...shown, ...seen() } });
  if (o) { markSeen(o.keys, now); show(o); }
}

function show(o) {
  const s = sheet(null, h('div', { class: 'dlgin', 'data-remind': String(o.at) },
    h('div', { class: 'rtop' }, h('span', { class: 'bl', html: icon('bell') }), h('div', {}, h('small', {}, '할 일'), h('h4', { class: 'num' }, wallClock(o.at)))),
    h('div', { class: 'rlist' }, o.rows.map(({ baby, items }) => h('div', { class: 'rrow', style: babyVars(baby), 'data-baby': baby.id }, h('b', { class: 'rh' }, baby.name), h('span', { class: 'rn' }, items.join(', '))))),
    h('div', { class: 'row2 one' }, button('cta ink tap', '확인', () => { if (s.close(true)) setTimeout(tick, 500); }))));
  s.el.classList.add('dlg', 'remind');
  s.el.setAttribute('aria-label', '할 일 알림');
  if (navigator.userActivation?.hasBeenActive) navigator.vibrate?.([60, 80, 60]);
}

setInterval(tick, TICK);
document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'visible') awake = last = Date.now(); });
