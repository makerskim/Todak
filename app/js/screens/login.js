// 로그인 화면(시안 ① 그대로) + 초대 참여 확인 + 연결 코드 입력. 카카오에서 돌아온 뒤 처리(handleReturn)도 여기.
import { h } from '../ui/dom.js';
import { appIcon, brand } from '../ui/icons.js';
import { openSheet } from '../ui/sheet.js';
import { registerScreen, showView } from '../shell.js';
import { getEndpoint, call } from '../api.js';
import { icon } from '../ui/icons.js';
import * as auth from '../auth.js';
import { GOOGLE_CLIENT_ID } from '../config.js';
import { googleSignIn } from '../google-login.js';
import { loadGis } from '../google-token.js';

// 서버 오류 코드 → 제목, 한 줄 안내
const MSGS = {
  not_member: ['이 기록의 가족이 아님', '가족이면 받은 초대 링크 열기'],
  no_record: ['이 기기에 기록 없음', '쓰던 기기의 설정 → 다른 기기에서 열기'],
  already_setup: ['이미 있는 기록', '카카오로 시작 다시 누르기'],
  bad_invite: ['초대 확인 필요', '초대한 사람에게 새 링크 요청'],
  invite_expired: ['초대 만료', '초대한 사람에게 새 링크 요청'],
  kakao: ['카카오 확인 필요', '처음부터 다시 시작'],
  busy: ['잠시 뒤 다시', ''],
  network: ['연결 필요', '인터넷 확인'],
  bad_code: ['코드 확인 필요', '새 코드 받기'],
  no_sheet: ['내 구글 드라이브에 기록 없음', '새 기록 만들기 · 가족이면 받은 초대 링크 열기'],
  old_server: ['서버 업데이트 필요', '쓰던 기기에서 설정 → 서버 → 업데이트 먼저'],
  google: ['구글 확인 필요', '다시 시도'],
  drive_off: ['구글 드라이브 API 꺼짐', '구글 클라우드 Todak → API 및 서비스 → Google Drive API 사용'],
  sheets_off: ['구글 시트 API 꺼짐', '구글 클라우드 Todak → API 및 서비스 → Google Sheets API 사용'],
  scope: ['구글 권한 체크 필요', '구글 창에서 모든 항목 체크 후 허용'],
  google_server: ['서버에서 구글 확인 실패', '쓰던 기기에서 설정 → 서버 → 업데이트 후 다시'],
  denied: ['구글 연결 필요', '다시 시도'],
  auth: ['구글 연결 필요', '다시 시도'],
};
const msgOf = (err) => MSGS[err] || ['오류', ''];

const msgBox = (err) => {
  const [t, hint] = msgOf(err);
  return h('div', { class: 'msg', role: 'alert' }, h('b', {}, t), hint ? h('span', {}, hint) : null);
};

/** 구글 로그인을 쓸 수 있는지(공개 클라이언트 ID가 있음). 없으면 예전처럼 카카오만. */
const googleOn = () => !!GOOGLE_CLIENT_ID;

// 첫 화면: 구글로 시작만(기록 주인). 초대 링크로 왔거나 이미 이 기기에 기록 주소가 있으면 카카오도(가족).
function mountLogin(el, params = {}) {
  const hash = auth.readHash();
  const msg = h('div', { class: 'msgslot' }, params.err ? msgBox(params.err) : null);
  const g = googleOn();
  // 카카오는 초대 링크로 왔거나, 이 기기에서 카카오로 들어온 적이 있을 때만(주인·구글 가족은 구글로 시작만)
  const kakaoToo = !g || !!hash.i || (() => { try { return localStorage.getItem('bl.kakao2') === '1'; } catch (e) { return false; } })();
  let busy = false;
  const say = (e) => { msg.replaceChildren(msgBox((e && (e.err || e.code)) || 'network')); busy = false; };
  const kakao = async () => {
    if (busy) return; busy = true;
    try {
      if (!getEndpoint()) { busy = false; whichSheet(); return; }
      await auth.startKakao({ invite: hash.i });
    } catch (e) { say(e); }
  };
  const google = async () => {
    if (busy) return; busy = true; msg.replaceChildren();
    try { if (!(await googleSignIn({ invite: hash.i, pick: pickRecord }))) busy = false; } catch (e) { say(e); }
  };
  const gBtn = g ? h('button', { type: 'button', class: 'gbtn tap', 'data-login': 'google', html: brand('google') + '<span>구글로 시작</span>', onclick: google }) : null;
  const kBtn = kakaoToo ? h('button', { type: 'button', class: 'kakao tap', 'data-login': 'kakao', html: brand('kakao') + '카카오로 시작', onclick: kakao }) : null;
  el.append(
    h('div', { class: 'lphoto' }, h('i', { class: 'phimg ph-login' })),
    h('div', { class: 'login' + (g ? ' g' : '') },
      h('div', { style: 'flex:none;height:236px' }),
      h('div', { class: 'hero', html: appIcon() }),
      h('h3', {}, '토닥'),
      h('p', {}, hash.i ? '초대받은 기록에 참여' : '내 아이의 하루를 한곳에'),
      ...(hash.i ? [kBtn, gBtn] : [gBtn, kBtn]).filter(Boolean),
      msg,
      h('div', { class: 'grow' }),
      // 구글 로그인이 있으면 아래 작은 링크 없음(새 기록은 구글로 시작 → 기록 없으면 "새 기록 만들기"가 뜸)
      g ? null : h('div', { class: 'lnks' },
        h('button', { type: 'button', class: 'lnk', onclick: () => showView('setup') }, '새 기록'),
        h('button', { type: 'button', class: 'lnk', onclick: () => openConnect(el) }, '연결 코드 입력')),
      h('div', { class: 'fine', html: brand('drive') + '<span>기록은 내 구글 드라이브에</span>' })));
  if (g) loadGis().catch(() => {}); // 누를 때 창이 막히지 않게 미리
}

