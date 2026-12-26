// 오늘(9판): 날짜 넘기기 + [그래프|목록](고른 쪽은 기기에 기억) + 목록 쪽 [+] 지난 기록. 그래프는 시계·합계 표(dial.js), 목록은 필터·열 이름·줄(timeline.js).
// 사본이 바뀌면 다시 그림(창이 떠 있거나 줄을 밀고 있는 동안은 미룸). 그래프·목록 모양은 시안 그대로.
import { layer } from '../back.js';
import { registerScreen, playScreen } from '../shell.js';
import * as store from '../store.js';
import { h } from '../ui/dom.js';
import { icon } from '../ui/icons.js';
import { seg } from '../ui/seg.js';
import { dateTitle, dayStart, durText } from '../time.js';
import { visibleBabies, canEdit, sheetOpen, setOnSheetClosed, babyVars, MIN, DAY } from './home/common.js';
import { setMoreExtras } from './home.js';
import { drawDial, legend, summary, dialHit, paintPick } from './dial.js';
import { dayRecords, timeline, listHead, ICON_OF, gapOnly, itemGaps, itemDay, itemsOf, groupNames } from './timeline.js';
import { openRecordEdit, confirmDelete, setAddedHook, babyById } from './record-edit.js';

// 홈 더보기 끝에 [지난 기록 추가] (보기 권한은 없음)
setMoreExtras((baby) => (canEdit() ? [{ label: '지난 기록 추가', run: () => openRecordEdit(null, { babyId: baby.id }) }] : []));

let root = null, unsub = null, timer = null, queued = false, dirty = false, lastMin = 0, down = false;
let day = 0, mode = 0, filter = null, item = null, swiped = null, pick = null; // mode 0 그래프, 1 목록. filter 아기, item 항목, pick 시계에서 고른 것
const VIEW_KEY = 'bl.todayView';
const savedMode = () => { try { return localStorage.getItem(VIEW_KEY) === 'list' ? 1 : 0; } catch { return 0; } };
const saveMode = (m) => { try { localStorage.setItem(VIEW_KEY, m ? 'list' : 'graph'); } catch { /* 기억 못 해도 이번엔 그대로 */ } };
const wideQ = window.matchMedia('(min-width:768px)'); // 태블릿: 그래프와 목록을 한 화면에(가로는 나란히, 세로는 위아래)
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
  root.replaceChildren(h('div', { class: 'pg' }, h('div', { class: 'dayrow' }, prev, title, next), h('div', { class: 'segrow' }, segEl), body));
  parts = { title, prev, next, body, sg, segEl };
}

function go(dir) {
  const t = dayStart(Date.now());
  const n = day + dir * DAY;
  if (n > t) return;
  day = n; swiped = null; pick = null;
  render(true);
}

function render(replay = false) {
  queued = false;
  if (!root || !parts) return;
  if (!replay && (sheetOpen() || down)) { dirty = true; return; }
  dirty = false;
  const listTop = replay ? 0 : parts.body.querySelector('.tl')?.scrollTop || 0; // 저절로 다시 그릴 때 보던 자리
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
  // [+]는 권한이 바뀌면 그 자리에서 생기거나 사라짐. 가로 태블릿은 목록 쪽 줄에 있음
  const segRow = parts.segEl.parentElement;
  segRow.classList.toggle('both', both);
  segRow.querySelector('.addp')?.remove();
  if (!both && canEdit()) segRow.append(addBtn());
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
      h('div', { class: 'tcol', 'data-col': 'list' }, h('div', { class: 'lcard' }, listPane(babies, records, now))));
  } else if (mode === 0) {
    body.replaceChildren(...dialPane(babies, records, now));
  } else {
    body.replaceChildren(...listPane(babies, records, now));
  }
  body.dataset.mode = both ? 'two' : mode ? 'list' : 'graph';
  if (listTop) { const tl = body.querySelector('.tl'); if (tl) tl.scrollTop = listTop; }
  if (replay) playScreen();
}

