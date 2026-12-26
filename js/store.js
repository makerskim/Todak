// 휴대폰 안의 기록 사본. 화면은 메모리의 state를 바로(동기로) 읽는다.
// 저장: 기록은 IndexedDB(records-db.js, 바뀐 것만 뒤에서), 나머지(아기·가족·설정·나·받은 시각·held)는 localStorage(bl.state).
// IndexedDB가 없거나 열리지 않으면 예전처럼 기록도 bl.state에 둔다. 저장이 실패하면 onSaveError로 알림(화면이 "저장 공간 부족").
import { openRecordDb } from './records-db.js';

const KEY = 'bl.state';
const listeners = new Set();
const ls = () => (typeof localStorage !== 'undefined' ? localStorage : null);

const fresh = () => ({ records: new Map(), babies: [], family: [], settings: {}, me: null, since: 0, status: 'ok', held: new Map() });
export const state = fresh();

function notify() { for (const fn of [...listeners]) fn(state); }

// 받아온 설정을 넣기 전에 거치는 함수들: 아직 못 보낸 설정(버튼 순서, 할 일 체크)이 받아온 옛 값에 덮이지 않게
const settingsFilters = [];
export function addSettingsFilter(fn) { settingsFilters.push(fn); }
const settingsFilter = (s) => settingsFilters.reduce((v, fn) => fn(v), s);

// 기록 저장소: undefined = 아직 안 정함, null = 없음(bl.state에 같이 저장)
let backend;
const db = () => { if (backend === undefined) backend = openRecordDb(); return backend; };
/** 시험용: 기록 저장소 바꾸기({getAll, write, clear} 또는 null) */
export function setRecordBackend(b) { backend = b; }

let onSaveError = null;
/** 저장 실패(저장 공간 부족 등)를 알릴 함수 */
export function setOnSaveError(fn) { onSaveError = typeof fn === 'function' ? fn : null; }
export function saveFailed(e) { if (onSaveError) onSaveError(e); }

const dirty = new Set();   // 아직 저장소에 안 쓴 기록 id(지워진 것도)
const touched = new Set(); // 저장소를 읽는 동안 바뀐 id: 읽어 온 옛 것으로 덮지 않음
let reading = false;
let lost = false;          // 기록 저장이 실패함: 다음 시작 때 전부 다시 받도록 받은 시각을 0으로 저장
let gen = 0;
let safeSince = 0;         // 기록까지 다 저장된 받은 시각: 기록을 쓰기 전에 앱이 꺼져도 그 뒤 것을 다시 받게 이것만 저장
let loading = Promise.resolve();
let writing = null;
let shrink = false;        // 예전 사본을 옮기는 중: 다 쓰면 bl.state에서 기록을 뺌

const fromServer = new Set(); // 지금 사본이 서버가 찍은 것(받아오기·보내기 답)인 id: 이것끼리만 바뀐시각을 견줌(휴대폰 시계와 섞지 않게)

function mark(id) { dirty.add(id); if (reading) touched.add(id); }

/** 작은 것(bl.state) 저장. 실패하면 false. 기록 저장소가 없으면 기록도 같이. */
export function save() {
  const s = ls();
  if (!s) return true;
  const { records, babies, family, settings, me, since, held } = state;
  const meta = { babies, family, settings, me, since: lost ? 0 : (backend && (dirty.size || writing) ? Math.min(safeSince, since) : (safeSince = since)), held: [...held.values()] };
  if (!db()) meta.records = [...records.values()];
  try {
    s.setItem(KEY, JSON.stringify(meta));
    return true;
  } catch (e) {
    saveFailed(e);
    return false;
  }
}

/** 자리 만들기(보낼 목록이 저장 못 될 때): 기록을 bl.state에 두는 경우 빼고 받은 시각 0으로(다음에 전부 다시 받음) */
export function makeRoom() {
  const s = ls();
  if (!s || db()) return false;
  const { babies, family, settings, me, held } = state;
  try {
    s.setItem(KEY, JSON.stringify({ babies, family, settings, me, since: 0, held: [...held.values()] }));
    lost = true;
    return true;
  } catch (e) { return false; }
}

function writeRecords() {
  const b = db();
  if (!b || !dirty.size || writing) return;
  writing = (async () => {
    await null; // 같은 순간의 여러 변경을 한 번에
    while (dirty.size) {
      const ids = [...dirty];
      dirty.clear();
      const puts = [], dels = [];
      for (const id of ids) { const r = state.records.get(id); if (r) puts.push(r); else dels.push(id); }
      try {
        await b.write(puts, dels);
      } catch (e) {
        if (!lost) { lost = true; save(); }
        saveFailed(e);
      }
    }
    if (shrink) { shrink = false; if (!lost) save(); }
  })().finally(() => { writing = null; if (dirty.size) writeRecords(); else if (safeSince !== state.since) save(); });
}

/** 시험용: 기록 저장이 끝날 때까지 */
export async function settled() {
  await loading;
  while (writing) await writing;
}

// 사본이 바뀌었음을 저장하고 알림(보낼 목록이 걸린 기록을 풀었을 때 outbox도 부름)
export function changed() { save(); writeRecords(); notify(); }

