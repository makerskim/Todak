// 홈(시안 ③): 날짜 한 줄 + 아기 카드. 사본이 바뀌면 다시 그림(창이 떠 있으면 닫힌 뒤). 흐르는 시간은 1초마다 글자만 바꿈.
import { registerScreen } from '../shell.js';
import * as store from '../store.js';
import { h } from '../ui/dom.js';
import { dateTitle, clock } from '../time.js';
import { visibleBabies, canEdit, sheetOpen, setOnSheetClosed, MIN } from './home/common.js';
import { babyCard, wideQ } from './home/card.js';
import { tapItem, stop, editStart, pickEnd, setRerender } from './home/actions.js';
import { openMore } from './home/more.js';

export { setMoreExtras } from './home/more.js';

let root = null, unsub = null, timer = null, queued = false, dirty = false, lastMin = 0, bump = null;
const dismissed = new Map(); // 아직 진행 중? [계속]: 기록 id → 넘긴 배수

const on = {
  tap: (baby, item) => { bump = { id: baby.id, item }; tapItem(baby, item); schedule(); },
  more: (baby) => openMore(baby),
  stop: (baby, r) => stop(baby, r),
  edit: (baby, r) => editStart(baby, r),
  pickEnd: (baby, r) => pickEnd(baby, r),
  keep: (r, step) => { dismissed.set(r.id, step); render(); },
};

function render() {
  queued = false;
  if (!root) return;
  if (sheetOpen()) { dirty = true; return; }
  dirty = false;
  const now = Date.now();
  lastMin = Math.floor(now / MIN);
  const editable = canEdit();
  const ctx = { now, editable, dismissed, on, onLoad: schedule };
  const babies = visibleBabies();
  // 넓은 화면(태블릿)에서 아기 수만큼 세로 칸으로 나란히 놓는 데 쓰는 수. 휴대폰은 전과 같이 위아래로 쌓임.
  root.replaceChildren(h('div', { class: 'pg' }, h('div', { class: 'date' }, dateTitle(now)),
    h('div', { class: 'babies', 'data-n': String(Math.min(babies.length, 5)), style: `--n:${babies.length};--cols:${Math.ceil(babies.length / 2)}` }, babies.map((b) => babyCard(b, ctx)))));
  fitLives();
  if (bump) {
    const ab = root.querySelector(`.baby[data-baby="${CSS.escape(bump.id)}"] .a[data-item="${bump.item}"] .ab`);
    bump = null;
    if (ab) { ab.classList.remove('bump'); void ab.offsetWidth; ab.classList.add('bump'); }
  }
}

/** 태블릿: 진행 중 줄 높이를 가장 큰 칸에 맞춰, 버튼 줄이 모든 칸에서 같은 높이에 놓이게 함 */
function fitLives() {
  const b = root?.querySelector('.babies');
  if (!b) return;
  b.style.removeProperty('--lh');
  if (!wideQ.matches) return;
  b.style.setProperty('--lh', '0px');
  const hs = [...b.querySelectorAll('.lives')].map((e) => e.offsetHeight);
  b.style.setProperty('--lh', Math.max(0, ...hs) + 'px');
}
let fitT = 0;
const onResize = () => { cancelAnimationFrame(fitT); fitT = requestAnimationFrame(fitLives); };

function schedule() {
  if (queued) return;
  queued = true;
  queueMicrotask(render);
}

function tick() {
  const now = Date.now();
  if (Math.floor(now / MIN) !== lastMin || (dirty && !sheetOpen())) return render();
  root?.querySelectorAll('.now .val[data-start]').forEach((e) => { e.textContent = clock(now - Number(e.dataset.start)); });
}

registerScreen('home', {
  mount(el) {
    root = el;
    setRerender(schedule);
    setOnSheetClosed(() => { if (dirty) schedule(); });
    unsub = store.subscribe(schedule);
    wideQ.addEventListener('change', schedule);
    window.addEventListener('resize', onResize);
    document.fonts?.ready.then(onResize);
    timer = setInterval(tick, 1000);
    render();
  },
  unmount() {
    unsub?.(); unsub = null;
    wideQ.removeEventListener('change', schedule);
    window.removeEventListener('resize', onResize);
    clearInterval(timer); timer = null;
    root = null;
  },
});
