// 보낼 목록. 휴대폰에 저장(bl.outbox)해 두고 인터넷이 되면 순서대로 보냄.
import { call, ApiError, NetworkError } from './api.js';
import * as store from './store.js';

const KEY = 'bl.outbox', SLOT = 'bl.op.';
const BATCH = 20;
const AUTO_END = { '모유': '수면', '수면': '모유' };
const ls = () => (typeof localStorage !== 'undefined' ? localStorage : null);
const uuid = () => globalThis.crypto.randomUUID();

let queue = [], lastQ = 0;
const slots = new Map(); // 제 칸에 저장해 둔 것: 동작 번호 → 저장한 글
let running = null;
let again = false;
let failures = 0;
let timer = null;
let onNeedPull = null;
let onDropped = null;
let beforeSend = null;
let held = null;

// 목록 전체는 bl.outbox에, 하나하나는 제 칸(bl.op.번호)에도 저장. 두 창을 함께 켜면 bl.outbox는 나중에 쓴 창의 것만 남으므로,
// 켤 때 제 칸에만 있는 것을 다시 넣음. 칸이 있던 것(k)인데 칸이 없으면 다른 창이 이미 보낸 것이라 버림.
const read = (s, key) => { try { return JSON.parse((s && s.getItem(key)) || 'null'); } catch { return null; } };

function write(s) {
  for (const op of queue) {
    const text = JSON.stringify(op);
    if (slots.get(op.opId) === text) continue;
    try { s.setItem(SLOT + op.opId, JSON.stringify({ ...op, k: 1 })); op.k = 1; slots.set(op.opId, JSON.stringify(op)); } catch { /* 자리가 없으면 목록에만 */ }
  }
  const ids = new Set(queue.map((op) => op.opId));
  s.setItem(KEY, JSON.stringify(queue));
  for (const id of [...slots.keys()]) if (!ids.has(id)) { s.removeItem(SLOT + id); slots.delete(id); }
}

// 저장. 자리가 없으면 사본 쪽 자리를 비우고 한 번 더. 그래도 안 되면 알림(목록은 메모리에 있어 이번엔 보냄).
function persist() {
  const s = ls();
  if (!s) return true;
  try { write(s); return true; } catch (e) {
    if (store.makeRoom()) { try { write(s); return true; } catch { /* 아래 */ } }
    store.saveFailed(e);
    return false;
  }
}

const savedSlots = (s) => { const out = []; for (let i = 0; s && i < (s.length || 0); i++) { const k = s.key(i); if (k && k.startsWith(SLOT)) out.push(k); } return out; };

export function load() {
  const s = ls(), list = read(s, KEY), keys = savedSlots(s);
  queue = (Array.isArray(list) ? list : []).filter((op) => op && op.opId && (!op.k || read(s, SLOT + op.opId)));
  const known = new Set(queue.map((op) => op.opId));
  for (const k of keys) { const op = read(s, k); if (op && op.opId && !known.has(op.opId)) queue.push(op); }
  queue.sort((x, y) => (x.q || 0) - (y.q || 0)); // 누른 차례대로
  slots.clear();
  for (const op of queue) if (op.k) slots.set(op.opId, JSON.stringify(op));
}
/** 저장된 보낼 목록 지우기(나가기) */
export function clearSaved() {
  const s = ls();
  if (s) for (const k of [KEY, ...savedSlots(s)]) s.removeItem(k);
}
export function reset() {
  queue = []; slots.clear(); running = null; again = false; failures = 0;
  if (timer) clearTimeout(timer);
  timer = null;
}
export const size = () => queue.length;
export const peek = () => queue.slice();
export function setOnNeedPull(fn) { onNeedPull = fn; }
/** 권한이 내려가 보낼 목록을 버렸을 때 부를 함수(n개) */
export function setOnDropped(fn) { onDropped = fn; }
/** 기록보다 먼저 보낼 것(새 버튼 목록): 다 보냈으면 true. 못 보냈으면 기록도 조금 뒤 다시(새 버튼 기록이 bad_item으로 지워지지 않게) */
export function setBeforeSend(fn) { beforeSend = fn; }
/** 아직 못 보낸 버튼 목록이 있는지: 있으면 bad_item 거절도 되돌리지 않고 다시 보냄 */
export function setHeld(fn) { held = fn; }

