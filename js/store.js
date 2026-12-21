// 휴대폰 안의 기록 사본. 바뀔 때마다 localStorage(bl.state)에 저장하고 구독자에게 알림.
const KEY = 'bl.state';
const listeners = new Set();
const ls = () => (typeof localStorage !== 'undefined' ? localStorage : null);

const fresh = () => ({ records: new Map(), babies: [], family: [], settings: {}, me: null, since: 0, status: 'ok', held: new Map() });
export const state = fresh();

function notify() { for (const fn of [...listeners]) fn(state); }

// 받아온 설정을 넣기 전에 거치는 함수: 아직 못 보낸 설정(버튼 순서 등)이 받아온 옛 값에 덮이지 않게
let settingsFilter = (s) => s;
export function setSettingsFilter(fn) { settingsFilter = typeof fn === 'function' ? fn : (s) => s; }

export function save() {
  const s = ls();
  if (!s) return;
  const { records, babies, family, settings, me, since, held } = state;
  s.setItem(KEY, JSON.stringify({ records: [...records.values()], babies, family, settings, me, since, held: [...held.values()] }));
}

// 사본이 바뀌었음을 저장하고 알림(보낼 목록이 걸린 기록을 풀었을 때 outbox도 부름)
export function changed() { save(); notify(); }

export function load() {
  const s = ls();
  const raw = s && s.getItem(KEY);
  if (!raw) return;
  try {
    const d = JSON.parse(raw);
    state.records = new Map((d.records || []).map((r) => [r.id, numValue(r)]));
    state.babies = d.babies || []; state.family = d.family || [];
    state.settings = d.settings || {}; state.me = d.me || null; state.since = d.since || 0;
    state.held = new Map((d.held || []).map((r) => [r.id, r]));
  } catch (e) { /* 깨진 사본은 버리고 새로 받음 */ }
  notify();
}

// 메모리만 비움(저장된 것은 그대로). 시험과 재시작 흉내용.
export function reset() {
  Object.assign(state, fresh());
}

// 받아온 것 합치기. 보낼 목록에 걸린 기록은 덮지 않음(isPending(rec)).
// 건너뛴 서버 기록은 held에 두었다가, 걸린 op가 없어지면 releaseHeld가 다시 적용(받아오기 기준 시각이 지나가도 잃지 않게).
// 시트의 값 칸은 글자 칸(약 이름 대비)이라 숫자가 글자로 돌아옴 → 숫자로, 비었거나 숫자가 아니면 null (R24)
export function numValue(r) {
  if (!r || typeof r.value === 'number' || r.value === null || r.value === undefined) return r;
  const t = String(r.value).trim();
  const n = t === '' ? NaN : Number(t);
  return { ...r, value: Number.isFinite(n) ? n : null };
}

function applyServer(r) {
  if (r.deleted) state.records.delete(r.id);
  else state.records.set(r.id, r);
}

export function releaseHeld(isPending = () => false) {
  let any = false;
  for (const [id, r] of [...state.held]) {
    const mine = state.records.get(id);
    if (isPending(r) || (mine && isPending(mine))) continue;
    state.held.delete(id);
    if (!mine || (r.updated || 0) > (mine.updated || 0)) { applyServer(r); any = true; }
  }
  return any;
}

export function merge(res, isPending = () => false) {
  for (const raw of res.records || []) {
    const r = numValue(raw);
    const mine = state.records.get(r.id);
    if (isPending(r) || (mine && isPending(mine))) { state.held.set(r.id, r); continue; }
    state.held.delete(r.id);
    applyServer(r);
  }
  releaseHeld(isPending);
  if (res.babies) state.babies = res.babies;
  if (res.family) state.family = res.family;
  if (res.settings) state.settings = settingsFilter(res.settings);
  if (res.me !== undefined) state.me = res.me;
  if (typeof res.now === 'number') state.since = res.now;
  changed();
}

// 내가 바꾼 기록(또는 서버가 돌려준 기록)을 바로 반영. 삭제 표시된 것도 남겨 [되돌리기]가 가능.
export function upsertLocal(rec) { const r = numValue(rec); state.records.set(r.id, r); changed(); }
export function removeLocal(id) { if (state.records.delete(id)) changed(); }

// 화면에 보일 기록(삭제 표시 제외)
export function list() { return [...state.records.values()].filter((r) => !r.deleted); }

export function setStatus(st) {
  if (state.status === st) return;
  state.status = st;
  notify();
}

export function subscribe(fn) { listeners.add(fn); return () => listeners.delete(fn); }
