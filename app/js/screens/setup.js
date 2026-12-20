// 처음 시작: 새 기록 → 시트 주소 → 카카오 → 기록 이름 → 아기 추가
import { h } from '../ui/dom.js';
import { icon, appIcon, brand } from '../ui/icons.js';
import { registerScreen, showView } from '../shell.js';
import * as auth from '../auth.js';

const ERRS = {
  already_setup: '이미 만들어진 기록이에요. 초대 링크로 참여하세요',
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
  const say = (t) => err.replaceChildren(t ? h('div', { class: 'msg' }, h('b', {}, t)) : '');
  let busy = false;
  const run = (fn) => async () => {
    if (busy) return; busy = true; say('');
    try { await fn(); } catch (e) { say(ERRS[e.err] || '오류'); busy = false; }
  };

  let title, f, cta, onGo;
  if (params.code) {
    title = '기록 이름';
    f = field('기록 이름', { placeholder: '예: 토닥이네', maxlength: '30' });
    cta = '시작';
    onGo = async () => {
      const name = f.input.value.trim();
      if (!name) { say('기록 이름 필요'); busy = false; return; }
      await auth.completeSetup(params.code, name);
      showView('baby-edit');
    };
  } else {
    title = '새 기록';
    f = field('시트 주소', { placeholder: 'https://script.google.com/…/exec', inputmode: 'url' });
    cta = '카카오로 시작';
    onGo = async () => {
      const url = f.input.value.trim();
      const cfg = await auth.checkAddress(url);
      if (!cfg) { say('주소 확인 필요'); busy = false; return; }
      if (cfg.hasAdmin) { say('이미 만들어진 기록이에요. 초대 링크로 참여하세요'); busy = false; return; }
      await auth.startKakao({ step: 'setup' });
    };
  }
  const go = run(onGo);
  f.input.addEventListener('keydown', (e) => { if (e.key === 'Enter') go(); });
  el.append(h('div', { class: 'login setup' },
    h('div', { class: 'sbk' }, params.code ? null : h('button', { type: 'button', class: 'lnk back', 'aria-label': '뒤로', html: icon('left', 2), onclick: () => showView('login') })),
    h('div', { class: 'hero sm', html: appIcon() }),
    h('h3', {}, title),
    f.el, err,
    h('button', { type: 'button', class: params.code ? 'cta' : 'kakao tap', onclick: go, html: params.code ? cta : brand('kakao') + cta })));
}

registerScreen('setup', { mount: mountSetup });