/** 저장된 사본 지우기(다른 사람으로 로그인·나가기) */
export function clearSaved() {
  const s = ls();
  if (s) { try { s.removeItem(KEY); } catch { /* 없음 */ } }
  dirty.clear(); touched.clear(); fromServer.clear(); lost = false; shrink = false; gen++; reading = false;
  const b = db();
  if (b) b.clear().catch(() => {});
}

/** 저장된 사본 읽기. bl.state는 바로, IndexedDB의 기록은 뒤에서 읽어 채운 뒤 알림(ready()로 기다릴 수 있음). */
export function load() {
  const s = ls();
  let raw = null;
  try { raw = s && s.getItem(KEY); } catch { raw = null; }
  let legacy = null;
  if (raw) {
    try {
      const d = JSON.parse(raw);
      if (Array.isArray(d.records)) legacy = d.records;
      if (legacy || !db()) state.records = new Map((legacy || []).map((r) => [r.id, numValue(r)])); // 저장소를 쓰면 메모리의 기록은 그대로 두고 아래에서 채움
      state.babies = d.babies || []; state.family = d.family || [];
      state.settings = d.settings || {}; state.me = d.me || null; state.since = safeSince = d.since || 0;
      state.held = new Map((d.held || []).map((r) => [r.id, r]));
    } catch (e) { /* 깨진 사본은 버리고 새로 받음 */ }
  }
  const b = db();
  if (b) {
    if (legacy && legacy.length) { // 예전 사본(기록이 bl.state 안): 저장소로 옮기고 bl.state를 줄임
      for (const r of legacy) mark(r.id);
      shrink = true;
      writeRecords();
    }
    const g = ++gen;
    const hadLegacy = !!(legacy && legacy.length);
    reading = true; touched.clear();
    loading = b.getAll().then((recs) => {
      if (g !== gen) return;
      reading = false;
      for (const r of recs || []) {
        if (touched.has(r.id) || state.records.has(r.id)) continue;
        state.records.set(r.id, numValue(r));
      }
      touched.clear();
      if (!(recs || []).length && !hadLegacy && state.since) { state.since = 0; save(); } // 저장소가 비었음(지워짐): 전부 다시 받기(받아오기는 읽기가 끝난 뒤라 이 값으로 받음)
      notify();
    }, () => {
      if (g !== gen) return;
      reading = false; touched.clear();
      backend = null; // IndexedDB를 못 씀: 예전처럼 bl.state에. 빠졌을 수 있는 기록은 전부 다시 받기
      state.since = 0;
      save();
      notify();
    });
  }
  notify();
}

/** 저장소의 기록을 다 읽었을 때 */
export const ready = () => loading;
/** 저장된 기록을 다 읽었는지(읽기 전에는 화면을 그리지 않고, 받아오기·보내기도 기다림) */
export const isLoaded = () => !reading;
/** 다 읽을 때까지(그사이 load가 다시 불려도 마지막 것까지) */
export async function whenLoaded() { while (reading) await loading; }

// 메모리만 비움(저장된 것은 그대로). 시험과 재시작 흉내용.
export function reset() {
  Object.assign(state, fresh());
  gen++; reading = false; touched.clear(); fromServer.clear(); safeSince = 0;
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

// 서버 사본 넣기. 이미 가진 서버 사본이 더 새것이면(보내기 답보다 늦게 도착한 받아오기 답) 건너뜀.
function applyServer(r) {
  const mine = state.records.get(r.id);
  if (mine && fromServer.has(r.id) && (mine.updated || 0) > (r.updated || 0)) return false;
  if (r.deleted) { state.records.delete(r.id); fromServer.delete(r.id); }
  else { state.records.set(r.id, r); fromServer.add(r.id); }
  mark(r.id);
  return true;
}

/** 서버에 없는 사본 지우기(넓게 다시 받은 뒤). gone(rec)이 true인 것만 */
export function prune(gone) {
  let any = false;
  for (const r of [...state.records.values()]) if (gone(r)) { state.records.delete(r.id); fromServer.delete(r.id); mark(r.id); any = true; }
  if (any) changed();
  return any;
}

export function releaseHeld(isPending = () => false) {
  let any = false;
  for (const [id, r] of [...state.held]) {
    const mine = state.records.get(id);
    if (isPending(r) || (mine && isPending(mine))) continue;
    state.held.delete(id);
    if (!mine || (r.updated || 0) > (mine.updated || 0)) { if (applyServer(r)) any = true; }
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
// server: 서버가 돌려준 사본(보내기 답)이면 true
export function upsertLocal(rec, server = false) {
  const r = numValue(rec);
  state.records.set(r.id, r);
  if (server) fromServer.add(r.id); else fromServer.delete(r.id);
  mark(r.id);
  changed();
}
export function removeLocal(id) { fromServer.delete(id); if (state.records.delete(id)) { mark(id); changed(); } }

// 화면에 보일 기록(삭제 표시 제외)
export function list() { return [...state.records.values()].filter((r) => !r.deleted); }

export function setStatus(st) {
  if (state.status === st) return;
  state.status = st;
  notify();
}

export function subscribe(fn) { listeners.add(fn); return () => listeners.delete(fn); }
