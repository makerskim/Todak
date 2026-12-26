// 설정: 맨 위 내 정보 카드, 묶음 여섯(아기 · 가족 · 알림·수면 · 연결 · 화면 · 계정), 맨 아래 앱 이름·버전·안내. 휴대폰은 한 줄로, 넓은 태블릿은 두 칸씩 나란히. 사본이 바뀌면(권한 변경 포함) 다시 그림. 창이 떠 있으면 닫힌 뒤.
import { registerScreen, showView } from '../shell.js';
import * as store from '../store.js';
import * as outbox from '../outbox.js';
import * as auth from '../auth.js';
import { call } from '../api.js';
import { h } from '../ui/dom.js';
import { icon, brand, appIcon } from '../ui/icons.js';
import { toast } from '../ui/toast.js';
import { dPlus, hhmmOf } from '../time.js';
import { ava, babyVars, sheetOpen, setOnSheetClosed } from './home/common.js';
import { inviteSheet, nameSheet, nightSheet, confirmSheet, openLinkSheet, errText, roleLabel } from './settings/sheets.js';
import { homeButtons } from './home/buttons.js';
import './settings/buttons.js';
import { people } from './settings/family.js';
import './settings/reminders.js';
import { reminders } from '../reminders.js';
import { initServerRow, serverRows } from './settings/server.js';
import { GOOGLE_CLIENT_ID } from '../config.js';
import { seg } from '../ui/seg.js';
import { THEMES, getTheme, setTheme } from '../theme.js';
import { autoSleepOn } from '../autosleep.js';
import { APP_VERSION } from '../version.js';

let root = null, unsub = null, dirty = false, codeTimer = null;
let code = null; // {value, until} 연결 코드(5분)

const chev = () => icon('chev');
const me = () => store.state.me;
const role = () => (me() && me().role) || '보기';
const isAdmin = () => role() === '관리자';
const canWrite = () => role() !== '보기';
const night = () => ({ start: hhmmOf(store.state.settings.nightStart, '19:00'), end: hhmmOf(store.state.settings.nightEnd, '07:00') });

