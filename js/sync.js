// 화면이 쓰는 입구: 보낼 목록에 먼저 넣고(저장), 사본에 반영하고, 15초마다 받아옴.
import { call, getKey, ApiError } from './api.js';
import * as store from './store.js';
import * as outbox from './outbox.js';
import { localToggle, splitSleep, moveSleep, joinSleep, fitSleep, reopenFeed } from './rules.js';
import { autoSleepOn, FEEDS } from './autosleep.js';

const uuid = () => globalThis.crypto.randomUUID();
const meName = () => (store.state.me && store.state.me.name) || '';

outbox.setOnNeedPull(() => pull());

export async function pull() {
  try {
    await store.whenLoaded(); // 저장된 기록을 다 읽은 뒤에 받은 시각을 씀(비었으면 처음부터 받음)
    const res = await call('pull', { since: store.state.since });
    if (!getKey()) return null; // 받는 사이 나갔으면 버림
    store.merge(res, outbox.touches);
    if (store.state.status !== 'ok') store.setStatus('ok');
    return res;
  } catch (e) {
    if (e instanceof ApiError && e.err === 'bad_key') store.setStatus('auth'); // 내보내졌거나 열쇠가 틀림. 받아오기는 보기 권한이면 되므로 forbidden은 없음
    return null;
  }
}

export const flushNow = () => outbox.flush();

export function toggle(babyId, item) {
  const at = Date.now();
  const newId = uuid();
  const also = autoSleepOn() && FEEDS.includes(item) ? ['수면'] : []; // 수유 뒤 수면이 켜져 있으면 수유 시작 = 수면 끝(서버도 같게)
  const r = localToggle([...store.state.records.values()], { babyId, item, at, newId, by: meName(), also });
  const before = new Map([...store.state.records].filter(([id]) => id === r.rec.id || r.ended.some((e) => e.id === id)));
  const undo = { remove: r.created ? [newId] : [], restore: [...before.values()] };
  outbox.enqueue({ t: 'toggle', babyId, item, at, newId }, undo); // 보낼 목록을 먼저 저장(사본 저장이 실패해도 잃지 않게)
  for (const e of r.ended) store.upsertLocal(e);
  store.upsertLocal(r.rec);
  outbox.kick();
  return { created: r.created, ended: r.ended, rec: r.rec };
}

export function addRecord(rec) {
  const now = Date.now();
  const full = { end: null, ml: null, poo: null, value: null, memo: '', ...rec, id: rec.id || uuid(), by: meName(), created: now, updated: now, deleted: false };
  const prev = store.state.records.get(full.id);
  outbox.enqueue({ t: 'add', rec: full }, { remove: prev ? [] : [full.id], restore: prev ? [prev] : [] });
  store.upsertLocal(full);
  outbox.kick();
  return full;
}

export function updateRecord(id, patch) {
  const cur = store.state.records.get(id);
  outbox.enqueue({ t: 'update', id, patch }, { remove: [], restore: cur ? [cur] : [] });
  if (cur) store.upsertLocal({ ...cur, ...patch, updated: Date.now() });
  outbox.kick();
  return store.state.records.get(id) || null;
}

function setDeleted(id, deleted) {
  const cur = store.state.records.get(id);
  outbox.enqueue({ t: deleted ? 'delete' : 'restore', id }, { remove: [], restore: cur ? [cur] : [] });
  if (cur) store.upsertLocal({ ...cur, deleted, updated: Date.now() });
  outbox.kick();
}
export const deleteRecord = (id) => setDeleted(id, true);
export const restoreRecord = (id) => setDeleted(id, false);

// 시작: 저장된 사본·목록을 읽고, 15초마다 받아옴. 돌려주는 stop()으로 끔.
export function start({ interval = 15000 } = {}) {
  store.load();
  outbox.load();
  const tick = () => { pull(); outbox.kick(); };
  const id = setInterval(tick, interval);
  if (id && typeof id.unref === 'function') id.unref();
  const onVis = () => { if (typeof document !== 'undefined' && document.visibilityState === 'visible') tick(); };
  const onOnline = () => outbox.kick();
  if (typeof document !== 'undefined') document.addEventListener('visibilitychange', onVis);
  if (typeof window !== 'undefined') window.addEventListener('online', onOnline);
  tick();
  return () => {
    clearInterval(id);
    if (typeof document !== 'undefined') document.removeEventListener('visibilitychange', onVis);
    if (typeof window !== 'undefined') window.removeEventListener('online', onOnline);
  };
}