// undo = { remove: [id], restore: [rec] }: 서버가 거절하면 사본을 이 모양으로 되돌림(op와 함께 저장).
export function enqueue(op, undo) {
  const full = { ...op, opId: uuid(), q: (lastQ = Math.max(Date.now(), lastQ + 0.001)) };
  if (undo) full.undo = undo;
  queue.push(full);
  persist();
  return full;
}

// 이 기록이 아직 못 보낸 op에 걸려 있는지(받아온 값으로 덮지 않기 위해)
export function touches(rec) {
  return queue.some((op) => {
    if (op.t === 'toggle') {
      if (op.newId === rec.id || (op.undo?.restore || []).some((r) => r.id === rec.id)) return true; // 만든 것과, 함께 끝낸 것
      return rec.end === null && !rec.deleted && op.babyId === rec.babyId && (op.item === rec.item || AUTO_END[op.item] === rec.item);
    }
    if (op.t === 'add') return op.rec.id === rec.id;
    return op.id === rec.id;
  });
}

// 내 임시 기록(from)이 서버에서 남의 기록(to)과 합쳐짐: 뒤의 op가 to를 가리키게.
// 단, 내 임시 기록을 지우기·되살리기([취소] 등)는 버림 — 남이 시작한 기록을 지우지 않게.
function remap(from, to) {
  queue = queue.filter((op) => !((op.t === 'delete' || op.t === 'restore') && op.id === from));
  for (const op of queue) {
    if (op.undo) {
      op.undo = { remove: (op.undo.remove || []).map((i) => (i === from ? to : i)), restore: (op.undo.restore || []).map((r) => (r.id === from ? { ...r, id: to } : r)) };
    }
    if (op.t === 'add' && op.rec.id === from) op.rec = { ...op.rec, id: to };
    else if (op.t !== 'toggle' && op.t !== 'add' && op.id === from) op.id = to;
  }
}

export const nextDelay = () => Math.min(60000, 2000 * 2 ** Math.max(0, failures - 1));
export const retryPending = () => timer !== null;

function scheduleRetry() {
  if (timer) clearTimeout(timer);
  timer = setTimeout(() => { timer = null; flush().catch(() => {}); }, nextDelay());
  if (timer && typeof timer.unref === 'function') timer.unref();
}

function applyResult(op, res) {
  for (const e of res.ended || []) store.upsertLocal(e, true);
  if (res.rec) {
    if (op.t === 'toggle' && res.rec.id !== op.newId) {
      store.removeLocal(op.newId);
      remap(op.newId, res.rec.id);
    } else if (op.t === 'add' && res.rec.id !== op.rec.id) { // 다른 기기가 먼저 시작한 같은 항목에 합쳐짐
      store.removeLocal(op.rec.id);
      remap(op.rec.id, res.rec.id);
    }
    store.upsertLocal(res.rec, true);
  }
}

// 묶음은 최대 max개. 뒤의 op가 가리키는 임시 번호의 toggle이 있으면 거기서 끊어, 답을 받아 번호를 바로잡은 뒤 보냄.
function cutBatch(max) {
  const batch = queue.slice(0, max);
  for (let i = 0; i < batch.length; i++) {
    const op = batch[i];
    if (op.t !== 'toggle') continue;
    const used = queue.slice(i + 1).some((o) => (o.t === 'add' ? o.rec.id === op.newId : o.t !== 'toggle' && o.id === op.newId));
    if (used) return batch.slice(0, i + 1);
  }
  return batch;
}

