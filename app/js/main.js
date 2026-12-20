// 시작점: 사본을 읽고 껍데기를 띄우고 서비스 워커를 등록. 화면(home, today ...)은 각자 shell.js의 registerScreen으로 꽂힘.
import * as store from './store.js';
import { start } from './shell.js';
import { getKey } from './api.js';
import * as auth from './auth.js';
import { handleReturn } from './screens/login.js';
import './screens/setup.js';
import './screens/home.js';
import './screens/today.js';
// 다음 작업이 여기에 화면을 import 한다: import './screens/stats.js'; ...

export { registerScreen } from './shell.js';

store.load();
auth.initEndpoint();
const ret = auth.finishKakao(); // 카카오에서 돌아왔으면 {code, pending}
start();
if (getKey()) auth.resume();
else if (ret) handleReturn(ret);

if ('serviceWorker' in navigator && location.protocol !== 'file:') {
  navigator.serviceWorker.register('sw.js').catch((e) => console.warn('서비스 워커 등록 실패', e));
}