// 계산한 대로 수면을 바꿈. 바꾼 게 없으면 null, 있으면 되돌리는 함수
function applySleep(babyId, { patches, adds, removes = [] }) {
  if (!patches.length && !adds.length && !removes.length) return null;
  for (const p of patches) updateRecord(p.id, p.patch);
  for (const id of removes) deleteRecord(id);
  const made = adds.map((a) => addRecord({ babyId, item: '수면', start: a.start, end: a.end }));
  return () => {
    for (const r of made) deleteRecord(r.id);
    for (const id of removes) restoreRecord(id);
    for (const p of patches) updateRecord(p.id, p.before);
  };
}

// 유축수유는 시각만 있는 기록(끝이 비어 있음): 진행 중으로 잘못 보지 않게 끝 = 시작으로 봄
const recsNow = () => store.list().map((r) => (r.item === '유축수유' && r.end === null ? { ...r, end: r.start } : r));

/** 지난 수유를 넣은 뒤: "수유 뒤 수면"이 켜져 있으면 수면을 맞춤. 바꾼 게 없으면 null, 있으면 { text: 알림에 붙일 글, undo } */
export function sleepAfterPast(babyId, item, start, end) {
  if (!autoSleepOn() || !FEEDS.includes(item) || typeof end !== 'number') return null;
  const plan = splitSleep(recsNow(), babyId, start, end, Date.now(), FEEDS);
  const undo = applySleep(babyId, plan);
  return undo && { text: plan.patches.length ? ' · 수면 나눔' : ' · 수면 시작', undo };
}

/** 저장된 수유·수면의 시간을 고친 뒤. 수면: 겹치는 수유·수면을 맞춤. 수유: 맞닿은 수면도 따라 맞춤. 아기를 바꿨으면 원래 아기는 지운 것처럼 잇고, 바꾼 아기는 지난 수유를 넣은 것처럼. 반환은 위와 같음 */
export function sleepAfterEdit(old, next) {
  if (!autoSleepOn()) return null;
  if (old.item === '수면' && old.babyId === next.babyId) {
    const plan = fitSleep(recsNow(), old, next, Date.now(), FEEDS);
    const undo = applySleep(old.babyId, plan);
    return undo && { text: plan.split ? ' · 수유 시간은 뺌' : plan.fed ? ' · 수유도 맞춤' : ' · 앞뒤 수면도 맞춤', undo };
  }
  if (!FEEDS.includes(old.item)) return null;
  if (old.babyId !== next.babyId) {
    const a = applySleep(old.babyId, joinSleep(recsNow(), old, FEEDS));
    const b = sleepAfterPast(next.babyId, next.item, next.start, next.end);
    return a || b ? { text: ' · 수면도 맞춤', undo: () => { b?.undo(); a?.(); } } : null;
  }
  const undo = applySleep(old.babyId, moveSleep(recsNow(), old, next, Date.now(), FEEDS));
  return undo && { text: ' · 수면도 맞춤', undo };
}

/** 수유를 지운 뒤: 끊겼던 앞뒤 수면을 다시 이음. 시리가 시작한 수면을 바로 지우면 끝났던 수유를 다시 진행 중으로. 반환은 위와 같음 */
export function sleepAfterDelete(rec) {
  if (rec.item === '수면') {
    const plan = reopenFeed(recsNow(), rec, Date.now(), FEEDS);
    const back = applySleep(rec.babyId, plan);
    return back && { text: ` · ${store.state.records.get(plan.patches[0].id).item} 다시 진행 중`, undo: back };
  }
  if (!autoSleepOn() || !FEEDS.includes(rec.item)) return null;
  const undo = applySleep(rec.babyId, joinSleep(recsNow(), rec, FEEDS));
  return undo && { text: ' · 수면도 맞춤', undo };
}
