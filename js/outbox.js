// 보낼 목록. 휴대폰에 저장(bl.outbox)해 두고 인터넷이 되면 순서대로 보냄.
import { call, ApiError, NetworkError } from './api.js';
import * as store from './store.js';

const KEY = 'bl.outbox';
const BATCH = 20;
const AUTO_END = { '모유': '수면', '수면': '모유' };
const ls = () => (typeof localStorage !== 'undefined' ? localStorage : null);
const uuid = () => globalThis.crypto.randomUUID();

let queue = [];
let running = null;
let again = false;
let failures = 0;
let timer = null;
let onNeedPull = null;
let afterApply = null;

function persist() { const s = ls(); if (s) s.setItem(KEY, JSON.stringify(queue)); }

export function load() {
  const s = ls();
  try { queue = JSON.parse((s && s.getItem(KEY)) || '[]'); } catch (e) { queue = []; }
}
export function reset() {
  queue = []; running = null; again = false; failures = 0;
  if (timer) clearTimeout(timer);
  timer = null;
}
export const size = () => queue.length;
export const peek = () => queue.slice();
export function setOnNeedPull(fn) { onNeedPull = fn; }
export function setAfterApply(fn) { afterApply = fn; }

export function enqueue(op) {
  const full = { ...op, opId: uuid() };
  queue.push(full);
  persist();
  return full;
}

// 이 기록이 아직 못 보낸 op에 걸려 있는지(받아온 값으로 덮지 않기 위해)
export function touches(rec) {
  return queue.some((op) => {
    if (op.t === 'toggle') return op.newId === rec.id || (op.babyId === rec.babyId && (op.item === rec.item || AUTO_END[op.item] === rec.item));
    if (op.t === 'add') return op.rec.id === rec.id;
    return op.id === rec.id;
  });
}

function remap(from, to) {
  for (const op of queue) {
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
  for (const e of res.ended || []) store.upsertLocal(e);
  if (res.rec) {
    if (op.t === 'toggle' && res.rec.id !== op.newId) {
      store.removeLocal(op.newId);
      remap(op.newId, res.rec.id);
    }
    store.upsertLocal(res.rec);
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

async function run(max) {
  let needPull = false;
  while (queue.length) {
    const batch = cutBatch(max);
    let out;
    try {
      out = await call('ops', { ops: batch });
    } catch (e) {
      if (e instanceof ApiError && (e.err === 'bad_key' || e.err === 'forbidden')) {
        store.setStatus('auth');
        return;
      }
      failures++;
      scheduleRetry();
      return;
    }
    failures = 0;
    if (store.state.status === 'auth' || store.state.status === 'offline') store.setStatus('ok');
    const byId = new Map((out.results || []).map((r) => [r.opId, r]));
    const done = new Set();
    for (const op of batch) {
      const res = byId.get(op.opId);
      if (!res) continue; // 답이 없으면 목록에 남겨 다시 보냄
      done.add(op.opId);
      if (res.ok) applyResult(op, res);
      else needPull = true; // 서버가 거절: 버리고 받아와 사본을 바로잡음
    }
    queue = queue.filter((op) => !done.has(op.opId));
    persist();
    if (afterApply) afterApply();
    if (!done.size) { failures++; scheduleRetry(); return; }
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
