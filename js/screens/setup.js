// 처음 시작: 새 기록 → 구글로 시트 만들기(screens/setup-google.js) 또는 시트 주소 직접 입력 → 카카오 → (바로 관리자) → 아기 추가
import { h } from '../ui/dom.js';
import { icon, appIcon, brand } from '../ui/icons.js';
import { registerScreen, showView } from '../shell.js';
import * as auth from '../auth.js';
import { googleReady, mountGoogleSetup, unmountGoogleSetup, clearProgress } from './setup-google.js';

const ERRS = {
  already_setup: '이미 있는 기록',
  kakao: '카카오 확인 필요',
  busy: '잠시 뒤 다시',
  network: '연결 필요',
};

function field(label, attrs) {
  const input = h('input', { class: 'inp', type: 'text', 'aria-label': label, placeholder: attrs.placeholder, autocomplete: 'off', autocapitalize: 'off', spellcheck: 'false', ...attrs });
  return { input, el: h('label', { class: 'fld' }, h('span', {}, label), input) };
}

function mountSetup(el, params = {}) {
  const err = h('div', { class: 'msgslot', role: 'alert' });
  const say = (t, hint) => err.replaceChildren(t ? h('div', { class: 'msg' }, h('b', {}, t), hint ? h('span', {}, hint) : null) : '');
  let busy = false;
  const run = (fn) => async () => {
    if (busy) return; busy = true; say('');
    try { await fn(); } catch (e) { say(ERRS[e.err] || '오류'); busy = false; }
  };

  let title, f, cta, onGo;
  if (params.code) {
    // 카카오에서 돌아오면 이름을 묻지 않고 바로 기록을 만든다(시트 이름이 곧 기록 이름).
    el.append(h('div', { class: 'login setup' },
      h('div', { class: 'hero sm', html: appIcon() }),
      h('h3', {}, '준비 중'), err,
      h('button', { type: 'button', class: 'lnk', onclick: () => showView('login') }, '처음으로')));
    run(async () => {
      try { await auth.completeSetup(params.code, ''); } catch (e) {
        // 이미 관리자가 있는 기록: 새 기록 화면에 남기지 않고 로그인 화면으로(카카오로 시작을 다시 누르면 들어감)
        if (e.err === 'already_setup') { clearProgress(); showView('login', { err: 'already_setup' }); return; }
        throw e;
      }
      clearProgress(); // 구글로 만든 진행 상황은 다 씀
      showView('baby-edit');
    })();
    return;
  }
  if (googleReady() && !params.manual) { mountGoogleSetup(el); return; }
  {
    title = '새 기록';
    f = field('시트 주소', { placeholder: 'https://script.google.com/…/exec', inputmode: 'url' });
    cta = '카카오로 시작';
    onGo = async () => {
      const url = f.input.value.trim();
      const cfg = await auth.checkAddress(url);
      if (!cfg) { say('주소 확인 필요'); busy = false; return; }
      if (cfg.hasAdmin) { say('이미 있는 기록', '초대 링크로 참여'); busy = false; return; }
      await auth.startKakao({ step: 'setup' });
    };
  }
  const go = run(onGo);
  f.input.addEventListener('keydown', (e) => { if (e.key === 'Enter') go(); });
  el.append(h('div', { class: 'login setup' },
    h('div', { class: 'sbk' }, h('button', { type: 'button', class: 'lnk back', 'aria-label': '뒤로', html: icon('left', 2), onclick: () => showView(params.manual ? 'setup' : 'login') })),
    h('div', { class: 'hero sm', html: appIcon() }),
    h('h3', {}, title),
    f.el, err,
    h('button', { type: 'button', class: 'kakao tap', onclick: go, html: brand('kakao') + cta })));
}

registerScreen('setup', { mount: mountSetup, unmount: unmountGoogleSetup });
