// 설정(시안 ⑩): 맨 위 내 정보 카드(이름·로그인·권한), 아기, 가족, 기록, 기기(홈 화면 앱 연결 코드 · 예비 QR로 열기 = 다른 기기에서 열기 창), 계정(로그아웃·바꾸기). 사본이 바뀌면(권한 변경 포함) 다시 그림. 창이 떠 있으면 닫힌 뒤.
import { registerScreen, showView } from '../shell.js';
import * as store from '../store.js';
import * as outbox from '../outbox.js';
import * as auth from '../auth.js';
import { call } from '../api.js';
import { h } from '../ui/dom.js';
import { icon, brand } from '../ui/icons.js';
import { toast } from '../ui/toast.js';
import { dPlus, hhmmOf } from '../time.js';
import { ava, babyVars, sheetOpen, setOnSheetClosed } from './home/common.js';
import { inviteSheet, memberSheet, nameSheet, nightSheet, confirmSheet, openLinkSheet, applyMember, errText, roleLabel } from './settings/sheets.js';
import { homeButtons } from './home/buttons.js';
import './settings/buttons.js';
import { initServerRow, serverRows } from './settings/server.js';
import { GOOGLE_CLIENT_ID } from '../config.js';
import { seg } from '../ui/seg.js';
import { THEMES, getTheme, setTheme } from '../theme.js';
import { autoSleepOn } from '../autosleep.js';
import { APP_VERSION, APP_DATE } from '../version.js';

let root = null, unsub = null, dirty = false, codeTimer = null;
let code = null; // {value, until} 연결 코드(5분)

const chev = () => icon('chev');
const me = () => store.state.me;
const role = () => (me() && me().role) || '보기';
const isAdmin = () => role() === '관리자';
const canWrite = () => role() !== '보기';
const night = () => ({ start: hhmmOf(store.state.settings.nightStart, '19:00'), end: hhmmOf(store.state.settings.nightEnd, '07:00') });

