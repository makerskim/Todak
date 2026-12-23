// 수유 끝나면 수면 자동 시작(설정 → 기록 → "수유 뒤 수면"). 가족 모두 같음: 시트 설정 탭 "수유뒤수면", 관리자가 켜고 끔.
import * as store from './store.js';
export const FEEDS = ['분유', '모유', '유축수유'];
export const autoSleepOn = () => store.state.settings?.autoSleep === true;
