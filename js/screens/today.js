// 오늘(9판): 날짜 넘기기 + [그래프|목록](고른 쪽은 기기에 기억) + 목록 쪽 [+] 지난 기록. 그래프는 시계·합계 표(dial.js), 목록은 필터·열 이름·줄(timeline.js).
// 사본이 바뀌면 다시 그림(창이 떠 있거나 줄을 밀고 있는 동안은 미룸). 그래프·목록 모양은 시안 그대로.
import { registerScreen, playScreen } from '../shell.js';
import * as store from '../store.js';
import { h } from '../ui/dom.js';
import { icon } from '../ui/icons.js';
import { seg } from '../ui/seg.js';
import { dateTitle, dayStart, durText } from '../time.js';
import { visibleBabies, canEdit, sheetOpen, setOnSheetClosed, babyVars, MIN, DAY } from './home/common.js';
import { setMoreExtras } from './home.js';
import { drawDial, legend, summary } from './dial.js';
import { dayRecords, timeline, listHead, itemGaps, itemDay } from './timeline.js';
import { openRecordEdit, confirmDelete, setAddedHook, babyById } from './record-edit.js';

// 홈 더보기 끝에 [지난 기록 추가] (보기 권한은 없음)
setMoreExtras((baby) => (canEdit() ? [{ label: '지난 기록 추가', run: () => openRecordEdit(null, { babyId: baby.id }) }] : []));

let root = null, unsub = null, timer = null, queued = false, dirty = false, lastMin = 0, down = false;
let day = 0, mode = 0, filter = null, item = null, swiped = null; // mode 0 그래프, 1 목록. filter 아기, item 항목
const VIEW_KEY = 'bl.todayView';
const savedMode = () => { try { return localStorage.getItem(VIEW_KEY) === 'list' ? 1 : 0; } catch { return 0; } };
const saveMode = (m) => { try { localStorage.setItem(VIEW_KEY, m ? 'list' : 'graph'); } catch { /* 기억 못 해도 이번엔 그대로 */ } };
const wideQ = window.matchMedia('(min-width:768px) and (orientation:landscape)'); // 가로 태블릿: 시계와 목록을 나란히
const onWide = () => { if (root && parts) render(true); };
let parts = null; // 한 번 만든 머리(날짜 줄, 고르기 칸)

const on = { open: (r) => openRecordEdit(r), del: (r) => confirmDelete(r, null) };

function build() {
  const title = h('b', { 'aria-live': 'polite' });
  const prev = h('button', { type: 'button', class: 'ibtn', 'aria-label': '이전 날', html: icon('left'), onclick: () => go(-1) });
  const next = h('button', { type: 'button', class: 'ibtn', 'aria-label': '다음 날', html: icon('right'), onclick: () => go(1) });
  const segEl = h('div', { class: 'tseg' });
  const sg = seg(segEl, ['그래프', '목록'], mode, (i) => { mode = i; saveMode(i); render(true); });
  const body = h('div', { class: 'tbody' });
  root.replaceChildren(h('div', { class: 'pg' }, h('div', { class: 'dayrow' }, prev, title, next), segEl, body));
  parts = { title, prev, next, body, sg, segEl };
}

function go(dir) {
  const t = dayStart(Date.now());
  const n = day + dir * DAY;
  if (n > t) return;
  day = n; swiped = null;
  render(true);
}

function render(replay = false) {
  queued = false;
  if (!root || !parts) return;
  if (!replay && (sheetOpen() || down)) { dirty = true; return; }
  dirty = false;
  if (!replay) swiped = parts.body.querySelector('.it.swiped')?.dataset.id || null;
  const now = Date.now();
  lastMin = Math.floor(now / MIN);
  const { title, prev, next, body } = parts;
  title.textContent = dateTitle(day);
  next.disabled = day >= dayStart(now);
  prev.disabled = false;
  const both = wideQ.matches;
  parts.sg.set(mode);
  parts.segEl.classList.toggle('both', both);
  parts.body.classList.toggle('two', both);
  const babies = visibleBabies();
  const records = store.list();
  body.classList.toggle('one', babies.length < 2);
  // 이름 칸 폭: 가장 긴 이름이 다 보이게(글자당 14px, 6자까지). "김시영"이 "김..."으로 잘리지 않게
  const longest = Math.max(2, ...babies.map((b) => [...String(b.name || '')].length));
  // 좁은 휴대폰(400px 이하)은 3자까지 한 줄, 더 긴 이름은 두 줄로 접음(자르지 않음)
  const perLine = (globalThis.innerWidth || 999) <= 400 ? 3 : 6;
  body.style.setProperty('--nmw', `${Math.min(perLine, longest) * 14 + 2}px`);
  if (both) {
    body.replaceChildren(
      h('div', { class: 'tcol', 'data-col': 'dial' }, dialPane(babies, records, now)),
      h('div', { class: 'tcol', 'data-col': 'list' }, listPane(babies, records, now)));
  } else if (mode === 0) {
    body.replaceChildren(...dialPane(babies, records, now));
  } else {
    body.replaceChildren(...listPane(babies, records, now));
  }
  if (replay) playScreen();
}

function dialPane(babies, records, now) {
  const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
  svg.setAttribute('id', 'dial'); svg.setAttribute('viewBox', '0 0 300 300'); svg.setAttribute('role', 'img');
  svg.setAttribute('aria-label', `${dateTitle(day)} 24시간 시계`);
  drawDial(svg, { babies, records, day, now });
  return [h('div', { class: 'dialcard' }, svg, legend(babies)), summary(babies, records, day, now)];
}