const group = (label, action, style) => h('div', { class: 'gl', style }, label, action);
const link = (label, fn) => h('button', { type: 'button', onclick: fn }, label);
const mmss = (ms) => { const s = Math.max(0, Math.ceil(ms / 1000)); return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`; };

/** 로그인 종류: 서버가 알려 주면 그대로, 아니면 id 앞부분(google: / kakao:) */
/** 수유 뒤 수면: 켜면 수유를 끝낼 때 그 아기 수면이 바로 시작됨. 가족 모두 같음(관리자만 바꿈) */
function sleepRow() {
  const admin = isAdmin();
  let busy = false;
  const sw = h('button', { type: 'button', class: 'sw2 tap' + (autoSleepOn() ? ' on' : ''), role: 'switch', 'aria-checked': String(autoSleepOn()), 'aria-label': '수유 뒤 수면 자동 시작', disabled: !admin,
    onclick: async () => {
      if (busy) return; busy = true;
      const on = !autoSleepOn(), before = store.state.settings;
      store.state.settings = { ...before, autoSleep: on }; store.changed(); // 바로 보이게
      try {
        const r = await call('settings.save', { settings: { autoSleep: on } });
        store.state.settings = r.settings; store.changed();
        toast(on ? '수유 끝나면 수면 자동 시작 · 가족 모두' : '수면 자동 시작 끔 · 가족 모두');
      } catch (e) { store.state.settings = before; store.changed(); toast('저장 못 함', { sub: '인터넷 확인 후 다시' }); }
      busy = false;
    } });
  return h('div', { class: 'row', 'data-row': 'autosleep' }, h('span', { class: 'ri', html: icon('moon') }), h('span', { class: 'nmw' }, '수유 뒤 수면', h('small', {}, admin ? '수유 끝나면 자동 시작' : '관리만 바꿈')), sw);
}

/** 화면 모드 줄: 자동(기기 설정 따름) · 화이트 · 블랙. 이 기기에만 저장 */
function themeRow() {
  const el = h('div', { role: 'group', 'aria-label': '화면 모드' });
  seg(el, ['자동', '화이트', '블랙'], THEMES.indexOf(getTheme()), (i) => setTheme(THEMES[i]));
  return h('div', { class: 'row theme', 'data-row': 'theme' }, h('span', { class: 'ri', html: icon('moon') }), '모드', el);
}

export const kindOf = (m) => (m && m.kind === '구글') || /^google:/.test((m && m.id) || '') ? '구글' : '카카오';

// 맨 위 내 정보 카드: 첫 글자 동그라미(로그인 표시) · 이름(누르면 이름 창) · "관리자 · 카카오로 로그인"
function meCard() {
  const m = me();
  const name = (m && m.name) || '';
  const k = kindOf(m);
  return h('button', { type: 'button', class: 'mecard tap', 'data-row': 'name', 'data-group': '내 정보', onclick: () => nameSheet(name) },
    h('span', { class: 'person big' }, [...name][0] || '·', h('span', { class: 'mk' + (k === '구글' ? ' g' : ''), 'data-kind': k === '구글' ? 'google' : 'kakao', html: brand(k === '구글' ? 'google' : 'kakao') })),
    h('span', { class: 'mi' },
      h('b', { class: 'v' }, name || '이름 정하기'),
      h('small', {}, `${roleLabel(role())} · ${k}로 로그인`)),
    h('span', { class: 'edit' }, '수정'));
}

function babyRow(b, now) {
  const sub = h('span', { class: 'v num' }, `${b.sex} · D+${dPlus(b.birth, now)}`, canWrite() ? h('span', { html: chev() }) : null);
  const kids = [ava(b, schedule), h('span', { class: 'nm' }, b.name), b.hidden ? h('span', { class: 'tag hid' }, '숨김') : null, sub];
  const attrs = { 'data-baby-row': b.id, style: babyVars(b) };
  return canWrite()
    ? h('button', { type: 'button', class: 'row', ...attrs, onclick: () => showView('baby-edit', { baby: b }) }, ...kids)
    : h('div', { class: 'row ro', ...attrs }, ...kids);
}

function memberRow(m) {
  const admin = isAdmin();
  const self = me() && m.id === me().id;
  // 기록을 만든 사람(가장 먼저 참여한 관리자)은 늘 관리. 그 줄과 내 줄은 눌러도 바꿀 것이 없으니 누르지 않음
  const first = [...(store.state.family || [])].filter((x) => x.role === '관리자' && !x.removed).sort((a, b) => (a.joined || 0) - (b.joined || 0))[0];
  const fixed = self || (first && first.id === m.id);
  const kids = [
    h('span', { class: 'person' }, [...m.name][0] || '·', h('span', { class: 'mk' + (kindOf(m) === '구글' ? ' g' : ''), 'data-kind': kindOf(m) === '구글' ? 'google' : 'kakao', html: brand(kindOf(m) === '구글' ? 'google' : 'kakao') })),
    h('span', { class: 'nm' }, m.name),
    h('span', { class: 'v' }, h('span', { class: 'tag' + (m.role === '관리자' ? ' own' : '') }, roleLabel(m.role)), admin && !fixed ? h('span', { html: chev() }) : null),
  ];
  const attrs = { 'data-member': m.id };
  return admin && !fixed
    ? h('button', { type: 'button', class: 'row', ...attrs, onclick: () => memberSheet(m, { self, onRemove: () => remove(m) }) }, ...kids)
    : h('div', { class: 'row ro', ...attrs }, ...kids);
}

function remove(m) {
  confirmSheet({ title: `${m.name} 내보내기`, ok: '내보내기', onOk: async () => {
    try { applyMember((await call('family.update', { id: m.id, removed: true })).member); } catch (e) { toast(errText(e)); }
  } });
}

// 나가기: 못 보낸 기록이 있으면 먼저 보내 보고, 남으면 묻고 나감
async function leave(keepEndpoint) {
  await outbox.flush().catch(() => {});
  const n = outbox.size();
  const go = () => auth.logout({ keepEndpoint });
  if (!n) return go();
  confirmSheet({ title: `보내지 않은 기록 ${n}개`, ok: keepEndpoint ? '로그아웃' : '바꾸기', onOk: go });
}

async function makeCode() {
  if (code && code.until > Date.now()) return;
  try { code = { who: me() && me().id, value: await auth.connectCode(), until: Date.now() + 5 * 60 * 1000 }; } catch (e) { toast(errText(e)); return; }
  render();
}

function render() {
  if (!root) return;
  if (sheetOpen() && root.firstChild) { dirty = true; return; } // 처음 그리기는 창(로그인 직후 이름 창)이 떠 있어도 함
  dirty = false;
  const now = Date.now();
  const babies = [...store.state.babies].sort((a, b) => (a.order ?? 0) - (b.order ?? 0));
  const family = store.state.family.filter((m) => !m.removed);
  const n = night();
  const sheetUrl = store.state.settings.sheetUrl;
  const liveCode = code && code.who === (me() && me().id) && code.until > now ? code : null;
  const nightKids = [h('span', { class: 'ri', html: icon('moon') }), '밤잠 시간', h('span', { class: 'v num' }, `${n.start}–${n.end}`, isAdmin() ? h('span', { html: chev() }) : null)];

  root.replaceChildren(h('div', { class: 'pg' },
    h('div', { class: 'top' }, h('h3', {}, '설정')),
    meCard(),
    group('아기', canWrite() ? link('추가', () => showView('baby-edit')) : null),
    h('div', { class: 'list', 'data-group': '아기' }, babies.map((b) => babyRow(b, now))),
    group('가족', isAdmin() ? link('초대', () => inviteSheet()) : null),
    h('div', { class: 'list', 'data-group': '가족' }, family.map(memberRow)),
    group('기록'),
    h('div', { class: 'list', 'data-group': '기록' },
      sheetUrl
        ? h('a', { class: 'row', href: sheetUrl, target: '_blank', rel: 'noopener', 'data-row': 'sheet' }, h('span', { class: 'ri', html: brand('sheet') }), '구글 시트', h('span', { class: 'v' }, '열기', h('span', { html: chev() })))
        : h('div', { class: 'row ro', 'data-row': 'sheet' }, h('span', { class: 'ri', html: brand('sheet') }), '구글 시트', h('span', { class: 'v dim' }, '열기')),
      isAdmin()
        ? h('button', { type: 'button', class: 'row', 'data-row': 'night', onclick: () => nightSheet(night()) }, ...nightKids)
        : h('div', { class: 'row ro', 'data-row': 'night' }, ...nightKids),
      h('button', { type: 'button', class: 'row', 'data-row': 'buttons', onclick: () => showView('buttons') }, h('span', { class: 'ri', html: icon('blocks') }), '버튼', h('span', { class: 'v num' }, `${homeButtons().length}개`, h('span', { html: chev() }))),
      canWrite() ? sleepRow() : null,
      canWrite() ? h('button', { type: 'button', class: 'row', 'data-row': 'siri', onclick: () => showView('siri') }, h('span', { class: 'ri', html: icon('mic') }), '시리', h('span', { class: 'v' }, '설정', h('span', { html: chev() }))) : null,
      isAdmin() ? serverRows() : null),
    // 다른 기기: 새 휴대폰·컴퓨터는 링크(QR)로, 같은 휴대폰의 홈 화면 앱은 6자리 코드로
    group('화면'),
    h('div', { class: 'list', 'data-group': '화면' }, themeRow()),
    group('기기'),
    h('div', { class: 'list', 'data-group': '기기' },
      // 구글 로그인을 쓰면 홈 화면 앱도 [구글로 시작]으로 들어가므로 연결 코드는 필요 없음
      GOOGLE_CLIENT_ID ? null : h('button', { type: 'button', class: 'row', 'data-row': 'code', onclick: makeCode }, h('span', { class: 'ri', html: icon('phone') }), '홈 화면 앱 연결 코드', h('span', { class: 'v' }, liveCode ? '' : '만들기', liveCode ? null : h('span', { html: chev() }))),
      !GOOGLE_CLIENT_ID && liveCode ? h('div', { class: 'row code', 'data-code': liveCode.value }, h('b', { class: 'num' }, liveCode.value), h('span', { class: 'v num', 'data-left': '' }, mmss(liveCode.until - now))) : null,
      // 누르면 바로 QR(다른 기기 카메라로 찍어 열기)
      h('button', { type: 'button', class: 'row', 'data-row': 'open', onclick: () => openLinkSheet() }, h('span', { class: 'ri', html: icon('qr') }), 'QR로 열기', h('span', { class: 'v' }, h('span', { html: chev() })))),
    group('계정'),
    h('div', { class: 'list', 'data-group': '계정' },
      h('button', { type: 'button', class: 'row', 'data-row': 'logout', onclick: () => leave(true) }, h('span', { class: 'ri', html: icon('logout') }), '로그아웃'),
      h('button', { type: 'button', class: 'row', 'data-row': 'switch', onclick: () => leave(false) }, h('span', { class: 'ri', html: icon('swap') }), '다른 기록으로 바꾸기')),
    h('p', { class: 'ver num', 'data-version': APP_VERSION }, `토닥 버전 ${APP_VERSION}`, h('small', {}, `${APP_DATE} 업데이트`))));
}

function schedule() { queueMicrotask(render); }

// 연결 코드 남은 시간: 1초마다 글자만 바꾸고, 5분이 지나면 줄을 없앰
function tick() {
  if (!code) return;
  const left = code.until - Date.now();
  if (left <= 0) { code = null; render(); return; }
  const el = root && root.querySelector('[data-left]');
  if (el) el.textContent = mmss(left);
}

registerScreen('settings', {
  mount(el) {
    root = el;
    setOnSheetClosed(() => { if (dirty) schedule(); });
    unsub = store.subscribe(schedule);
    codeTimer = setInterval(tick, 1000);
    if (isAdmin()) initServerRow(schedule);
    render();
  },
  unmount() {
    unsub?.(); unsub = null;
    clearInterval(codeTimer); codeTimer = null;
    root = null;
  },
});
