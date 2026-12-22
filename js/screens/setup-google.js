// 새 기록 → 구글로 시트 만들기: 구글 연결 → 시트·서버 만들기(꺼져 있으면 스위치 켜기) → 허용 → 구글로 시작(시트 주인 = 관리자).
// 구글 쪽 일은 google-setup.js, 토큰은 google-token.js. 진행 상황은 bl.gsetup에 저장해 다시 시도해도 시트가 두 개 생기지 않는다.
import { h } from '../ui/dom.js';
import { icon, appIcon, brand } from '../ui/icons.js';
import { showView } from '../shell.js';
import * as auth from '../auth.js';
import { getEndpoint, setEndpoint } from '../api.js';
import { GOOGLE_CLIENT_ID, KAKAO_REST_KEY } from '../config.js';
import { createSetup, loadServerCode, USER_SETTINGS } from '../google-setup.js';
import { googleToken, loadGis, forgetToken, peekToken } from '../google-token.js';
import { googleSignIn } from '../google-login.js';
import * as store from '../store.js';

export const PROGRESS = 'bl.gsetup';
const POLL_MS = 3000;
const POLL_FOR_MS = 3 * 60 * 1000;

/** 구글 버튼을 보일 수 있는지: 클라이언트 ID와 (새 서버에 넣을) 카카오 키가 모두 있어야 함 */
export const googleReady = () => !!(GOOGLE_CLIENT_ID && KAKAO_REST_KEY);

const ERRS = { api_off: '스위치 켜기 필요', busy: '잠시 뒤 다시', network: '연결 필요' };
/** 구글 오류 → 짧은 한 줄 */
export const googleErrText = (e) => ERRS[e && e.code] || '구글 연결 필요';

const STEPS = ['구글 연결', '시트·서버 만들기', '허용', '구글로 시작'];
const STEP_OF = { start: 0, api_off: 1, allow: 2, kakao: 3 };

const ls = () => globalThis.localStorage;
const readProgress = () => { try { return JSON.parse(ls().getItem(PROGRESS) || '{}') || {}; } catch { return {}; } };
const saveProgress = (p) => { try { ls().setItem(PROGRESS, JSON.stringify(p)); } catch { /* 저장 못 하면 이번 화면 동안만 */ } };
export const clearProgress = () => { try { ls().removeItem(PROGRESS); } catch { /* 없음 */ } };

const CHECK = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="m5 12.5 4.5 4.5L19 7.5"/></svg>';

let cleanup = null;

export function unmountGoogleSetup() { cleanup?.(); cleanup = null; }