// 목록 쪽: 아기 고르기 · 항목 고르기 · (항목을 골랐으면 간격 표) · 줄
function listPane(babies, records, now) {
  if (filter && !babies.some((b) => b.id === filter)) filter = null;
  const shown = babies.filter((b) => !filter || b.id === filter);
  const all = dayRecords(records, new Set(shown.map((b) => b.id)), day, now);
  const recs = item ? all.filter((r) => r.item === item) : all;
  const gaps = item ? itemGaps(records, item) : null;
  return [filterChips(babies, recs.length), itemChips(all), gaps ? gapCard(shown, records, gaps, now) : null,
    listHead(), timeline(recs, babyById, now, canEdit() ? on : null, swiped, gaps)].filter(Boolean);
}

// 항목 고르기: 그 날 있는 항목만(고른 것은 없어도 남김). 고를 것이 하나뿐이면 없음
const ORDER = ['분유', '모유', '유축수유', '유축', '수면', '소변', '대변', '체온', '체중'];
function itemChips(all) {
  const names = [...new Set([...all.map((r) => r.item), ...(item ? [item] : [])])];
  if (names.length < 2 && !item) return null;
  const at = (n) => (ORDER.includes(n) ? ORDER.indexOf(n) : 99);
  names.sort((a, b) => at(a) - at(b) || a.localeCompare(b, 'ko'));
  const chip = (n, label) => h('button', { type: 'button', class: 'tap' + (item === n ? ' sel' : ''), 'aria-pressed': String(item === n), onclick: () => setItem(n) }, label);
  return h('div', { class: 'ifilt', role: 'group', 'aria-label': '항목' }, chip(null, '모든 항목'), names.map((n) => chip(n, n)));
}

// 고른 항목을 몇 시간마다 했는지: 횟수 · 평균 간격 · 가장 긴 간격 · (오늘이면) 마지막에서 지금까지
function gapCard(shown, records, gaps, now) {
  const xs = shown.map((b) => itemDay(records, b.id, item, day, gaps));
  const cols = shown.length === 1 ? 'grid-template-columns:minmax(72px,1fr) auto' : shown.length > 2 ? `grid-template-columns:72px repeat(${shown.length},minmax(0,1fr))` : 'grid-template-columns:minmax(0,1fr) minmax(0,1.1fr) minmax(0,1.1fr)';
  const row = (label, f, cls) => h('div', { class: 'r' + (cls ? ' ' + cls : ''), style: cols }, h('span', {}, label), xs.map((x, i) => f(x, shown[i])));
  const span = (ms) => h('b', {}, ms === null ? '–' : durText(ms / MIN));
  return h('div', { class: 'sum num gapsum' + (shown.length > 2 ? ' many' : ''), 'data-gap': item },
    row(item, (x, b) => h('b', { style: babyVars(b) + ';color:var(--cink)', title: b.name }, b.name), 'h'),
    row('횟수', (x) => h('b', {}, `${x.n}회`)),
    row('평균 간격', (x) => span(x.avg)),
    row('최대 간격', (x) => span(x.max)),
    day === dayStart(now) ? row('마지막', (x) => h('b', {}, x.last === null ? '–' : now - x.last < MIN ? '방금' : `${durText((now - x.last) / MIN)} 전`)) : null);
}

// 아기가 한 명이면 거를 것이 없어 칩 없이 [+]만(이름 칸도 숨김: .one)
function filterChips(babies, n) {
  const one = babies.length < 2;
  return h('div', { class: 'filt' },
    one ? h('span', { class: 'fcnt num' }, `기록 ${n}개`) : null,
    one ? null : h('button', { type: 'button', class: 'tap' + (filter === null ? ' sel' : ''), 'aria-pressed': String(filter === null), onclick: () => setFilter(null) }, '전체'),
    one ? null : babies.map((b) => h('button', { type: 'button', class: 'tap' + (filter === b.id ? ' sel' : ''), 'aria-pressed': String(filter === b.id), onclick: () => setFilter(b.id) },
      h('i', { style: babyVars(b) + ';background:var(--c)' }), b.name)),
    canEdit() ? h('button', { type: 'button', class: 'addp tap', 'aria-label': '지난 기록 추가', html: icon('plus'), onclick: () => openRecordEdit(null, { day }) }) : null);
}

function setItem(n) { item = n; swiped = null; render(true); }
function setFilter(id) { filter = id; swiped = null; render(true); }

function schedule() {
  if (queued) return;
  queued = true;
  queueMicrotask(() => render());
}

registerScreen('today', {
  mount(el) {
    root = el;
    day = dayStart(Date.now()); filter = null; item = null; swiped = null; down = false; mode = savedMode();
    build();
    setOnSheetClosed(() => { if (dirty) schedule(); });
    setAddedHook((rec) => { day = dayStart(rec.start); filter = null; if (item !== rec.item) item = null; render(true); });
    // 줄을 밀거나 누르는 동안은 다시 그리지 않음
    const pd = (e) => { if (e.target.closest?.('.it .fg')) down = true; };
    const pu = () => { if (!down) return; down = false; if (dirty) schedule(); };
    el.addEventListener('pointerdown', pd);
    window.addEventListener('pointerup', pu); window.addEventListener('pointercancel', pu);
    el._off = () => { window.removeEventListener('pointerup', pu); window.removeEventListener('pointercancel', pu); };
    unsub = store.subscribe(schedule);
    wideQ.addEventListener('change', onWide);
    timer = setInterval(() => { if (Math.floor(Date.now() / MIN) !== lastMin) render(); else if (dirty && !sheetOpen() && !down) render(); }, 1000);
    render();
  },
  unmount() {
    unsub?.(); unsub = null;
    clearInterval(timer); timer = null;
    root?._off?.();
    wideQ.removeEventListener('change', onWide);
    setAddedHook(null);
    root = null; parts = null;
  },
});
