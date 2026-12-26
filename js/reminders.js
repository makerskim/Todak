// 할 일 알림의 계산과 체크 저장. 알림 = {id, text, time:'HH:mm', babies:[id], on, since}, 체크 = settings.reminderDone[날짜][알림id] = ['아기id/할 일'].
// 체크는 사본에 먼저 적고 서버로 보냄(인터넷이 없으면 기기에 두었다가 다시).
import * as store from './store.js';
import { call, ApiError, getKey } from './api.js';
import { dayStart, kstParts } from './time.js';

const MIN = 60e3, DAY = 86400e3;
export const MAX_REMINDERS = 30, MAX_ITEMS = 6, TEXT_MAX = 40;
const LATE = 3 * 60 * MIN;    // 자정을 넘겨도 어제 것은 3시간까지 알림
export const SNOOZE = 10 * MIN;
const QKEY = 'bl.remindq', SKEY = 'bl.remind.snooze';

/** "유산균, 비타민D" → ['유산균', '비타민D'] */
export const splitItems = (text) => [...new Set(String(text || '').split(/[,，\n]/).map((t) => t.trim()).filter(Boolean))].slice(0, MAX_ITEMS);
export const keyOf = (babyId, item) => `${babyId}/${item}`;
const dayKey = (ms) => { const p = kstParts(ms); return `${p.y}-${String(p.m).padStart(2, '0')}-${String(p.d).padStart(2, '0')}`; };

export const reminders = (settings = store.state.settings) => (Array.isArray(settings?.reminders) ? settings.reminders : []);
export const byTime = (list) => [...list].sort((a, b) => a.time.localeCompare(b.time) || a.text.localeCompare(b.text, 'ko'));

/**
 * 지금 알릴 것들, 이른 것부터: [{r, at, day, babies, items, keys, done:Set}]. 순수 함수.
 * 켜져 있고, 시각이 지났고(만들거나 다시 켠 뒤의 시각만), 다 체크되지 않았고, 미루지 않은 것.
 */
export function dueList({ settings, babies, now, snoozed = {} }) {
  const out = [];
  for (const r of reminders(settings)) {
    if (!r.on || !/^\d{2}:\d{2}$/.test(r.time || '')) continue;
    const who = babies.filter((b) => (r.babies || []).includes(b.id)), items = splitItems(r.text);
    if (!who.length || !items.length) continue;
    const [hh, mm] = r.time.split(':').map(Number);
    for (const d0 of [dayStart(now) - DAY, dayStart(now)]) {
      const at = d0 + (hh * 60 + mm) * MIN;
      if (at > now || at < (r.since || 0) || (d0 < dayStart(now) && now - at > LATE)) continue;
      const day = dayKey(d0);
      if (snoozed[`${day}/${r.id}`] > now) continue;
      const done = new Set(settings.reminderDone?.[day]?.[r.id] || []);
      const keys = who.flatMap((b) => items.map((i) => keyOf(b.id, i)));
      if (keys.every((k) => done.has(k))) continue;
      out.push({ r, at, day, babies: who, items, keys, done });
    }
  }
  return out.sort((a, b) => a.at - b.at);
}

/** 체크 하나를 완료 목록에 더하거나 뺌(새 객체) */
export function applyCheck(all, { day, id, keys, on }) {
  const cur = (all?.[day]?.[id] || []).filter((k) => !keys.includes(k));
  return { ...all, [day]: { ...all?.[day], [id]: on ? [...cur, ...keys] : cur } };
}

// ── 이 기기에만: 미룬 것 ──
const ls = () => (typeof localStorage !== 'undefined' ? localStorage : null);
const read = (k, d) => { try { return JSON.parse(ls()?.getItem(k) || 'null') ?? d; } catch { return d; } };
const write = (k, v) => { try { ls()?.setItem(k, JSON.stringify(v)); } catch { /* 저장 못 해도 이번엔 그대로 */ } };
export const snoozedMap = () => read(SKEY, {});
export function snooze(o, now = Date.now()) {
  const keep = Object.fromEntries(Object.entries(snoozedMap()).filter(([, t]) => t > now));
  write(SKEY, { ...keep, [`${o.day}/${o.r.id}`]: now + SNOOZE });
}

// ── 체크 보내기 ──
let sending = false, timer = null, tries = 0;
const queue = () => read(QKEY, []);
store.addSettingsFilter((s) => { // 받아온 옛 값이 아직 못 보낸 체크를 덮지 않게
  const q = queue();
  return q.length && s ? { ...s, reminderDone: q.reduce(applyCheck, s.reminderDone || {}) } : s;
});

export function check(o, keys, on) {
  const op = { day: o.day, id: o.r.id, keys, on };
  write(QKEY, [...queue(), op]);
  store.state.settings = { ...store.state.settings, reminderDone: applyCheck(store.state.settings.reminderDone || {}, op) };
  store.changed();
  tries = 0;
  send();
}

async function send() {
  if (sending || !getKey()) return;
  sending = true;
  clearTimeout(timer); timer = null;
  try {
    for (let q = queue(); q.length; q = queue()) {
      let settings = null;
      try { settings = (await call('reminder.check', q[0])).settings; } catch (e) {
        if (!(e instanceof ApiError) || ['network', 'busy', 'server', 'bad_response'].includes(e.err)) throw e;
      } // 거절된 체크는 버림
      write(QKEY, queue().slice(1));
      tries = 0;
      if (settings && getKey()) { store.state.settings = queue().length ? { ...settings, reminderDone: queue().reduce(applyCheck, settings.reminderDone || {}) } : settings; store.changed(); }
    }
  } catch { // 인터넷 없음·바쁨: 조금 뒤 다시
    timer = setTimeout(send, Math.min(60000, 2000 * 2 ** tries++));
  } finally { sending = false; }
}
if (typeof window !== 'undefined') {
  window.addEventListener('online', () => { tries = 0; send(); });
  if (queue().length) setTimeout(send, 0);
}
