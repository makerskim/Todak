// 설정 · 홈 버튼(설계 14.6): 홈처럼 네모 칸. 끌어서 자리 바꾸기, 눌러서 켜고 끄기(끄면 홈에서 숨김), [버튼 추가].
// 가족 모두 같음(시트 설정 탭 "버튼"), 관리자만 바꿈 — 다른 권한은 읽기만. 저장은 사본에 먼저(바로 홈에 보임) → settings.save,
// 인터넷이 없으면 기기에 두었다가 다시 보냄. 받아온 옛 값이 보내는 중인 값을 덮지 않음(store.addSettingsFilter).
// 새 버튼 이름은 만든 뒤 바꾸지 않음(기록 항목 = 이름이라, 바꾸려면 숨기고 새로 추가).
import { registerScreen, showTab } from '../../shell.js';
import * as store from '../../store.js';
import { call, ApiError } from '../../api.js';
import { h } from '../../ui/dom.js';
import { icon, CUSTOM_ICONS } from '../../ui/icons.js';
import { seg } from '../../ui/seg.js';
import { toast } from '../../ui/toast.js';
import { sheet, button, sheetOpen, setOnSheetClosed } from '../home/common.js';
import { allButtons, NAME_MAX, MAX_BUTTONS, RESERVED } from '../home/buttons.js';
import { errText } from './sheets.js';
import * as outbox from '../../outbox.js';

// ── 저장(사본 먼저, 못 보내면 다시) ──
const KEY = 'bl.buttonsq'; // 못 보낸 버튼 목록(로그아웃하면 auth.js가 지움)
const ls = () => (typeof localStorage !== 'undefined' ? localStorage : null);
let timer = null, sending = false, tries = 0, inflight = null;
const readQ = () => { try { return JSON.parse(ls()?.getItem(KEY) || 'null'); } catch { return null; } };
store.addSettingsFilter((s) => { const q = readQ(); return q ? { ...s, buttons: q } : s; });

const plain = (b) => {
  const o = { id: b.id, name: b.name, icon: b.icon, kind: b.kind };
  if (b.kind === 'value' && !b.base) { o.unit = b.unit; o.step = b.step; }
  o.on = b.on;
  if (b.base) o.base = true;
  return o;
};

/** 버튼 목록 저장: 바로 사본에, 그다음 서버로 */
export function saveButtons(list) {
  const q = list.map(plain);
  try { ls()?.setItem(KEY, JSON.stringify(q)); } catch (e) { store.saveFailed(e); }
  store.state.settings = { ...store.state.settings, buttons: q };
  store.changed();
  tries = 0;
  send();
}

function send() {
  if (!readQ()) return Promise.resolve();
  if (sending) { timer = timer || setTimeout(() => { timer = null; send(); }, 300); return inflight; }
  clearTimeout(timer); timer = null;
  sending = true;
  inflight = sendNow();
  return inflight;
}

/** 못 보낸 버튼 목록을 지금 보냄(보내는 중이면 기다림). 남은 것이 없으면 true — 기록 보내기 전에 outbox가 부름 */
export async function flushButtons() {
  if (sending && inflight) await inflight;
  if (readQ()) await send();
  return !readQ();
}
outbox.setBeforeSend(flushButtons);
outbox.setHeld(() => !!readQ());

async function sendNow() {
  const mine = readQ();
  const same = () => JSON.stringify(readQ()) === JSON.stringify(mine);
  try {
    const r = await call('settings.save', { settings: { buttons: mine } });
    if (same()) { ls()?.removeItem(KEY); store.state.settings = r.settings; store.changed(); }
  } catch (e) {
    if (e instanceof ApiError && !['network', 'busy', 'server', 'bad_response'].includes(e.err)) { // 거절(권한·검사): 버리고 서버 값으로
      if (same()) ls()?.removeItem(KEY);
      toast(errText(e));
      import('../../sync.js').then((x) => x.pull());
    } else { // 인터넷 없음·바쁨: 조금 뒤 다시
      tries++;
      timer = setTimeout(() => { timer = null; send(); }, Math.min(60000, 2000 * 2 ** (tries - 1)));
    }
  } finally { sending = false; }
}
if (typeof window !== 'undefined') {
  window.addEventListener('online', () => { tries = 0; send(); });
  if (readQ()) setTimeout(send, 0);
}

