// 설정 · 버튼(설계 14.6, 시안 9판 phone-buttons · phone-add-button): 끌어서 순서 바꾸기, 끄고 켜기(홈에서 숨김), [+ 버튼 추가].
// 가족 모두 같음(시트 설정 탭 "버튼"), 관리자만 바꿈 — 다른 권한은 읽기만. 저장은 사본에 먼저(바로 홈에 보임) → settings.save,
// 인터넷이 없으면 기기에 두었다가 다시 보냄. 받아온 옛 값이 보내는 중인 값을 덮지 않음(store.setSettingsFilter).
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
store.setSettingsFilter((s) => { const q = readQ(); return q ? { ...s, buttons: q } : s; });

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

// ── 화면 ──
const KIND_TEXT = { 분유: '시간 · 양', 체온: '숫자 · 도', 체중: '숫자 · kg', 특이사항: '글' };
const kindText = (b) => (b.base && KIND_TEXT[b.id]) || (b.kind === 'time' ? '시간' : b.kind === 'once' ? '한 번' : b.kind === 'value' ? `숫자 · ${b.unit || ''}` : '글');
const isAdmin = () => store.state.me?.role === '관리자';

let root = null, unsub = null, dirty = false, dragging = false;

function row(b, admin) {
  const sw = h('button', { type: 'button', class: 'sw2 tap' + (b.on ? ' on' : ''), role: 'switch', 'aria-checked': String(b.on), 'aria-label': `${b.name} 보이기`, disabled: !admin,
    onclick: () => { const list = allButtons(); const x = list.find((y) => y.id === b.id); x.on = !x.on; saveButtons(list); } });
  return h('div', { class: 'row' + (b.on ? '' : ' off'), 'data-btn': b.id },
    admin ? h('span', { class: 'hd', role: 'button', 'aria-label': `${b.name} 순서 바꾸기`, html: icon('handle', 2) }) : null,
    h('span', { class: 'ri', html: icon(b.icon) }),
    h('span', { class: 'nmw' }, h('b', {}, b.name, b.base ? null : h('span', { class: 'newtag' }, '추가')), h('small', {}, kindText(b))),
    sw);
}

function render() {
  if (!root) return;
  if (sheetOpen() || dragging) { dirty = true; return; }
  dirty = false;
  const admin = isAdmin();
  const list = allButtons();
  const box = h('div', { class: 'list blist', 'data-group': '버튼' }, list.map((b) => row(b, admin)));
  if (admin) dragSort(box);
  root.replaceChildren(h('div', { class: 'pg' },
    h('div', { class: 'top' }, h('div', { class: 'tt' }, h('button', { type: 'button', class: 'lnk back', 'aria-label': '뒤로', html: icon('left', 2), onclick: () => showTab('settings') }), h('h3', {}, '버튼'))),
    h('div', { class: 'note2' }, admin ? '끌어서 순서 바꾸기 · 끄면 홈에서 숨김' : '관리자만 바꿈'),
    box,
    admin ? h('button', { type: 'button', class: 'addb tap', disabled: list.length >= MAX_BUTTONS, html: icon('plus', 2) + '버튼 추가', onclick: () => addSheet() }) : null));
}
const schedule = () => queueMicrotask(render);

/** 손잡이를 끌어 줄 순서 바꾸기(손가락·마우스 모두 pointer). 놓으면 바뀐 순서로 저장 */
function dragSort(box) {
  box.addEventListener('pointerdown', (e) => {
    const hd = e.target.closest('.hd');
    if (!hd || e.button > 0) return;
    e.preventDefault();
    const el = hd.closest('.row');
    const before = [...box.children].map((r) => r.dataset.btn);
    const y0 = e.clientY, top0 = el.offsetTop;
    dragging = true;
    el.classList.add('lift');
    hd.setPointerCapture(e.pointerId);
    const move = (ev) => {
      const y = ev.clientY;
      // 손가락이 이웃 줄의 가운데를 넘으면 그 자리로
      const rows = [...box.children].filter((r) => r !== el);
      let at = rows.findIndex((r) => { const q = r.getBoundingClientRect(); return y < q.top + q.height / 2; });
      if (at < 0) at = rows.length;
      const cur = [...box.children].indexOf(el);
      if (at !== cur) {
        if (at >= rows.length) box.append(el); else box.insertBefore(el, rows[at]);
        navigator.vibrate?.(3);
      }
      el.style.transform = `translateY(${y - y0 - (el.offsetTop - top0)}px)`;
    };
    const up = () => {
      hd.removeEventListener('pointermove', move); hd.removeEventListener('pointerup', up); hd.removeEventListener('pointercancel', up);
      el.classList.remove('lift'); el.style.transform = '';
      dragging = false;
      const after = [...box.children].map((r) => r.dataset.btn);
      if (after.join() !== before.join()) {
        const list = allButtons();
        saveButtons(after.map((id) => list.find((b) => b.id === id)).filter(Boolean));
      } else if (dirty) schedule();
    };
    hd.addEventListener('pointermove', move); hd.addEventListener('pointerup', up); hd.addEventListener('pointercancel', up);
  });
}

const ICON_NAMES = { blocks: '블록', bath: '목욕', stroller: '유모차', pill: '약', bowl: '그릇', diaper: '기저귀', book: '책', music: '음악', star: '별', heart: '하트', hand: '손', bottle2: '젖병' };
const KINDS = [['time', '시간', '누르면 시작, 다시 누르면 종료'], ['once', '한 번', '누르면 바로 기록'], ['value', '숫자', '누르면 눈금 창에서 숫자 입력']];
const len = (s) => [...s].length;
const stepOk = (t) => { const n = Number(String(t).trim()); return String(t).trim() !== '' && Number.isFinite(n) && n > 0 && n <= 1000 && Math.abs(Math.round(n * 100) - n * 100) < 1e-6; };

/** [+ 버튼 추가] 창: 이름(1~6자) · 아이콘 12개 · 종류(시간·한 번·숫자) · 숫자면 단위·눈금 간격 → 맨 뒤에 추가 */
export function addSheet() {
  const d = { name: '', icon: CUSTOM_ICONS[0], kind: 0, unit: '', step: '10' };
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