export function mountGoogleSetup(el) {
  unmountGoogleSetup();
  let phase = 'start';     // start | busy | error | api_off | allow | kakao
  let stage = 0;           // busy 동안: 0 구글 연결, 1 만들기
  let err = null;          // {t, hint}
  let endpoint = readProgress().endpoint || '';
  let alive = true, pollTimer = null, pollUntil = 0, checking = false;

  const root = h('div', { class: 'login setup gsetup' });
  el.append(root);

  const msg = () => (err ? h('div', { class: 'msg', role: 'alert' }, h('b', {}, err.t), err.hint ? h('span', {}, err.hint) : null) : null);

  function stepList() {
    const cur = phase === 'busy' || phase === 'error' ? stage : STEP_OF[phase];
    return h('ol', { class: 'gsteps', 'aria-label': '순서' }, STEPS.map((t, i) => h('li', {
      class: i < cur ? 'done' : i === cur ? 'on' : '', 'data-step': String(i + 1), 'aria-current': i === cur ? 'step' : null,
    }, h('i', { html: i < cur ? CHECK : '' }, i < cur ? '' : String(i + 1)), h('span', {}, t))));
  }

  function actions() {
    if (phase === 'start' || phase === 'busy' || phase === 'error') {
      const busy = phase === 'busy';
      return [h('button', { type: 'button', class: 'gbtn tap' + (busy ? ' off' : ''), 'aria-disabled': busy ? 'true' : null, onclick: make,
        html: brand('google') + `<span>${busy ? '만드는 중' : phase === 'error' ? '다시 시도' : '구글로 시트 만들기'}</span>` })];
    }
    if (phase === 'api_off') {
      return [
        h('a', { class: 'cta ink tap', href: USER_SETTINGS, target: '_blank', rel: 'noopener' }, '스위치 켜기'),
        h('button', { type: 'button', class: 'cta soft tap', onclick: make }, '다시 시도')];
    }
    if (phase === 'allow') {
      return [
        h('button', { type: 'button', class: 'cta ink tap', onclick: () => { window.open(endpoint, '_blank', 'noopener'); } }, '허용'),
        h('button', { type: 'button', class: 'cta soft tap', onclick: () => { pollUntil = Date.now() + POLL_FOR_MS; poll(true); } }, '확인')];
    }
    return [h('button', { type: 'button', class: 'gbtn tap', 'data-login': 'google', onclick: start, html: brand('google') + '<span>구글로 시작</span>' })];
  }

  const HINTS = {
    start: '기록은 내 구글 드라이브에',
    busy: '구글 창에서 계정 고르기 → 허용',
    error: '',
    api_off: '구글 설정에서 Apps Script API 켜기',
    allow: '새 창에서 내 계정 → 허용, 닫고 돌아오기',
    kakao: '연결 완료',
  };

  function draw() {
    root.replaceChildren(
      h('div', { class: 'sbk' }, h('button', { type: 'button', class: 'lnk back', 'aria-label': '뒤로', html: icon('left', 2), onclick: () => showView('login') })),
      h('div', { class: 'hero sm', html: appIcon() }),
      h('h3', {}, '새 기록'),
      h('p', { class: 'gsub' }, HINTS[phase]),
      stepList(),
      h('div', { class: 'msgslot' }, msg()),
      ...actions(),
      h('div', { class: 'grow' }),
      h('div', { class: 'lnks' },
        h('a', { class: 'lnk', href: 'guide/start.html', target: '_blank', rel: 'noopener' }, '방법 보기'),
        h('button', { type: 'button', class: 'lnk', onclick: () => showView('setup', { manual: true }) }, '시트 주소 직접 입력'),
        canRestart() ? h('button', { type: 'button', class: 'lnk', onclick: restart }, '처음부터 다시') : null));
  }

  // 하다 만 것이 있으면(진행 상황 저장됨 또는 첫 단계가 아님) 버릴 수 있음
  const canRestart = () => phase !== 'busy' && (phase !== 'start' || Object.keys(readProgress()).length > 0);

  // 처음부터 다시: 진행 상황과, 이 흐름이 저장한 주소(아직 기록이 시작되지 않은 것)를 지우고 새 기록 첫 화면으로
  function restart() {
    const mine = readProgress().endpoint || endpoint;
    clearProgress();
    if (mine) {
      try { if (ls().getItem('bl.endpoint') === mine) ls().removeItem('bl.endpoint'); } catch { /* 없음 */ }
      if (getEndpoint() === mine) setEndpoint('');
    }
    showView('setup');
  }

  function set(next, e) { phase = next; err = e || null; draw(); }

  async function make() {
    if (phase === 'busy') return;
    stage = 0; set('busy');
    try {
      const token = await googleToken(); // 누른 순간 구글 창
      if (!alive) return;
      stage = 1; draw();
      const code = await loadServerCode((u, i) => fetch(u, i));
      const out = await createSetup({ fetch: (u, i) => fetch(u, i), token, code, kakaoKey: KAKAO_REST_KEY, progress: readProgress(), save: saveProgress });
      if (!alive) return;
      endpoint = out.endpoint;
      set('allow');
      pollUntil = Date.now() + POLL_FOR_MS;
      poll(false);
    } catch (e) {
      if (!alive) return;
      if (e && (e.code === 'auth' || e.code === 'denied')) forgetToken();
      if (e && e.code === 'api_off') set('api_off', { t: googleErrText(e), hint: '켠 뒤 다시 시도' });
      else set('error', { t: googleErrText(e) });
    }
  }

  // 허용: 주인이 새 창에서 허용할 때까지 3초마다 config를 물어봄(이 단계가 보일 때만, 최대 3분)
  async function poll(manual) {
    clearTimeout(pollTimer); pollTimer = null;
    if (!alive || phase !== 'allow' || checking) return;
    checking = true;
    const cfg = await auth.checkAddress(endpoint);
    checking = false;
    if (!alive || phase !== 'allow') return;
    if (cfg) {
      if (cfg.hasAdmin) { clearProgress(); endpoint = ''; set('start', { t: '이미 있는 기록', hint: '초대 링크로 참여' }); return; }
      set('kakao');
      return;
    }
    if (manual || Date.now() >= pollUntil) { err = { t: '허용 필요', hint: '허용 → 새 창에서 내 계정 → 허용' }; draw(); }
    if (Date.now() < pollUntil) pollTimer = setTimeout(() => poll(false), POLL_MS);
  }

  // 시트 주인의 구글 계정으로 첫 관리자(만들 때 받은 토큰을 그대로, 없으면 구글 창)
  let starting = false;
  async function start() {
    if (starting) return; starting = true;
    try {
      await googleSignIn({ token: peekToken() }); // 만들 때 받은 토큰이 남아 있으면 창 없이
      clearProgress();
      if (!store.state.babies.length) showView('baby-edit');
    } catch (e) {
      if (e && (e.code === 'auth' || e.err === 'google')) forgetToken();
      set('kakao', { t: (e && (e.err === 'network' || e.code === 'network')) ? '연결 필요' : (e && e.err === 'already_setup') ? '이미 있는 기록' : '구글 확인 필요' });
    }
    starting = false;
  }

  // 다른 창(구글 허용)에서 돌아오면 바로 한 번 더 확인
  const onVisible = () => {
    if (document.visibilityState === 'visible' && phase === 'allow') { pollUntil = Math.max(pollUntil, Date.now() + POLL_FOR_MS); poll(false); }
  };
  document.addEventListener('visibilitychange', onVisible);
  cleanup = () => { alive = false; clearTimeout(pollTimer); document.removeEventListener('visibilitychange', onVisible); };

  if (endpoint) { phase = 'allow'; draw(); pollUntil = Date.now() + POLL_FOR_MS; poll(false); }
  else { draw(); loadGis().catch(() => {}); } // 누를 때 창이 막히지 않게 이 화면에서 미리 불러 둠
}
