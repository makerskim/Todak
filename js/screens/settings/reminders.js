// 설정 · 할 일 알림: 매일 정한 시간에 뜨는 팝업의 목록. 켜고 끄기, 추가, 누르면 수정·삭제. 가족 모두 같음, 관리자만 바꿈.
import { registerScreen, showTab } from '../../shell.js';
import * as store from '../../store.js';
import { h } from '../../ui/dom.js';
import { icon } from '../../ui/icons.js';
import { toast } from '../../ui/toast.js';
import { timeWheel } from '../../ui/wheel.js';
import { kstParts } from '../../time.js';
import { sheet, button, sheetOpen, setOnSheetClosed, visibleBabies, babyVars } from '../home/common.js';
import { reminders, byTime, splitItems, MAX_REMINDERS, TEXT_MAX } from '../../reminders.js';
import { errText, head, saveSetting } from './sheets.js';

let root = null, unsub = null, dirty = false;
const isAdmin = () => store.state.me?.role === '관리자';
const newId = () => 'r' + crypto.randomUUID().replace(/-/g, '').slice(0, 10);
const plain = (r) => ({ id: r.id, text: r.text, time: r.time, babies: r.babies, on: r.on });
const save = (r) => saveSetting({ reminder: r });

function row(r, admin) {
  const who = visibleBabies().filter((b) => r.babies.includes(b.id));
  const body = [h('span', { class: 'tm num' }, r.time), h('span', { class: 'nmw' }, h('b', {}, splitItems(r.text).join(', ')),
    h('span', { class: 'who' }, who.map((b) => h('span', { style: babyVars(b) }, h('i'), b.name))))];
  let busy = false;
  const sw = h('button', { type: 'button', class: 'sw2 tap' + (r.on ? ' on' : ''), role: 'switch', 'aria-checked': String(r.on), 'aria-label': `${r.time} ${r.text} 알림`, disabled: !admin,
    onclick: async () => {
      if (busy) return; busy = true;
      try { await save({ ...plain(r), on: !r.on }); } catch (e) { toast(errText(e)); }
      busy = false;
    } });
  return h('div', { class: 'row' + (r.on ? '' : ' off'), 'data-reminder': r.id },
    admin ? h('button', { type: 'button', class: 'rmo', 'aria-label': `${r.time} ${r.text} 수정`, onclick: () => editSheet(r) }, body) : h('div', { class: 'rmo' }, body), sw);
}

function render() {
  if (!root) return;
  if (sheetOpen()) { dirty = true; return; }
  dirty = false;
  const admin = isAdmin(), list = byTime(reminders());
  root.replaceChildren(h('div', { class: 'pg setp' },
    h('div', { class: 'top' }, h('div', { class: 'tt' }, h('button', { type: 'button', class: 'lnk back', 'aria-label': '뒤로', html: icon('left', 2), onclick: () => showTab('settings') }), h('h3', {}, '할 일 알림'))),
    h('div', { class: 'note2' }, admin ? '매일 그 시간에 팝업 · 누르면 수정' : '매일 그 시간에 팝업 · 관리만 바꿈'),
    h('div', { class: 'list rmlist' }, list.length ? list.map((r) => row(r, admin)) : h('div', { class: 'ne' }, '알림 없음')),
    admin ? h('button', { type: 'button', class: 'addb tap', disabled: list.length >= MAX_REMINDERS, html: icon('plus', 2) + '알림 추가', onclick: () => editSheet(null) }) : null));
}
const schedule = () => queueMicrotask(render);

function editSheet(r) {
  const babies = visibleBabies();
  const picked = new Set(r ? r.babies.filter((id) => babies.some((b) => b.id === id)) : babies.map((b) => b.id));
  let time = r ? r.time : `${String((kstParts(Date.now()).hh + 1) % 24).padStart(2, '0')}:00`;
  let busy = false;
  const inp = h('input', { class: 'inp', type: 'text', maxlength: String(TEXT_MAX), 'aria-label': '내용', placeholder: '유산균, 비타민D', value: r ? r.text : '', autocomplete: 'off', enterkeyhint: 'done' });
  inp.addEventListener('keydown', (e) => { if (e.key === 'Enter') inp.blur(); });
  const slot = h('div', { class: 'msgline', role: 'alert' });
  const wheelEl = h('div', { class: 'wheel num' });
  const chips = babies.map((b) => {
    const c = h('button', { type: 'button', class: 'tap', onclick: () => { if (picked.has(b.id)) picked.delete(b.id); else picked.add(b.id); paint(); } }, h('i', { style: babyVars(b) + ';background:var(--c)' }), b.name);
    c.dataset.baby = b.id;
    return c;
  });
  const paint = () => { slot.textContent = ''; chips.forEach((c) => { const on = picked.has(c.dataset.baby); c.classList.toggle('sel', on); c.setAttribute('aria-pressed', String(on)); }); };
  const run = async (fn) => {
    if (busy) return; busy = true; slot.textContent = '';
    try { await fn(); } catch (e) { slot.textContent = errText(e); }
    busy = false;
  };
  const ok = () => {
    const items = splitItems(inp.value);
    if (!items.length) { slot.textContent = '내용 입력'; return; }
    if (!picked.size) { slot.textContent = '아기 선택'; return; }
    run(async () => {
      await save({ id: r ? r.id : newId(), text: items.join(', ').slice(0, TEXT_MAX), time, babies: [...picked], on: r ? r.on : true });
      s.close(true);
    });
  };
  const del = () => run(async () => {
    await save({ id: r.id, removed: true });
    s.close(true);
    toast('알림 삭제', { sub: `${r.time} ${r.text}`, actions: [{ label: '되돌리기', fn: () => save(plain(r)).catch((e) => toast(errText(e))) }] });
  });
  const s = sheet(null, h('div', { class: 'rmedit' }, head(r ? '알림 수정' : '알림 추가'),
    h('div', { class: 'sl' }, '내용'), inp, h('div', { class: 'hint2' }, '여러 가지는 쉼표로 나누기'),
    h('div', { class: 'sl' }, '시간'), wheelEl,
    babies.length > 1 ? [h('div', { class: 'sl' }, '아기'), h('div', { class: 'chips' }, chips)] : null,
    slot,
    h('div', { class: 'row2' + (r ? ' d12' : ' one') }, r ? button('cta del tap', '삭제', del) : null, button('cta ink tap', '저장', ok))));
  const [hh, mm] = time.split(':').map(Number);
  timeWheel(wheelEl, { hh, mm, onChange: (a, b) => { time = `${String(a).padStart(2, '0')}:${String(b).padStart(2, '0')}`; } });
  paint();
}

registerScreen('reminders', {
  mount(el) {
    root = el;
    setOnSheetClosed(() => { if (dirty) schedule(); });
    unsub = store.subscribe(schedule);
    render();
  },
  unmount() { unsub?.(); unsub = null; root = null; },
});