// ── 화면: 홈처럼 네 칸씩. 끌어서 자리를 옮기고, 누르면 켜고 끔 ──
const COLS = 4;
const isAdmin = () => store.state.me?.role === '관리자';

let root = null, unsub = null, dirty = false, dragging = false;

function tile(b, admin) {
  return h('button', { type: 'button', class: 'btile' + (b.on ? ' on' : ''), 'data-btn': b.id, role: 'switch', 'aria-checked': String(b.on), 'aria-label': `${b.name} 보이기`, disabled: !admin,
    onclick: () => { const list = allButtons(); const x = list.find((y) => y.id === b.id); x.on = !x.on; saveButtons(list); } },
    h('span', { class: 'bi', html: icon(b.icon) }), h('b', {}, b.name), h('span', { class: 'sw2' + (b.on ? ' on' : ''), 'aria-hidden': 'true' }));
}

function render() {
  if (!root) return;
  if (sheetOpen() || dragging) { dirty = true; return; }
  dirty = false;
  const admin = isAdmin();
  const list = allButtons(), left = COLS - (list.length % COLS); // 남는 자리는 [버튼 추가]가 채움
  const box = h('div', { class: 'bgrid', 'data-group': '버튼' }, list.map((b) => tile(b, admin)),
    admin ? h('button', { type: 'button', class: 'addb tap' + (left === COLS ? ' bar' : ''), style: `grid-column:span ${left}`, disabled: list.length >= MAX_BUTTONS, html: icon('plus', 2) + (left === 1 ? '추가' : '버튼 추가'), onclick: () => addSheet() }) : null);
  const note = h('div', { class: 'note2' }, '관리자만 바꿈');
  root.replaceChildren(h('div', { class: 'pg' },
    h('div', { class: 'top' }, h('div', { class: 'tt' }, h('button', { type: 'button', class: 'lnk back', 'aria-label': '뒤로', html: icon('left', 2), onclick: () => showTab('settings') }), h('h3', {}, '홈 버튼'))),
    note, box));
  if (!admin) return;
  // 한 화면에 다 들어오면 바로 끌고, 길어서 넘겨 봐야 하면 꾹 눌러 끎(넘기기와 헷갈리지 않게)
  const long = document.documentElement.scrollHeight > innerHeight + 4;
  box.classList.toggle('long', long);
  note.textContent = `눌러서 켜고 끄기 · ${long ? '꾹 눌러 끌면' : '끌어서'} 자리 바꾸기`;
  dragSort(box, long);
}
const schedule = () => queueMicrotask(render);