const group = (label, action) => h('div', { class: 'gl' }, label, action);
const link = (label, fn) => h('button', { type: 'button', onclick: fn }, label);
const mmss = (ms) => { const s = Math.max(0, Math.ceil(ms / 1000)); return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`; };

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
  return h('div', { class: 'row', 'data-row': 'autosleep' }, h('span', { class: 'ri', html: icon('zz') }), h('span', { class: 'nmw' }, '수유 뒤 수면', h('small', {}, admin ? '수유 끝나면 자동 시작' : '관리만 바꿈')), sw);
}

/** 화면 모드 줄: 자동(기기 설정 따름) · 화이트 · 블랙. 이 기기에만 저장 */
function themeRow() {
  const el = h('div', { role: 'group', 'aria-label': '화면 모드' });
  seg(el, ['자동', '화이트', '블랙'], THEMES.indexOf(getTheme()), (i) => setTheme(THEMES[i]));
  return h('div', { class: 'row theme', 'data-row': 'theme' }, h('span', { class: 'ri', html: icon('sun') }), '화면 모드', el);
}

/** 로그인 종류: 서버가 알려 주면 그대로, 아니면 id 앞부분(google: / kakao:) */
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
  const family = people();
  const n = night();
  const sheetUrl = store.state.settings.sheetUrl;
  const admin = isAdmin(), write = canWrite();
  const liveCode = code && code.who === (me() && me().id) && code.until > now ? code : null;
  const onCount = reminders().filter((r) => r.on).length;
  // 줄 하나: 아이콘 · 이름 · 오른쪽 글(누를 수 있으면 화살표)
  const row = (key, ic, label, v, run) => h(run ? 'button' : 'div', { type: run ? 'button' : null, class: 'row' + (run ? '' : ' ro'), 'data-row': key, onclick: run || null },
    h('span', { class: 'ri', html: ic }), label, h('span', { class: 'v num' }, v, run ? h('span', { html: chev() }) : null));
  const section = (name, tone, rows, action) => h('section', { class: 'sect', 'data-tone': tone }, group(name, action), h('div', { class: 'list', 'data-group': name }, rows));

  root.replaceChildren(h('div', { class: 'pg setp' },
    h('div', { class: 'top' }, h('h3', {}, '설정')),
    meCard(),
    h('div', { class: 'sects' },
      section('아기', 'none', babies.map((b) => babyRow(b, now)), write ? link('추가', () => showView('baby-edit')) : null),
      section('가족', 'green', [
        row('family', icon('fam'), '가족 그룹', [h('span', { class: 'facs', 'aria-hidden': 'true' }, family.slice(0, 3).map((m) => h('i', {}, [...m.name][0] || '·'))), `${family.length}명`], () => showView('family')),
        admin ? row('invite', icon('invite'), '초대하기', '', () => inviteSheet()) : null]),
      section('알림 · 수면', 'purple', [
        row('reminders', icon('bell'), '할 일 알림', onCount ? `${onCount}개` : '없음', () => showView('reminders')),
        write ? sleepRow() : null,
        row('night', icon('moon'), '밤잠 시간', `${n.start}–${n.end}`, admin ? () => nightSheet(night()) : null)]),
      section('연결', 'teal', [
        sheetUrl
          ? h('a', { class: 'row', href: sheetUrl, target: '_blank', rel: 'noopener', 'data-row': 'sheet' }, h('span', { class: 'ri', html: brand('sheet') }), '구글 시트', h('span', { class: 'v' }, '열기', h('span', { html: chev() })))
          : h('div', { class: 'row ro', 'data-row': 'sheet' }, h('span', { class: 'ri', html: brand('sheet') }), '구글 시트', h('span', { class: 'v dim' }, '열기')),
        write ? row('siri', icon('mic'), '시리', '설정', () => showView('siri')) : null,
        // 새 휴대폰·컴퓨터는 QR로, 구글 로그인이 없는 빌드에서만 같은 휴대폰의 홈 화면 앱을 6자리 코드로
        row('open', icon('qr'), '다른 기기에서 열기', '', () => openLinkSheet()),
        GOOGLE_CLIENT_ID ? null : row('code', icon('phone'), '홈 화면 앱 연결 코드', liveCode ? '' : '만들기', makeCode),
        !GOOGLE_CLIENT_ID && liveCode ? h('div', { class: 'row code', 'data-code': liveCode.value }, h('b', { class: 'num' }, liveCode.value), h('span', { class: 'v num', 'data-left': '' }, mmss(liveCode.until - now))) : null,
        admin ? serverRows() : null]),
      section('화면', 'gold', [
        row('buttons', icon('blocks'), '홈 버튼', `${homeButtons().length}개`, () => showView('buttons')),
        themeRow()]),
      section('계정', 'none', [
        h('button', { type: 'button', class: 'row', 'data-row': 'logout', onclick: () => leave(true) }, h('span', { class: 'ri', html: icon('logout') }), '로그아웃'),
        h('button', { type: 'button', class: 'row', 'data-row': 'switch', onclick: () => leave(false) }, h('span', { class: 'ri', html: icon('swap') }), '다른 기록으로 바꾸기')])),
    h('footer', { class: 'foot2' },
      h('div', { class: 'wm' }, h('span', { html: appIcon() }), h('b', {}, 'Todak'), h('em', { class: 'num', 'data-version': APP_VERSION }, `Version ${APP_VERSION}`)),
      h('div', { class: 'lk' }, h('a', { href: 'guide/privacy.html', target: '_blank', rel: 'noopener' }, '개인정보 처리방침'), h('a', { href: 'guide/terms.html', target: '_blank', rel: 'noopener' }, '이용 안내')),
      h('div', { class: 'num' }, '© 2026 MAKERSKIM. All rights reserved.'))));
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
