// 기기의 뒤로가기: 앱이 꺼지지 않고 한 겹씩 닫힘(창·목록 → 설정 안 화면 → 다른 탭 → 홈). 홈에서는 알림을 한 번 띄우고, 이어서 또 누르면 앱이 닫힘.
// 방문 기록에 겹 수만큼 자리를 둠({d: 겹}). 화면이 바뀌면 자리 수를 맞추고, 뒤로가기로 자리가 줄면 그만큼 닫음.
import { toast } from './ui/toast.js';

const layers = []; // 떠 있는 창·목록을 닫는 함수(맨 뒤가 맨 위)
let base = { depth: () => 0, pop: () => {}, home: () => false }; // shell.js 의 탭·화면
let armed = 0; // 홈에서 한 번 더 묻는 자리(처음 누른 뒤부터)
let url = '', moving = 0, queued = false, ready = false;
const has = typeof window !== 'undefined' && typeof history !== 'undefined' && !!history.pushState;
const at = () => history.state?.d || 0;
const want = () => armed + base.depth() + layers.length;

/** 창·목록을 띄울 때 부름 → 닫힐 때 부를 함수 */
export function layer(close) {
  layers.push(close);
  syncBack();
  return () => { const i = layers.indexOf(close); if (i >= 0) { layers.splice(i, 1); syncBack(); } };
}

/** 주소를 바꿈(방문 기록의 자리 수는 그대로) */
export function setUrl(u) {
  history.replaceState(history.state, '', u);
  url = location.href;
}

/** 화면이 바뀐 뒤 자리 수를 맞춤(한꺼번에 바뀐 것은 한 번만) */
export function syncBack() {
  if (!has || queued) return;
  queued = true;
  queueMicrotask(() => { queued = false; settle(); });
}

function settle() {
  if (!ready || moving) return;
  const n = want(), d = at();
  if (n > d) for (let i = d + 1; i <= n; i++) history.pushState({ d: i }, '', url);
  else if (n < d) {
    moving = setTimeout(arrived, 700); // 돌아왔다는 소식이 안 오는 기기에서도 멈추지 않게
    history.go(n - d);
  }
}
function arrived() { clearTimeout(moving); moving = 0; settle(); }

function onPop(e) {
  if (e.state === null && location.href !== url) { // 앱을 켠 채 다른 주소(초대 링크 등)로 옮김: 건드리지 않음
    url = location.href;
    history.replaceState({ d: at() }, '', url);
  } else if (location.href !== url) history.replaceState(history.state, '', url); // 옛 자리의 주소도 지금 주소로
  if (moving) return arrived();
  let n = want() - at();
  while (n-- > 0) {
    if (layers.length) layers.pop()();
    else if (base.depth()) base.pop();
    else if (armed) { armed = 0; toast('한 번 더 누르면 앱이 닫힘'); }
  }
  syncBack();
}

/** 처음 한 번: 탭·화면 쪽 함수를 받고 듣기 시작 */
export function startBack(b) {
  base = b;
  if (!has || ready) return syncBack();
  ready = true;
  url = location.href;
  if (history.state?.d === undefined) history.replaceState({ d: 0 }, '', url);
  history.scrollRestoration = 'manual';
  window.addEventListener('popstate', onPop);
  // 누른 적 없이 만든 자리는 브라우저가 건너뛰므로 손을 뗄 때 둠
  document.addEventListener('click', () => { if (!armed && base.home()) { armed = 1; syncBack(); } }, true);
  syncBack();
}
