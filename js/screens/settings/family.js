// 설정 · 가족: 그룹(부모, 조부모 ...)마다 한 칸, 사람을 누르면 그룹과 권한 바꾸기. 그룹은 정리용이고 권한은 사람마다 따로. 관리자만 바꿈.
import { registerScreen, showTab } from '../../shell.js';
import * as store from '../../store.js';
import { call } from '../../api.js';
import { h } from '../../ui/dom.js';
import { icon } from '../../ui/icons.js';
import { seg } from '../../ui/seg.js';
import { toast } from '../../ui/toast.js';
import { sheet, button, sheetOpen, setOnSheetClosed } from '../home/common.js';
import { errText, head, saveSetting, applyMember, roleLabel, confirmSheet, inviteSheet } from './sheets.js';

const NONE = '그룹 없음', MAX_GROUPS = 12;
const ROLES = ['관리자', '기록', '보기'];
let root = null, unsub = null, dirty = false;
const wideQ = window.matchMedia('(min-width:900px)');
const isAdmin = () => store.state.me?.role === '관리자';
const first = (name) => [...String(name || '')][0] || '·';
export const people = () => (store.state.family || []).filter((m) => !m.removed);
const groups = () => (Array.isArray(store.state.settings.groups) ? store.state.settings.groups : []);
const groupOf = (id) => groups().find((g) => g.members.includes(id)) || null;
// 기록을 만든 사람(가장 먼저 참여한 관리자)과 나는 권한을 못 바꿈
const fixedRole = (m) => m.id === store.state.me?.id || m.id === people().filter((x) => x.role === '관리자').sort((a, b) => (a.joined || 0) - (b.joined || 0))[0]?.id;

export const initial = (m) => h('span', { class: 'person' }, first(m.name));

function memberRow(m) {
  const press = isAdmin() && (groups().length > 0 || !fixedRole(m));
  const kids = [initial(m), h('span', { class: 'nm' }, m.name), h('span', { class: 'v' }, roleLabel(m.role), press ? h('span', { html: icon('chev') }) : null)];
  return press ? h('button', { type: 'button', class: 'row', 'data-member': m.id, onclick: () => memberSheet(m) }, kids) : h('div', { class: 'row ro', 'data-member': m.id }, kids);
}

function card(name, list, g) {
  return h('section', { class: 'gcard', 'data-fgroup': name },
    h('div', { class: 'ghead' }, h('b', {}, name), h('small', { class: 'num' }, `${list.length}명`), g && isAdmin() ? h('button', { type: 'button', class: 'tap', 'aria-label': `${name} 그룹 수정`, onclick: () => groupSheet(g) }, '수정') : null),
    h('div', { class: 'gps' }, list.length ? list.map(memberRow) : h('div', { class: 'ne' }, '사람 없음')));
}

function render() {
  if (!root) return;
  if (sheetOpen()) { dirty = true; return; }
  dirty = false;
  const all = people(), gs = groups(), admin = isAdmin();
  const cards = gs.map((g) => card(g.name, g.members.map((id) => all.find((m) => m.id === id)).filter(Boolean), g));
  const rest = all.filter((m) => !groupOf(m.id));
  if (rest.length || !cards.length) cards.push(card(gs.length ? NONE : '가족', rest, null));
  const two = wideQ.matches && cards.length > 1;
  const grid = two
    ? h('div', { class: 'fgrid twoc' }, [0, 1].map((k) => h('div', { class: 'fcol' }, cards.filter((_, i) => i % 2 === k))))
    : h('div', { class: 'fgrid' + (cards.length === 1 ? ' solo1' : '') }, cards);
  root.replaceChildren(h('div', { class: 'pg setp' },
    h('div', { class: 'top' }, h('div', { class: 'tt' }, h('button', { type: 'button', class: 'lnk back', 'aria-label': '뒤로', html: icon('left', 2), onclick: () => showTab('settings') }), h('h3', {}, '가족'))),
    h('div', { class: 'note2' }, !admin ? '관리만 바꿈' : gs.length ? '사람을 누르면 그룹과 권한 바꾸기' : '사람을 누르면 권한 바꾸기'),
    grid,
    admin ? h('div', { class: 'fact' },
      h('button', { type: 'button', class: 'p tap', html: icon('invite') + '초대하기', onclick: () => inviteSheet() }),
      h('button', { type: 'button', class: 's tap', disabled: gs.length >= MAX_GROUPS, html: icon('plus', 2) + '그룹 추가', onclick: () => groupSheet(null) })) : null));
}
const schedule = () => queueMicrotask(render);