// 내 구글 드라이브에 토닥 시트가 여러 개: 기록 이름으로 고름
function pickRecord(records) {
  return new Promise((resolve) => {
    let sheet = null;
    const done = (r) => { sheet.close(true); resolve(r); };
    sheet = openSheet(h('div', { class: 'which' },
      h('h4', {}, '어느 기록?'),
      ...records.map((r) => h('button', { type: 'button', class: 'wopt tap', 'data-record': r.id, onclick: () => done(r) },
        h('span', { class: 'ri', html: icon('book') }), h('span', { class: 'wt' }, h('b', {}, r.name)), h('span', { class: 'ch', html: icon('chev') })))),
    { onClose: () => resolve(null) });
  });
}

// 이 기기에 기록 주소가 없을 때 카카오로 시작: 어느 기록인지 먼저 고름(막다른 길 없이)
function whichSheet() {
  let sheet = null;
  const opt = (ic, title, sub, attrs) => h(attrs.href ? 'a' : (attrs.onclick ? 'button' : 'div'), { class: 'wopt' + (attrs.onclick || attrs.href ? ' tap' : ''), ...(attrs.onclick ? { type: 'button' } : {}), ...attrs },
    h('span', { class: 'ri', html: icon(ic) }), h('span', { class: 'wt' }, h('b', {}, title), h('small', {}, sub)), attrs.onclick ? h('span', { class: 'ch', html: icon('chev') }) : null);
  sheet = openSheet(h('div', { class: 'which' },
    h('h4', {}, '어느 기록?'),
    opt('plus', '처음이면', '새 기록 만들기', { 'data-which': 'new', onclick: () => { sheet.close(true); showView('setup'); } }),
    opt('qr', '다른 기기에서 쓰던 기록', '쓰던 기기의 설정 → 다른 기기에서 열기', { 'data-which': 'other' }),
    opt('link', '가족이면', '받은 초대 링크 열기', { 'data-which': 'family' })));
  return sheet;
}

// 홈 화면 앱: 사파리에서 받은 6자리 코드를 넣음
function openConnect() {
  const input = h('input', { class: 'inp', type: 'text', inputmode: 'numeric', maxlength: '6', autocomplete: 'one-time-code', 'aria-label': '연결 코드', placeholder: '6자리' });
  const slot = h('div', { class: 'msgslot' });
  let sheet, busy = false;
  const submit = async () => {
    if (busy) return;
    const code = input.value.replace(/\D/g, '');
    if (code.length !== 6) { slot.replaceChildren(msgBox('bad_code')); return; }
    if (!getEndpoint()) { slot.replaceChildren(msgBox('no_record')); return; }
    busy = true;
    try { await auth.useConnectCode(code); sheet.close(true); } catch (e) { slot.replaceChildren(msgBox(e.err || 'network')); busy = false; }
  };
  input.addEventListener('keydown', (e) => { if (e.key === 'Enter') submit(); });
  sheet = openSheet(h('div', { class: 'cform' },
    h('h4', {}, '연결 코드'),
    input, slot,
    h('button', { type: 'button', class: 'cta', onclick: submit }, '연결')));
  setTimeout(() => input.focus(), 50);
}

function mountInvite(el, { code, pending }) {
  const body = h('div', { class: 'login' },
    h('div', { style: 'flex:none;height:120px' }),
    h('div', { class: 'hero', html: appIcon() }));
  el.append(body);
  const fail = (err) => showView('login', { err });
  // 만료되었거나 이미 쓴 초대: 이미 가족인 사람(새 기기)은 그대로 들어가고, 아니면 그 오류를 보여 줌
  const direct = async (peekErr) => {
    try { await auth.completeLogin(code, pending.i); } catch (e) { fail((e.err === 'bad_invite' || e.err === 'invite_expired') ? e.err : (e.err || peekErr || 'network')); }
  };
  auth.invitePeek(pending.i).then((r) => {
    const title = r.babies.length ? r.babies.join(' · ') : (r.recordName || '토닥');
    let busy = false;
    body.append(
      h('h3', {}, title + ' 기록에 참여'),
      h('button', { type: 'button', class: 'cta', onclick: async () => {
        if (busy) return; busy = true;
        try { await auth.completeLogin(code, pending.i); } catch (e) { fail(e.err || 'network'); return; }
      } }, '참여'));
  }).catch((e) => ((e.err === 'invite_expired' || e.err === 'bad_invite') ? direct(e.err) : fail(e.err || 'network')));
}

registerScreen('login', { mount: mountLogin });
registerScreen('invite', { mount: mountInvite });

/** 카카오에서 돌아온 직후(shell.start 뒤): 처음 시작이면 이름 받기, 초대면 확인, 아니면 바로 로그인 */
export async function handleReturn(ret) {
  const { code, pending } = ret;
  // 새 기록으로 떠났어도 그 사이 기록이 이미 시작됐으면(다른 기기에서 끝냄 등) 그냥 로그인: 새 기록 화면에 갇히지 않게
  if (pending.step === 'setup') {
    let has = false;
    try { has = !!(await call('config')).hasAdmin; } catch (e) { /* 모르면 새 기록 쪽에서 다시 확인 */ }
    if (!has) return showView('setup', { code });
  }
  if (pending.i) return showView('invite', { code, pending });
  try { await auth.completeLogin(code); } catch (e) { showView('login', { err: e.err || 'network' }); }
}
