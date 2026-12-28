// 카카오 로그인 · 처음 시작 · 초대 참여 · 연결 코드 · 다른 기기에서 열기 링크. 화면은 screens/login.js, setup.js.
// 홈 화면 앱 연결 코드는 설정 → 기기에서만 보인다(로그인 직후 화면 아래에 띄우던 줄은 없앰).
import { call, setEndpoint, setKey, getKey, getEndpoint } from './api.js';
import * as store from './store.js';
import * as sync from './sync.js';
import * as outbox from './outbox.js';
import * as shell from './shell.js';
import { setUrl } from './back.js';

const PENDING = 'bl.pending';
const ENDPOINT = 'bl.endpoint';
const ls = () => (typeof localStorage !== 'undefined' ? localStorage : null);

/** 주소 뒤 #s=스크립트주소&i=초대코드 */
export function readHash() {
  const p = new URLSearchParams(location.hash.replace(/^#/, ''));
  const out = {};
  if (validAddress(p.get('s') || '')) out.s = p.get('s'); // 기록 서버 모양이 아닌 주소는 없는 것으로
  if (p.get('i')) out.i = p.get('i');
  return out;
}

/**
 * 시작할 때 쓸 주소를 정해 돌려줌(없으면 ''). 로그인 전: 주소 뒤 s, 없으면 저장된 주소.
 * 로그인된 기기: 늘 저장된 주소. 열쇠는 그 열쇠를 준 서버에만 보냄(남이 만든 링크를 열어도 열쇠가 딴 곳으로 가지 않게).
 */
export function initEndpoint() {
  const link = readHash().s || '', saved = (ls() && ls().getItem(ENDPOINT)) || '';
  const keep = !!(getKey() && saved), url = keep ? saved : link || saved;
  if (keep && link && link !== saved) { otherLink = true; setUrl('#s=' + encodeURIComponent(saved)); }
  if (url) setEndpoint(url);
  return url;
}

let otherLink = false;
/** 로그인된 채로 다른 기록의 링크를 열었는지(한 번만 true) */
export const openedOtherLink = () => { const v = otherLink; otherLink = false; return v; };

export const redirectUri = () => location.origin + location.pathname;

const REAL_EXEC = /^https:\/\/script\.google\.com\/(?:a\/macros\/[^/]+|macros)\/s\/[A-Za-z0-9_-]+\/exec$/;
/** 기록 서버 주소 모양 확인: 구글 앱스 스크립트 웹 앱 또는 시험용 http://127.0.0.1 */
export function validAddress(s) {
  return REAL_EXEC.test(s) || /^http:\/\/127\.0\.0\.1(:\d+)?(\/\S*)?$/.test(s);
}

/** 주소가 config에 답하는지 확인. 답하면 config, 아니면 null. 성공해도 저장은 로그인이 끝난 뒤. */
export async function checkAddress(url) {
  if (!validAddress(url)) return null;
  const before = getEndpoint();
  setEndpoint(url);
  try { const cfg = await call('config'); ls().setItem(ENDPOINT, url); return cfg; } catch (e) { setEndpoint(before); return null; }
}

/** 다른 기기에서 열기 링크: 앱 주소 + #s=시트주소 (초대 링크와 같은 모양, 초대 코드 없음) */
export const openLink = () => location.origin + location.pathname + '#s=' + encodeURIComponent(getEndpoint());

const randomState = () => Array.from(globalThis.crypto.getRandomValues(new Uint8Array(12)), (b) => b.toString(16).padStart(2, '0')).join('');

/** 카카오로 보냄. 돌아오면 주소 뒤(#)가 사라지므로 {s, i, step, state}를 먼저 저장. step: 'login' | 'setup' */
export async function startKakao({ invite, step = 'login' } = {}) {
  const s = getEndpoint();
  const cfg = await call('config');
  const state = randomState();
  ls().setItem(PENDING, JSON.stringify({ s, i: invite || undefined, step, state }));
  const u = new URL(cfg.authorizeUrl);
  u.searchParams.set('client_id', cfg.kakaoKey);
  u.searchParams.set('redirect_uri', redirectUri());
  u.searchParams.set('response_type', 'code');
  u.searchParams.set('state', state);
  location.assign(u.toString());
}

/** 카카오에서 돌아왔는지 확인. 맞으면 {code, pending}, 아니면 null. 어느 쪽이든 주소에서 code·state는 지움. */
export function finishKakao() {
  const q = new URLSearchParams(location.search);
  const code = q.get('code'), state = q.get('state');
  if (code === null && state === null) return null;
  q.delete('code'); q.delete('state');
  const search = q.toString();
  history.replaceState(null, '', location.pathname + (search ? '?' + search : '') + location.hash);
  let pending = null;
  try { pending = JSON.parse(ls().getItem(PENDING) || 'null'); } catch (e) { /* 깨진 값은 없는 것으로 */ }
  ls().removeItem(PENDING);
  if (!code || !pending || !pending.state || pending.state !== state || !pending.s) return null;
  setEndpoint(pending.s);
  return { code, pending };
}

let stopSync = null;
const loggedIn = [];
/** 로그인이 끝날 때마다(처음 시작·로그인·초대·연결 코드) 부를 함수: 설정의 이름 창 */
export function onLoggedIn(fn) { loggedIn.push(fn); }

/** 로그인·처음 시작·연결 코드가 끝난 뒤 공통: 열쇠 저장, 사본 받기, 받아오기 시작, 화면 정하기 */
export async function afterLogin(res, how) {
  const exec = getEndpoint();
  try { ls().setItem(ENDPOINT, exec); } catch (e) { store.saveFailed(e); }
  setKey(res.k);
  // 이 기기에서 카카오로 들어온 가족이면 기억: 다음 첫 화면에도 [카카오로 시작]을 보여 줌
  // 이 기기에서 실제로 카카오로 들어왔으면 기억(다음 첫 화면에 [카카오로 시작]), 구글로 들어왔으면 지움. 연결 코드는 그대로.
  // 다른 기기에서 이미 이름을 정했으면 이 기기에서도 이름 창을 띄우지 않음
  try { if (res && res.named && res.me) ls().setItem('bl.named.' + res.me.id, '1'); } catch (e) { /* 무시 */ }
  try { if (how === 'kakao') ls().setItem('bl.kakao2', '1'); else if (how === 'google') ls().removeItem('bl.kakao2'); } catch (e) { /* 무시 */ }
  store.clearSaved(); // 다른 사람의 사본이 남아 있지 않게
  store.reset();
  store.merge(await call('pull', { since: 0 }));
  rememberAddress();
  if (stopSync) stopSync();
  stopSync = sync.start();
  outbox.flush();
  setUrl('#s=' + encodeURIComponent(exec)); // 방문 기록에 새 자리를 만들지 않음(뒤로가기 자리 수가 어긋나지 않게)
  shell.start();
  for (const fn of loggedIn) { try { fn(res.me); } catch (e) { console.error(e); } }
  return res.me;
}

/**
 * 나가기: 열쇠·사본·보낼 목록을 지우고 로그인 화면으로. 받아오기도 멈춤.
 * keepEndpoint(기본 true)면 시트 주소는 남겨 같은 기록으로 다시 로그인, false면 주소와 주소 뒤(#)도 지워 "새 기록"부터.
 */
export function logout({ keepEndpoint = true } = {}) {
  if (stopSync) { stopSync(); stopSync = null; }
  outbox.reset();
  outbox.clearSaved();
  setKey(null);
  const s = ls();
  store.clearSaved();
  if (s) { s.removeItem('bl.buttonsq'); s.removeItem('bl.remind.seen'); s.removeItem('bl.siri'); s.removeItem(PENDING); if (!keepEndpoint) s.removeItem(ENDPOINT); }
  store.reset();
  if (!keepEndpoint) {
    setEndpoint('');
    setUrl(location.pathname + location.search);
  }
  shell.start();
}

/** 이미 열쇠가 있는 채로 켠 앱: 받아오기 시작 */
export function resume() {
  if (stopSync) return;
  stopSync = sync.start();
  outbox.flush();
  const off = store.subscribe(() => { if (rememberAddress()) off(); }); // 받아온 뒤(서버를 업데이트한 뒤에도) 한 번
}

// 관리자 기기: 설정 탭 '주소'가 비었거나 다르면 이 기록 서버 주소를 적어 둠(새 기기에서 구글로 시작할 때 이 주소를 찾음).
// 옛 서버(설정에 address가 없음)·관리자 아님·시험 주소면 하지 않음. 한 번 보냈으면 true.
let addressSent = '';
let updatePrompted = false;
export function rememberAddress() {
  const exec = getEndpoint();
  const st = store.state;
  if (st.me && st.me.role === '관리자' && !updatePrompted) { // 옛 서버면 [업데이트] 알림 한 번(동적: 화면 모듈과 고리 안 생기게)
    updatePrompted = true;
    import('./screens/settings/server.js').then((m) => m.promptServerUpdate()).catch(() => {});
  }
  if (!st.me || st.me.role !== '관리자' || !st.settings || typeof st.settings.address !== 'string') return false;
  if (st.settings.address === exec || addressSent === exec || !REAL_EXEC.test(exec)) return true;
  addressSent = exec;
  call('settings.save', { settings: { address: exec } }).catch(() => { addressSent = ''; });
  return true;
}

export async function completeSetup(code, recordName) {
  const res = await call('setup', { code, redirect: redirectUri(), recordName });
  return afterLogin(res, 'kakao');
}

export async function completeLogin(code, invite) {
  const res = await call('login', { code, redirect: redirectUri(), ...(invite ? { invite } : {}) });
  return afterLogin(res, 'kakao');
}

export const invitePeek = (invite) => call('invite.peek', { invite });

/** 로그인한 쪽(사파리)에서 6자리 코드를 받음 */
export async function connectCode() {
  return (await call('connect.create')).code;
}

/** 홈 화면 앱에서 코드를 넣음: 같은 사람의 새 기기 열쇠 */
export async function useConnectCode(code) {
  const res = await call('connect.use', { code: String(code).trim() });
  return afterLogin(res);
}