function dialPane(babies, records, now) {
  const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
  svg.setAttribute('id', 'dial'); svg.setAttribute('viewBox', '0 0 300 300'); svg.setAttribute('role', 'img');
  svg.setAttribute('aria-label', `${dateTitle(day)} 24시간 시계`);
  drawDial(svg, { babies, records, day, now });
  const leg = legend(babies), data = { babies, records, day, now };
  if (pick) { // 다시 그려도 고른 것은 그대로(지워졌으면 풂)
    const rec = pick.rec && records.find((r) => r.id === pick.rec.id && !r.deleted);
    pick = babies.some((b) => b.id === pick.baby.id) && (rec || !pick.rec) ? { ...pick, rec } : null;
  }
  paintPick(svg, leg, pick, data);
  touchDial(svg, leg, data);
  return [h('div', { class: 'dialcard' }, svg, leg), summary(babies, records, day, now, item, pickSum)];
}

// 시계를 누르거나 끎: 그 자리의 기록을 시계에 보여 주고, 목록이 옆에 있으면 그 줄도 표시. 같은 것을 다시 누르거나 가운데·흰 바탕을 누르면 풂
function touchDial(svg, leg, data) {
  let from = null, moved = false;
  const at = (e, loose) => { const b = svg.getBoundingClientRect(), k = 300 / Math.min(b.width, b.height); return dialHit(data, (e.clientX - b.left - b.width / 2) * k + 150, (e.clientY - b.top - b.height / 2) * k + 150, loose); };
  const set = (p) => { const was = pick?.rec?.id; pick = p; paintPick(svg, leg, pick, data); if (pick?.rec?.id !== was) redrawList(); };
  svg.addEventListener('pointerdown', (e) => {
    if (e.button) return;
    const p = at(e);
    from = { x: e.clientX, y: e.clientY, bg: !p, same: (!!p?.rec && p.rec.id === pick?.rec?.id) }; moved = false;
    try { svg.setPointerCapture(e.pointerId); } catch { /* 못 잡아도 누르기는 됨 */ }
    if (p) set(p);
  });
  svg.addEventListener('pointermove', (e) => {
    if (!from) return;
    if (!moved && Math.hypot(e.clientX - from.x, e.clientY - from.y) < 6) return;
    moved = true;
    const p = at(e, true);
    if (p) set(p);
  });
  svg.addEventListener('pointerup', () => { if (from && !moved) { if (from.bg) unpick(); else if (from.same) set(null); } from = null; });
  svg.addEventListener('pointercancel', () => { from = null; });
}

// 흰 바탕을 누름: 고른 것을 풀고 전체로. 태블릿은 시계 옆 합계 줄에서 고른 항목도 함께 풂
function unpick() {
  const both = wideQ.matches;
  if (!pick && !(both && item)) return;
  pick = null;
  if (both) item = null;
  render();
}
const onBlank = (e) => { if ((pick || !e.target.closest('.lcard')) && !e.target.closest('#dial,button,a,input,.it')) unpick(); };

// 시계에서 고른 것이 바뀌면 옆 목록만 다시 그림(시계는 누르는 중이라 그대로)
function redrawList() {
  parts?.body.querySelector('.lcard')?.replaceChildren(...listPane(visibleBabies(), store.list(), Date.now()));
}

// 합계 표의 줄을 누름: 목록을 그 항목만으로(같은 줄을 다시 누르면 전체). 휴대폰은 목록 쪽으로 넘어감
function pickSum(name) {
  if (wideQ.matches) return setItem(item === name ? null : name);
  mode = 1;
  setItem(name);
}

