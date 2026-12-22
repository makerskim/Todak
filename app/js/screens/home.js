// 홈(9판): 날짜·요일·시계 한 줄 + 아기 카드. 사본이 바뀌면 다시 그림(창이 떠 있으면 닫힌 뒤). 흐르는 시간은 1초마다 글자만 바꿈.
import { registerScreen } from '../shell.js';
import * as store from '../store.js';
import { h } from '../ui/dom.js';
import { dateTitle, dayLabel, wallClock, clock } from '../time.js';
import { visibleBabies, canEdit, sheetOpen, setOnSheetClosed, MIN } from './home/common.js';
import { babyCard } from './home/card.js';
import { tapItem, stop, editRecord, setRerender } from './home/actions.js';
import { openMore } from './home/more.js';
import { tabletHome } from './home/tablet.js';
import { TABLET_MIN } from './home/layout.js';
import { itemOf } from './home/buttons.js';

export { setMoreExtras } from './home/more.js';

let root = null, unsub = null, timer = null, queued = false, dirty = false, lastMin = 0, bump = null, rzTimer = null, viewKey = '';
const isTablet = () => matchMedia(`(min-width:${TABLET_MIN}px)`).matches;
// 휴대폰은 모드가 바뀔 때만 다시 그림(주소창·키보드로 높이가 변해도 그대로). 태블릿만 크기를 키로 씀
const curKey = () => (isTablet() ? `t:${innerWidth}x${innerHeight}` : 'p');

const on = {
  tap: (baby, btn) => { bump = { id: baby.id, item: itemOf(btn) }; tapItem(baby, btn); schedule(); },
  more: (baby) => openMore(baby),
  stop: (baby, r) => stop(baby, r),
  edit: (baby, r) => editRecord(r),
};

function render() {
  queued = false;
  if (!root) return;
  if (sheetOpen() && root.firstChild) { dirty = true; return; } // 처음 그리기는 창(로그인 직후 이름 창)이 떠 있어도 함
  dirty = false;
  const now = Date.now();
  lastMin = Math.floor(now / MIN);
  const editable = canEdit();
  const ctx = { now, editable, on, onLoad: schedule };
  const babies = visibleBabies();
  viewKey = curKey();
  if (isTablet()) root.replaceChildren(tabletHome(babies, { ...ctx, title: dateHead(now) }, innerWidth, innerHeight));
  else root.replaceChildren(h('div', { class: 'pg' + (babies.length === 1 ? ' solo' : babies.length === 2 ? ' duo' : '') }, h('div', { class: 'date' }, dateHead(now)),
    h('div', { class: 'babies' }, babies.map((b) => babyCard(b, ctx)))));
  if (bump) {
    const ab = root.querySelector(`[data-baby="${CSS.escape(bump.id)}"] :is(.a8,.tl8)[data-item="${CSS.escape(bump.item)}"]`);
    bump = null;
    if (ab) { ab.classList.remove('bump'); void ab.offsetWidth; ab.classList.add('bump'); }
  }
}

// 맨 위 왼쪽: 날짜·요일 + 시계(켜 둔 화면에서 지금 시각이 보이게). 분이 바뀌면 화면 전체를 다시 그리며 함께 바뀜
function dateHead(now) {
  return h('span', { class: 'dhead', 'aria-label': `${dateTitle(now)} ${wallClock(now)}` },
    h('span', { class: 'dd' }, dayLabel(now)), h('time', { class: 'clk num', 'data-clock': '' }, wallClock(now)));
}

function schedule() {
  if (queued) return;
  queued = true;
  queueMicrotask(render);
}

function tick() {
  if (document.hidden) return; // 보이지 않을 때는 쉼(돌아오면 바로 맞춤)
  const now = Date.now();
  if (Math.floor(now / MIN) !== lastMin || (dirty && !sheetOpen())) return render();
  root?.querySelectorAll('.now .val[data-start], .lv .tm[data-start]').forEach((e) => { e.textContent = clock(now - Number(e.dataset.start)); });
}

// 창 크기·돌림이 바뀌면 배치를 다시 맞춤(잠깐 모았다가 한 번)
function onResize() {
  clearTimeout(rzTimer);
  rzTimer = setTimeout(() => { if (root && viewKey !== curKey()) schedule(); }, 60);
}

registerScreen('home', {
  mount(el) {
    root = el;
    setRerender(schedule);
    setOnSheetClosed(() => { if (dirty) schedule(); });
    unsub = store.subscribe(schedule);
    timer = setInterval(tick, 1000);
    addEventListener('resize', onResize);
    document.addEventListener('visibilitychange', tick);
    render();
  },
  unmount() {
    unsub?.(); unsub = null;
    clearInterval(timer); timer = null;
    removeEventListener('resize', onResize); clearTimeout(rzTimer);
    document.removeEventListener('visibilitychange', tick);
    root = null;
  },
});
