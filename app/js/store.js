// 휴대폰 안의 기록 사본. 바뀔 때마다 localStorage(bl.state)에 저장하고 구독자에게 알림.
const KEY = 'bl.state';
const listeners = new Set();
const ls = () => (typeof localStorage !== 'undefined' ? localStorage : null);

const fresh = () => ({ records: new Map(), babies: [], family: [], settings: {}, me: null, since: 0, status: 'ok' });
export const state = fresh();

function notify() { for (const fn of [...listeners]) fn(state); }

export function save() {
  const s = ls();
  if (!s) return;
  const { records, babies, family, settings, me, since } = state;
  s.setItem(KEY, JSON.stringify({ records: [...records.values()], babies, family, settings, me, since }));
}

function changed() { save(); notify(); }

export function load() {
  const s = ls();
  const raw = s && s.getItem(KEY);
  if (!raw) return;
  try {
    const d = JSON.parse(raw);
    state.records = new Map((d.records || []).map((r) => [r.id, r]));
    state.babies = d.babies || []; state.family = d.family || [];
    state.settings = d.settings || {}; state.me = d.me || null; state.since = d.since || 0;
  } catch (e) { /* 깨진 사본은 버리고 새로 받음 */ }
  notify();
}

// 메모리만 비움(저장된 것은 그대로). 시험과 재시작 흉내용.
export function reset() {
  Object.assign(state, fresh());
}

// 받아온 것 합치기. 보낼 목록에 걸린 기록은 덮지 않음(isPending(rec)).
export function merge(res, isPending = () => false) {
  for (const r of res.records || []) {
    const mine = state.records.get(r.id);
    if (isPending(r) || (mine && isPending(mine))) continue;
    if (r.deleted) state.records.delete(r.id);
    else state.records.set(r.id, r);
  }
  if (res.babies) state.babies = res.babies;
  if (res.family) state.family = res.family;
  if (res.settings) state.settings = res.settings;
  if (res.me !== undefined) state.me = res.me;
  if (typeof res.now === 'number') state.since = res.now;
  changed();
}

// 내가 바꾼 기록(또는 서버가 돌려준 기록)을 바로 반영. 삭제 표시된 것도 남겨 [되돌리기]가 가능.
export function upsertLocal(rec) { state.records.set(rec.id, rec); changed(); }
export function removeLocal(id) { if (state.records.delete(id)) changed(); }

// 화면에 보일 기록(삭제 표시 제외)
export function list() { return [...state.records.values()].filter((r) => !r.deleted); }

export function setStatus(st) {
  if (state.status === st) return;
  state.status = st;
  notify();
}

export function subscribe(fn) { listeners.add(fn); return () => listeners.delete(fn); }
