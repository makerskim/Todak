// 로그인 화면(시안 ① 그대로) + 초대 참여 확인 + 연결 코드 입력. 카카오에서 돌아온 뒤 처리(handleReturn)도 여기.
import { h } from '../ui/dom.js';
import { appIcon, brand } from '../ui/icons.js';
import { openSheet } from '../ui/sheet.js';
import { registerScreen, showView } from '../shell.js';
import { getEndpoint, call } from '../api.js';
import { icon } from '../ui/icons.js';
import * as auth from '../auth.js';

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
};
const msgOf = (err) => MSGS[err] || ['오류', ''];

const msgBox = (err) => {
  const [t, hint] = msgOf(err);
  return h('div', { class: 'msg', role: 'alert' }, h('b', {}, t), hint ? h('span', {}, hint) : null);
};

function mountLogin(el, params = {}) {
  const hash = auth.readHash();
  const msg = h('div', { class: 'msgslot' }, params.err ? msgBox(params.err) : null);
  let busy = false;
  const go = async () => {
    if (busy) return; busy = true;
    try {
      if (!getEndpoint()) { busy = false; whichSheet(); return; }
      await auth.startKakao({ invite: hash.i });
    } catch (e) { msg.replaceChildren(msgBox(e.err || 'network')); busy = false; }
  };
  el.append(
    h('div', { class: 'lphoto' }, h('i', { class: 'phimg ph-login' })),
    h('div', { class: 'login' },
      h('div', { style: 'flex:none;height:236px' }),
      h('div', { class: 'hero', html: appIcon() }),
      h('h3', {}, '토닥'),
      h('p', {}, '내 아이의 하루를 한곳에'),
      h('button', { type: 'button', class: 'kakao tap', html: brand('kakao') + '카카오로 시작', onclick: go }),
      msg,
      h('div', { class: 'grow' }),
      h('div', { class: 'lnks' },
        h('button', { type: 'button', class: 'lnk', onclick: () => showView('setup') }, '새 기록'),
        h('button', { type: 'button', class: 'lnk', onclick: () => openConnect(el) }, '연결 코드 입력')),
      h('div', { class: 'fine', html: brand('drive') + '<span>기록은 내 구글 드라이브에</span>' })));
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
  auth.invitePeek(pending.i).then((r) => {
    const title = r.babies.length ? r.babies.join(' · ') : (r.recordName || '토닥');
    let busy = false;
    body.append(
      h('h3', {}, title + ' 기록에 참여'),
      h('button', { type: 'button', class: 'cta', onclick: async () => {
        if (busy) return; busy = true;
        try { await auth.completeLogin(code, pending.i); } catch (e) { fail(e.err || 'network'); return; }
      } }, '참여'));
  }).catch((e) => fail(e.err || 'network'));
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