/** 사람 한 명: 그룹 고르기 + 권한(나와 만든 사람은 그룹만) → [확인]. 다른 사람은 [내보내기]도 */
function memberSheet(m) {
  const gs = groups(), fixed = fixedRole(m), was = groupOf(m.id)?.id || '', cur = ROLES.indexOf(m.role);
  let g = was, pick = cur, busy = false;
  const slot = h('div', { class: 'msgline', role: 'alert' });
  const chips = [...gs, { id: '', name: '없음' }].map((x) => h('button', { type: 'button', class: 'tap', 'data-g': x.id, onclick: () => { g = x.id; paint(); } }, x.name));
  const paint = () => { slot.textContent = ''; chips.forEach((c) => { const on = c.dataset.g === g; c.classList.toggle('sel', on); c.setAttribute('aria-pressed', String(on)); }); };
  const segEl = h('div', {});
  const ok = async () => {
    if (busy) return; busy = true; slot.textContent = '';
    try {
      if (pick !== cur) applyMember((await call('family.update', { id: m.id, role: ROLES[pick] })).member);
      if (g !== was) {
        const to = groups().find((x) => x.id === (g || was));
        if (to) await saveSetting({ group: { id: to.id, name: to.name, members: g ? [...to.members, m.id] : to.members.filter((x) => x !== m.id) } });
      }
      s.close(true);
    } catch (e) { slot.textContent = errText(e); }
    busy = false;
  };
  const s = sheet(null, h('div', { 'data-member-sheet': m.id }, head(m.name),
    gs.length ? [h('div', { class: 'sl' }, '그룹'), h('div', { class: 'chips' }, chips)] : null,
    fixed ? null : [h('div', { class: 'sl' }, '권한'), segEl], slot,
    h('div', { class: 'row2' + (fixed ? ' one' : '') }, button('cta ink tap', '확인', ok), fixed ? null : button('cta del tap', '내보내기', () => { if (s.close(true)) remove(m); }))));
  if (!fixed) seg(segEl, ROLES.map(roleLabel), cur, (i) => { pick = i; slot.textContent = ''; });
  paint();
}

function remove(m) {
  confirmSheet({ title: `${m.name} 내보내기`, ok: '내보내기', onOk: async () => {
    try { applyMember((await call('family.update', { id: m.id, removed: true })).member); } catch (e) { toast(errText(e)); }
  } });
}

/** 그룹 추가·수정: 이름과 사람. 다른 그룹에 있던 사람을 고르면 이 그룹으로 옮겨짐 */
function groupSheet(g) {
  const picked = new Set(g ? g.members : []);
  let busy = false;
  const inp = h('input', { class: 'inp', type: 'text', maxlength: '10', 'aria-label': '그룹 이름', placeholder: '조부모', value: g ? g.name : '', autocomplete: 'off', enterkeyhint: 'done' });
  inp.addEventListener('keydown', (e) => { if (e.key === 'Enter') inp.blur(); });
  const slot = h('div', { class: 'msgline', role: 'alert' });
  const chips = people().map((m) => h('button', { type: 'button', class: 'tap', 'data-m': m.id, onclick: () => { if (picked.has(m.id)) picked.delete(m.id); else picked.add(m.id); paint(); } }, m.name));
  const paint = () => chips.forEach((c) => { const on = picked.has(c.dataset.m); c.classList.toggle('sel', on); c.setAttribute('aria-pressed', String(on)); });
  const run = async (fn) => {
    if (busy) return; busy = true; slot.textContent = '';
    try { await fn(); } catch (e) { slot.textContent = errText(e); }
    busy = false;
  };
  const ok = () => {
    const name = inp.value.trim();
    if (!name) { slot.textContent = '이름 입력'; return; }
    if (name === NONE || groups().some((x) => x.id !== g?.id && x.name === name)) { slot.textContent = '이미 있는 이름'; return; }
    run(async () => {
      await saveSetting({ group: { id: g ? g.id : 'g' + crypto.randomUUID().replace(/-/g, '').slice(0, 10), name, members: [...picked] } });
      s.close(true);
    });
  };
  const del = () => run(async () => {
    await saveSetting({ group: { id: g.id, removed: true } });
    s.close(true);
    toast('그룹 삭제', { sub: `${g.name} · 사람은 그대로`, actions: [{ label: '되돌리기', fn: () => saveSetting({ group: g }).catch((e) => toast(errText(e))) }] });
  });
  const s = sheet(null, h('div', { class: 'rmedit' }, head(g ? '그룹 수정' : '그룹 추가'),
    h('div', { class: 'sl' }, '이름'), inp, h('div', { class: 'sl' }, '사람'), h('div', { class: 'chips' }, chips), slot,
    h('div', { class: 'row2' + (g ? ' d12' : ' one') }, g ? button('cta del tap', '삭제', del) : null, button('cta ink tap', '저장', ok))));
  paint();
}

registerScreen('family', {
  mount(el) {
    root = el;
    setOnSheetClosed(() => { if (dirty) schedule(); });
    unsub = store.subscribe(schedule);
    wideQ.addEventListener('change', schedule);
    render();
  },
  unmount() { unsub?.(); unsub = null; wideQ.removeEventListener('change', schedule); root = null; },
});