/** 칸을 끌어 자리 바꾸기(손가락·마우스 모두 pointer). 놓으면 바뀐 순서로 저장. long = 꾹 누른 뒤에만 */
function dragSort(box, long) {
  const tiles = () => [...box.querySelectorAll('[data-btn]')];
  const ids = () => tiles().map((t) => t.dataset.btn);
  box.addEventListener('touchmove', (e) => { if (dragging) e.preventDefault(); }, { passive: false });
  box.addEventListener('contextmenu', (e) => e.preventDefault());
  box.addEventListener('pointerdown', (e) => {
    const el = e.target.closest('[data-btn]');
    if (!el || e.button > 0 || dragging) return;
    const before = ids(), touch = e.pointerType !== 'mouse';
    const x0 = e.clientX, y0 = e.clientY, l0 = el.offsetLeft, t0 = el.offsetTop;
    let on = false, hold = 0;
    const lift = () => { on = dragging = true; el.classList.add('lift'); try { el.setPointerCapture(e.pointerId); } catch { /* 이미 뗌 */ } navigator.vibrate?.(8); };
    const swap = (x, y) => {
      const others = tiles().filter((t) => t !== el), b = box.getBoundingClientRect();
      const to = others.find((t) => x > b.left + t.offsetLeft && x < b.left + t.offsetLeft + t.offsetWidth && y > b.top + t.offsetTop && y < b.top + t.offsetTop + t.offsetHeight);
      if (!to) return;
      const was = new Map(others.map((t) => [t, [t.offsetLeft, t.offsetTop]]));
      const all = tiles();
      if (all.indexOf(to) > all.indexOf(el)) to.after(el); else to.before(el);
      for (const [t, [l, p]] of was) if (t.offsetLeft !== l || t.offsetTop !== p) t.animate?.([{ transform: `translate(${l - t.offsetLeft}px,${p - t.offsetTop}px)` }, { transform: 'none' }], { duration: 180, easing: 'cubic-bezier(.32,.72,0,1)' });
      navigator.vibrate?.(3);
    };
    const move = (ev) => {
      if (ev.pointerId !== e.pointerId) return;
      const dx = ev.clientX - x0, dy = ev.clientY - y0;
      if (!on) {
        if (Math.hypot(dx, dy) < 8) return;
        if (long && touch) return end(); // 넘겨 보는 중
        lift();
      }
      swap(ev.clientX, ev.clientY);
      el.style.transform = `translate(${dx - (el.offsetLeft - l0)}px,${dy - (el.offsetTop - t0)}px) scale(1.05)`;
    };
    const end = () => {
      clearTimeout(hold);
      removeEventListener('pointermove', move); removeEventListener('pointerup', end); removeEventListener('pointercancel', end);
      if (!on) return;
      // 끌고 놓은 것이 누르기(켜고 끄기)로 이어지지 않게
      const eat = (ev) => { ev.stopPropagation(); ev.preventDefault(); };
      box.addEventListener('click', eat, { capture: true, once: true });
      setTimeout(() => box.removeEventListener('click', eat, true), 60);
      el.classList.remove('lift'); el.style.transform = '';
      dragging = false;
      const after = ids();
      if (after.join() !== before.join()) {
        const list = allButtons();
        saveButtons(after.map((id) => list.find((b) => b.id === id)).filter(Boolean));
      } else if (dirty) schedule();
    };
    if (long && touch) hold = setTimeout(lift, 280);
    addEventListener('pointermove', move); addEventListener('pointerup', end); addEventListener('pointercancel', end);
  });
}

const ICON_NAMES = { blocks: '블록', bath: '목욕', stroller: '유모차', pill: '약', bowl: '그릇', diaper: '기저귀', book: '책', music: '음악', star: '별', heart: '하트', hand: '손', bottle2: '젖병' };
const KINDS = [['time', '시간', '누르면 시작, 다시 누르면 종료'], ['once', '한 번', '누르면 바로 기록'], ['value', '숫자', '누르면 눈금 창에서 숫자 입력']];
const len = (s) => [...s].length;
const stepOk = (t) => { const n = Number(String(t).trim()); return String(t).trim() !== '' && Number.isFinite(n) && n > 0 && n <= 1000 && Math.abs(Math.round(n * 100) - n * 100) < 1e-6; };

