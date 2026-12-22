// 시작점: 사본을 읽고 껍데기를 띄우고 서비스 워커를 등록. 화면(home, today ...)은 각자 shell.js의 registerScreen으로 꽂힘.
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
if (getKey()) auth.resume();
else if (ret) handleReturn(ret);

if ('serviceWorker' in navigator && location.protocol !== 'file:') {
  navigator.serviceWorker.register('sw.js').catch((e) => console.warn('서비스 워커 등록 실패', e));
}