const refs = (op, ids) => (op.t === 'add' ? ids.includes(op.rec.id) : op.t !== 'toggle' && ids.includes(op.id));

// 거절된 op: 사본을 되돌리고, 없어진 임시 기록을 가리키는 뒤의 op는 함께 버림
function undoOp(op) {
  const u = op.undo || {};
  for (const id of u.remove || []) store.removeLocal(id);
  for (const r of u.restore || []) store.upsertLocal(r);
  if ((u.remove || []).length) queue = queue.filter((o) => o === op || !refs(o, u.remove));
}

// 못 보내는 것을 모두 되돌려 버림(사본을 보내기 전 모양으로)
function dropAll() {
  const dropped = queue.length;
  for (const op of queue.slice().reverse()) {
    const u = op.undo || {};
    for (const id of u.remove || []) store.removeLocal(id);
    for (const r of u.restore || []) store.upsertLocal(r);
  }
  queue = [];
  persist();
  if (dropped && onDropped) onDropped(dropped);
}

async function run(max) {
  let needPull = false;
  await store.whenLoaded(); // 답을 사본에 넣기 전에 저장된 기록부터 다 읽음
  if (queue.length && beforeSend) {
    let ok = false;
    try { ok = await beforeSend(); } catch (e) { ok = false; }
    if (!ok) { failures++; scheduleRetry(); return; }
  }
  while (queue.length) {
    const batch = cutBatch(max);
    let out;
    try {
      out = await call('ops', { ops: batch });
    } catch (e) {
      if (e instanceof ApiError && e.err === 'bad_key') { // 내보내졌거나 열쇠가 틀림 → 로그인 화면(main.js)
        store.setStatus('auth');
        return;
      }
      if (e instanceof ApiError && e.err === 'forbidden') { // 권한이 보기로 내려감: 로그아웃하지 않고 못 보낸 것을 되돌린 뒤 받아와 권한을 새로 고침
        dropAll();
        needPull = true;
        break;
      }
      failures++;
      scheduleRetry();
      return;
    }
    failures = 0;
    if (store.state.status === 'auth' || store.state.status === 'offline') store.setStatus('ok');
    const byId = new Map((out.results || []).map((r) => [r.opId, r]));
    const done = new Set();
    let retry = false;
    for (const op of batch) {
      const res = byId.get(op.opId);
      if (!res) { retry = true; continue; } // 답이 없으면 목록에 남겨 다시 보냄
      if (!res.ok && res.err === 'server') { retry = true; continue; } // 일시 오류는 다시 보냄
      if (!res.ok && res.err === 'bad_item' && held && held()) { retry = true; continue; } // 새 버튼이 아직 서버에 없음: 버튼 목록을 보낸 뒤 다시
      done.add(op.opId);
      if (res.ok) applyResult(op, res);
      else { undoOp(op); needPull = true; } // 서버가 거절: 되돌리고 버린 뒤 받아와 바로잡음
    }
    queue = queue.filter((op) => !done.has(op.opId));
    persist();
    if (store.releaseHeld(touches)) store.changed();
    if (retry || !done.size) { failures++; scheduleRetry(); return; }
  }
  if (needPull && onNeedPull) Promise.resolve(onNeedPull()).catch(() => {});
}

// 한 번에 하나만 보냄. 보내는 중에 또 부르면 끝난 뒤 한 번 더.
export function flush({ max = BATCH } = {}) {
  if (timer) { clearTimeout(timer); timer = null; }
  if (running) { again = true; return running; }
  running = (async () => {
    try {
      do { again = false; await run(max); } while (again && queue.length && store.state.status !== 'auth');
    } finally { running = null; }
  })();
  return running;
}

// 화면 동작이 부르는 가벼운 보내기(로그인 필요 상태에선 건너뜀)
export function kick() {
  if (store.state.status === 'auth') return Promise.resolve();
  return flush().catch(() => {});
}
