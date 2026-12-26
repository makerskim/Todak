// 할 일 알림의 계산. 알림 = {id, text, time:'HH:mm', babies:[id], on, since}. 알려 주기만 함: 체크도, 다시 알림도 없음.
import * as store from './store.js';
import { dayStart } from './time.js';

const MIN = 60e3, DAY = 86400e3;
export const MAX_REMINDERS = 30, MAX_ITEMS = 6, TEXT_MAX = 40;

/** "유산균, 비타민D" → ['유산균', '비타민D'] */
export const splitItems = (text) => [...new Set(String(text || '').split(/[,，\n]/).map((t) => t.trim()).filter(Boolean))].slice(0, MAX_ITEMS);
export const reminders = (settings = store.state.settings) => (Array.isArray(settings?.reminders) ? settings.reminders : []);
export const byTime = (list) => [...list].sort((a, b) => a.time.localeCompare(b.time) || a.text.localeCompare(b.text, 'ko'));
export const seenKey = (at, id) => `${at}/${id}`;

/**
 * 지금 알릴 것, 같은 시각끼리 한 묶음으로 이른 것부터: [{at, keys, rows:[{baby, items}]}]. 순수 함수.
 * 앱을 켠 때(from, 그 분의 0초부터)와 지금 사이에 시각이 된 것만: 꺼져 있던 동안 지난 것은 알리지 않음.
 */
export function dueList({ settings, babies, from, now, seen = {} }) {
  const slots = new Map(), start = Math.floor(from / MIN) * MIN;
  for (const r of byTime(reminders(settings))) {
    if (!r.on || !/^\d{2}:\d{2}$/.test(r.time || '')) continue;
    const who = babies.filter((b) => (r.babies || []).includes(b.id)), items = splitItems(r.text);
    if (!who.length || !items.length) continue;
    const [hh, mm] = r.time.split(':').map(Number);
    for (let d = dayStart(start); d <= now; d += DAY) {
      const at = d + (hh * 60 + mm) * MIN, key = seenKey(at, r.id);
      if (at < start || at > now || at < (r.since || 0) || seen[key]) continue;
      const slot = slots.get(at) || { at, keys: [], by: new Map() };
      slot.keys.push(key);
      for (const b of who) slot.by.set(b.id, [...new Set([...(slot.by.get(b.id) || []), ...items])]);
      slots.set(at, slot);
    }
  }
  return [...slots.values()].sort((a, b) => a.at - b.at)
    .map(({ at, keys, by }) => ({ at, keys, rows: babies.filter((b) => by.has(b.id)).map((baby) => ({ baby, items: by.get(baby.id) })) }));
}
