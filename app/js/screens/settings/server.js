// 설정 → 기록 → 서버(관리자만): 가족 서버 코드가 최신인지 보이고, 아니면 [업데이트]로 새 코드를 올려 같은 주소를 새 버전으로 옮긴다.
import { h } from '../../ui/dom.js';
import { icon } from '../../ui/icons.js';
import { toast } from '../../ui/toast.js';
import { call, getEndpoint } from '../../api.js';
import { SERVER_VERSION } from '../../server-version.js';
import { GOOGLE_CLIENT_ID, KAKAO_REST_KEY } from '../../config.js';
import { updateServer, loadServerCode, deploymentIdFromUrl, USER_SETTINGS } from '../../google-setup.js';
import { googleToken, loadGis, forgetToken } from '../../google-token.js';
import { googleErrText } from '../setup-google.js';

let info = null;      // 서버 config 답 {scriptId, serverVersion, kakaoKey}
let infoFor = '';     // 그 답을 받은 시트 주소
let busy = false, err = null;
let onChange = () => {};

/** 설정을 열 때(관리자): 서버에 버전을 물어보고, 답이 오면 다시 그림 */
export function initServerRow(rerender) {
  onChange = rerender;
  const ep = getEndpoint();
  call('config').then((c) => { info = c; infoFor = ep; onChange(); }).catch(() => { /* 오프라인: 줄을 안 보임 */ });
}

const canUpdate = () => !!(GOOGLE_CLIENT_ID && info.scriptId && deploymentIdFromUrl(getEndpoint()));

async function run() {
  if (busy) return;
  busy = true; err = null; onChange();
  try {
    toast('서버 업데이트 중');
    const token = await googleToken(); // 누른 순간 구글 창
    const code = await loadServerCode((u, i) => fetch(u, i));
    await updateServer({ fetch: (u, i) => fetch(u, i), token, scriptId: info.scriptId, endpoint: getEndpoint(), code, kakaoKey: info.kakaoKey || KAKAO_REST_KEY });
    info = { ...info, serverVersion: SERVER_VERSION };
    toast('서버 업데이트 완료');
  } catch (e) {
    if (e && (e.code === 'auth' || e.code === 'denied')) forgetToken();
    err = e;
  }
  busy = false; onChange();
}

/**
 * 관리자가 앱을 열 때: 서버가 옛 버전이면 아래에 [업데이트] 알림 한 번(구글 창은 누른 순간에만 열 수 있어 한 번 누름).
 * 구글로 시작할 때는 같은 구글 창에서 저절로 하므로 이 알림이 필요 없음. 설정 → 서버 줄은 그대로 예비.
 */
let prompted = '';
export function promptServerUpdate() {
  const ep = getEndpoint();
  if (!GOOGLE_CLIENT_ID || prompted === ep) return;
  prompted = ep;
  call('config').then((c) => {
    info = c; infoFor = ep;
    if (!c || c.serverVersion === SERVER_VERSION || !canUpdate()) return;
    loadGis().catch(() => {});
    toast('서버 업데이트 필요', { sub: '새 기능(구글로 시작)을 쓰려면', ms: 12000, actions: [{ label: '업데이트', fn: () => run() }] });
  }).catch(() => { prompted = ''; });
}

/** "기록" 묶음에 넣을 줄(들). 버전을 모르면 없음. */
export function serverRows() {
  if (!info || infoFor !== getEndpoint()) return [];
  const lead = [h('span', { class: 'ri', html: icon('sync') }), '서버'];
  if (info.serverVersion === SERVER_VERSION) return [h('div', { class: 'row ro', 'data-row': 'server' }, ...lead, h('span', { class: 'v' }, '최신'))];
  if (!canUpdate()) return [h('div', { class: 'row ro', 'data-row': 'server' }, ...lead, h('span', { class: 'v' }, '업데이트 필요'))];
  loadGis().catch(() => {}); // 누를 때 창이 막히지 않게 미리
  const label = busy ? '업데이트 중' : err ? '다시 시도' : '업데이트';
  const rows = [h('button', { type: 'button', class: 'row', 'data-row': 'server', 'aria-busy': busy ? 'true' : null, onclick: run }, ...lead,
    h('span', { class: 'v' }, err ? h('span', { class: 'serr' }, googleErrText(err)) : null, h('span', { class: 'pill upd' }, label)))];
  if (err && err.code === 'api_off') {
    rows.push(h('a', { class: 'row', href: USER_SETTINGS, target: '_blank', rel: 'noopener', 'data-row': 'server-switch' },
      h('span', { class: 'ri', html: icon('link') }), '스위치 켜기', h('span', { class: 'v', html: icon('chev') })));
  }
  return rows;
}