// 목록 쪽: 아기 고르기 · 항목 고르기 · (항목을 골랐으면 간격 표) · 줄
function listPane(babies, records, now) {
  if (filter && !babies.some((b) => b.id === filter)) filter = null;
  const one = wideQ.matches && pick?.rec; // 태블릿: 시계에서 고른 기록 하나만
  if (one) return [h('div', { class: 'filt' }, h('b', { class: 'fcnt' }, '고른 기록'), h('button', { type: 'button', class: 'allb tap', onclick: () => { pick = null; render(true); } }, '전체 보기'), addBtn()), listHead(), timeline([one], babyById, now, canEdit() ? on : null, swiped)];
  const shown = babies.filter((b) => !filter || b.id === filter);
  const all = dayRecords(records, new Set(shown.map((b) => b.id)), day, now);
  const recs = item ? all.filter((r) => itemsOf(item).includes(r.item)) : all;
  const gaps = item ? itemGaps(records, item) : null;
  return [filterChips(babies, recs.length, itemPick(dayRecords(records, new Set(babies.map((b) => b.id)), day, now))), gaps ? gapCard(shown, records, gaps, now) : null,
    listHead(gaps && gapOnly(recs, now) ? '간격' : '내용'), timeline(recs, babyById, now, canEdit() ? on : null, swiped, gaps)].filter(Boolean);
}

// 항목 고르기: 그 날 있는 항목만(고른 것은 없어도 남김). 아기를 바꿔도 목록이 달라지지 않게 모든 아기 기록에서 모음
const ORDER = ['수유', '분유', '모유', '유축수유', '유축', '수면', '기저귀', '소변', '대변', '체온', '체중'];
const itemIcon = (n) => h('i', { class: 'ii', html: icon(n ? ICON_OF(n) : 'blocks', 1.9) });
function itemPick(all) {
  const items = new Set(all.map((r) => r.item));
  for (const g of groupNames) if (itemsOf(g).filter((n) => items.has(n)).length > 1) items.add(g); // 둘 이상 섞였으면 묶음으로도
  if (item) items.add(item);
  if (!items.size) return null;
  return h('button', { type: 'button', class: 'ipick tap' + (item ? ' on' : ''), 'data-pick': '', 'aria-label': `항목: ${item || '전체'}`, 'aria-haspopup': 'menu', 'aria-expanded': 'false', onclick: (e) => openMenu(e.currentTarget, items) },
    itemIcon(item), h('b', {}, item || '전체'), h('i', { class: 'dn', html: icon('chev', 2.2) }));
}

// 항목 목록: 버튼이 같은 폭 그대로 아래로 늘어난 모양(맨 윗줄 = 지금 고른 것, 아래 = 나머지). 바깥을 누르거나 Esc면 닫힘
let closeMenu = null;
function openMenu(btn, items) {
  if (closeMenu) return closeMenu();
  const at = (n) => (ORDER.includes(n) ? ORDER.indexOf(n) : 99);
  const names = [...items].sort((a, b) => at(a) - at(b) || a.localeCompare(b, 'ko'));
  const row = (n, label) => h('button', { type: 'button', role: 'menuitem', class: 'mi', onclick: () => { closeMenu(); setItem(n); } }, itemIcon(n), h('span', {}, label));
  const menu = h('div', { class: 'imenu', role: 'menu', 'aria-label': '항목' },
    h('button', { type: 'button', class: 'mh', 'aria-label': '닫기', onclick: () => closeMenu() }, itemIcon(item), h('b', {}, item || '전체'), h('i', { class: 'dn', html: icon('chev', 2.2) })),
    item ? row(null, '전체') : null, names.filter((n) => n !== item).map((n) => row(n, n)));
  const back = h('div', { class: 'imenu-back', onclick: () => closeMenu() });
  const b = btn.getBoundingClientRect();
  const top = b.top;
  menu.style.minWidth = `${b.width}px`;
  menu.style.setProperty('--h', `${b.height}px`);
  menu.style.top = `${top}px`;
  menu.style.right = `${document.documentElement.clientWidth - b.right}px`;
  menu.style.maxHeight = `${Math.max(180, innerHeight - top - 84)}px`;
  const key = (e) => { if (e.key === 'Escape') closeMenu(); };
  const left = layer(() => closeMenu?.());
  closeMenu = () => { left(); back.remove(); menu.classList.add('bye'); setTimeout(() => menu.remove(), 190); removeEventListener('keydown', key); removeEventListener('resize', moved); removeEventListener('scroll', moved, true); btn.setAttribute('aria-expanded', 'false'); closeMenu = null; };
  const moved = (e) => { if (e.type === 'resize' || !menu.contains(e.target)) closeMenu?.(); }; // 화면이 움직이면 자리가 어긋나므로 닫음
  addEventListener('keydown', key); addEventListener('resize', moved); addEventListener('scroll', moved, true);
  btn.setAttribute('aria-expanded', 'true');
  [...menu.children].forEach((e, i) => e.style.setProperty('--i', i));
  document.body.append(back, menu);
  menu.firstChild.focus({ preventScroll: true });
}

