// 수유 끝나면 수면 자동 시작(설정 → 기록 → "수유 뒤 수면"). 이 기기에만 저장(bl.autosleep).
const KEY = 'bl.autosleep';
export const FEEDS = ['분유', '모유', '유축수유'];
export const autoSleepOn = () => { try { return localStorage.getItem(KEY) === '1'; } catch (e) { return false; } };
export const setAutoSleep = (on) => { try { if (on) localStorage.setItem(KEY, '1'); else localStorage.removeItem(KEY); } catch (e) { /* 저장 못 함 */ } };