/** [+ 버튼 추가] 창: 이름(1~6자) · 아이콘 12개 · 종류(시간·한 번·숫자) · 숫자면 단위·눈금 간격 → 맨 뒤에 추가 */
export function addSheet() {
  const d = { name: '', icon: CUSTOM_ICONS[0], kind: 0, unit: '', step: '1' };
  const pv = h('span', { class: 'pvi', html: icon(d.icon) });
  const pvn = h('span', { class: 'pvn' }, '');
  const nameIn = h('input', { class: 'inp', type: 'text', 'aria-label': '이름', placeholder: '예: 터미타임', autocomplete: 'off', enterkeyhint: 'done' });
  const cnt = h('small', { class: 'num' }, `0/${NAME_MAX}`);
  const msg = h('div', { class: 'msgline', role: 'alert' });
  const icg = h('div', { class: 'icg', role: 'group', 'aria-label': '아이콘' }, CUSTOM_ICONS.map((n) => h('button', {
    type: 'button', class: 'tap' + (n === d.icon ? ' sel' : ''), 'data-ic': n, 'aria-label': ICON_NAMES[n], 'aria-pressed': String(n === d.icon), html: icon(n),
    onclick: (e) => { d.icon = n; icg.querySelectorAll('button').forEach((x) => { const on = x === e.currentTarget; x.classList.toggle('sel', on); x.setAttribute('aria-pressed', String(on)); }); pv.innerHTML = icon(n); },
  })));
  const kindEl = h('div', { class: 'kind3' });
  const hint = h('div', { class: 'khint' });
  const unitIn = h('input', { class: 'inp', type: 'text', 'aria-label': '단위', placeholder: '예: g', autocomplete: 'off' });
  const stepIn = h('input', { class: 'inp num', type: 'text', inputmode: 'decimal', 'aria-label': '눈금 간격', autocomplete: 'off', value: d.step });
  const numBox = h('div', { class: 'numbox' }, h('div', { class: 'sl' }, '단위 · 눈금 간격'),
    h('div', { class: 'unitrow' }, h('label', { class: 'fin' }, unitIn), h('label', { class: 'fin' }, stepIn, h('small', {}, '씩'))));
  const add = button('cta ink tap', '추가', () => go(), { style: 'margin-top:20px' });

  const problem = () => {
    const n = d.name.trim();
    if (!n) return ' ';
    if (len(n) > NAME_MAX) return `이름 ${NAME_MAX}자까지`;
    if (/\s/.test(n)) return '띄어쓰기 없이';
    if (RESERVED.includes(n) || allButtons().some((b) => b.name === n)) return '같은 이름 있음';
    if (KINDS[d.kind][0] === 'value') {
      if (!d.unit.trim()) return ' ';
      if (len(d.unit.trim()) > 6) return '단위 6자까지';
      if (!stepOk(d.step)) return '간격 확인 필요';
    }
    return '';
  };
  const paint = () => {
    const n = d.name.trim();
    pvn.textContent = n || '이름';
    pvn.classList.toggle('ph', !n);
    cnt.textContent = `${len(n)}/${NAME_MAX}`;
    cnt.classList.toggle('bad', len(n) > NAME_MAX);
    const p = problem();
    msg.textContent = p.trim();
    add.classList.toggle('off', !!p);
    add.setAttribute('aria-disabled', p ? 'true' : 'false');
    hint.textContent = KINDS[d.kind][2];
    numBox.hidden = KINDS[d.kind][0] !== 'value';
  };
  nameIn.addEventListener('input', () => { d.name = nameIn.value; paint(); });
  unitIn.addEventListener('input', () => { d.unit = unitIn.value; paint(); });
  stepIn.addEventListener('input', () => { d.step = stepIn.value; paint(); });

  const s = sheet(null, h('div', { class: 'addbtn' },
    h('div', { class: 'shh' }, h('div', { class: 'prev', 'aria-hidden': 'true' }, pv, pvn), h('div', {}, h('h4', {}, '버튼 추가'), h('small', {}, '홈 버튼 맨 뒤에 추가'))),
    h('div', { class: 'sl' }, '이름'), h('label', { class: 'fin' }, nameIn, cnt), msg,
    h('div', { class: 'sl' }, '아이콘'), icg,
    h('div', { class: 'sl' }, '종류'), kindEl, hint,
    numBox, add));
  seg(kindEl, KINDS.map((k) => k[1]), 0, (i) => { d.kind = i; paint(); });
  paint();

  function go() {
    if (problem() || !s.close(true)) return;
    const kind = KINDS[d.kind][0];
    const b = { id: 'b' + crypto.randomUUID().replace(/-/g, '').slice(0, 10), name: d.name.trim(), icon: d.icon, kind, on: true };
    if (kind === 'value') { b.unit = d.unit.trim(); b.step = Number(String(d.step).trim()); }
    saveButtons([...allButtons(), b]);
    toast(`${b.name} 버튼 추가`);
  }
  return s;
}

registerScreen('buttons', {
  mount(el) {
    root = el;
    setOnSheetClosed(() => { if (dirty) schedule(); });
    unsub = store.subscribe(schedule);
    render();
  },
  unmount() { unsub?.(); unsub = null; root = null; dragging = false; },
});