// 고른 항목을 몇 시간마다 했는지: 아기마다 한 줄, 횟수 · 평균 간격 · (오늘이면) 마지막에서 지금까지
function gapCard(shown, records, gaps, now) {
  const today = day === dayStart(now);
  const line = (cls, cells) => h('div', { class: 'gr' + cls }, cells);
  return h('div', { class: 'gapt num' + (today ? '' : ' past'), 'data-gap': item },
    line(' h', [h('span', {}, ''), h('span', {}, '횟수'), h('span', {}, '평균 간격'), today ? h('span', {}, '마지막') : null]),
    shown.map((b) => {
      const x = itemDay(records, b.id, item, day, gaps);
      return line('', [h('b', { class: 'gn', style: babyVars(b) + ';color:var(--cink)' }, b.name), h('b', {}, `${x.n}회`), h('b', {}, x.avg === null ? '–' : durText(x.avg / MIN)),
        today ? h('b', {}, x.last === null ? '–' : now - x.last < MIN ? '방금' : `${durText((now - x.last) / MIN)} 전`) : null]);
    }));
}

// 아기가 한 명이면 거를 것이 없어 칩 없이 [+]만(이름 칸도 숨김: .one)
function filterChips(babies, n, pick) {
  const one = babies.length < 2;
  return h('div', { class: 'filt' },
    one ? h('span', { class: 'fcnt num' }, `기록 ${n}개`) : null,
    one ? null : h('button', { type: 'button', class: 'tap' + (filter === null ? ' sel' : ''), 'aria-pressed': String(filter === null), onclick: () => setFilter(null) }, '전체'),
    one ? null : babies.map((b) => h('button', { type: 'button', class: 'tap' + (filter === b.id ? ' sel' : ''), 'aria-pressed': String(filter === b.id), onclick: () => setFilter(b.id) },
      h('i', { style: babyVars(b) + ';background:var(--c)' }), b.name)),
    pick, wideQ.matches ? addBtn() : null);
}

const addBtn = () => (canEdit() ? h('button', { type: 'button', class: 'addp tap', 'aria-label': '지난 기록 추가', html: icon('plus'), onclick: () => openRecordEdit(null, { day }) }) : null);
function setItem(n) { item = n; pick = null; swiped = null; render(true); }
function setFilter(id) { filter = id; pick = null; swiped = null; render(true); }

function schedule() {
  if (queued) return;
  queued = true;
  queueMicrotask(() => render());
}

registerScreen('today', {
  mount(el) {
    root = el;
    day = dayStart(Date.now()); filter = null; item = null; swiped = null; pick = null; down = false; mode = savedMode();
    build();
    setOnSheetClosed(() => { if (dirty) schedule(); });
    setAddedHook((rec) => { day = dayStart(rec.start); filter = null; if (item && !itemsOf(item).includes(rec.item)) item = null; render(true); });
    // 줄을 밀거나 누르는 동안은 다시 그리지 않음
    const pd = (e) => { if (e.target.closest?.('.it .fg, #dial')) down = true; };
    const pu = () => { if (!down) return; down = false; if (dirty) schedule(); };
    el.addEventListener('pointerdown', pd);
    el.addEventListener('click', onBlank);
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
