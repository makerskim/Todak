// 시작점: 사본을 읽고 껍데기를 띄우고 서비스 워커를 등록. 화면(home, today ...)은 각자 shell.js의 registerScreen으로 꽂힘.
import './nozoom.js';
import { applyTheme } from './theme.js';
import * as store from './store.js';
import { start } from './shell.js';
import { getKey } from './api.js';
import * as auth from './auth.js';
import { handleReturn } from './screens/login.js';
import './screens/setup.js';
import './screens/home.js';
import './screens/today.js';
import './screens/stats.js';
import './screens/settings.js';
import './screens/baby-edit.js';
import './screens/siri.js';
import './screens/reminder-popup.js';
import * as outbox from './outbox.js';
import { toast } from './ui/toast.js';

export { registerScreen } from './shell.js';

// 내보내졌거나 열쇠가 틀리면(status auth) 한 곳에서 로그인 화면으로
store.subscribe((st) => { if (st.status === 'auth' && getKey()) auth.logout({ keepEndpoint: true }); });
// 권한이 보기로 내려가 못 보낸 기록은 버림(로그아웃하지 않음)
outbox.setOnDropped((n) => toast('권한 변경', { sub: `보내지 않은 기록 ${n}개 취소` }));
// 휴대폰에 저장을 못 함(저장 공간 부족 등): 조용히 잃지 않게 알림(1분에 한 번)
let lastSaveToast = 0;
store.setOnSaveError(() => {
  const now = Date.now();
  if (now - lastSaveToast < 60000) return;
  lastSaveToast = now;
  toast('저장 공간 부족', { sub: '휴대폰 저장 공간 확인' });
});

store.load();
auth.initEndpoint();
const ret = auth.finishKakao(); // 카카오에서 돌아왔으면 {code, pending}
start();
if (getKey()) {
  auth.resume();
  if (auth.openedOtherLink()) toast('지금 기록으로 열림', { sub: '다른 기록은 로그아웃 뒤 열기' });
}
else if (ret) handleReturn(ret);

// 새 버전 받기: 새 서비스 워커가 자리를 잡으면(controllerchange) 한 번 새로고침해 옛 화면이 남지 않게.
// 처음 설치(이전 워커 없음)는 새로고침하지 않음. 창·입력 중이면 다음에 앱을 다시 볼 때 새로고침.
// 앱을 다시 볼 때마다(visibilitychange → visible) 새 버전이 있는지 확인.
if ('serviceWorker' in navigator && location.protocol !== 'file:') {
  const sw = navigator.serviceWorker;
  const hadController = !!sw.controller;
  let reloaded = false, pending = false;
  const busy = () => !!document.querySelector('.sheet, .scrim') || /^(INPUT|TEXTAREA|SELECT)$/.test(document.activeElement?.tagName || '');
  const reload = () => { if (reloaded) return; reloaded = true; location.reload(); };
  sw.addEventListener('controllerchange', () => {
    if (!hadController) return;
    if (busy()) pending = true; else reload();
  });
  sw.register('sw.js', { updateViaCache: 'none' }).then((reg) => {
    document.addEventListener('visibilitychange', () => {
      if (document.visibilityState !== 'visible') return;
      if (pending && !busy()) { reload(); return; }
      if (reg && typeof reg.update === 'function') reg.update().catch(() => {});
    });
  }).catch((e) => console.warn('서비스 워커 등록 실패', e));
}
applyTheme();
