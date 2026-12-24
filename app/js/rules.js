// 시작/종료 임시 판단(서버 gas/src/records.gs 와 같은 규칙)과 작은 검사. 순수 함수.
import { dayStart } from './time.js';

const MIN = 60e3, H = 3600e3, DAY = 24 * H;
const TIMED = ['분유', '모유', '수면'];
const AUTO_END = { '모유': '수면', '수면': '모유' };
const DUP_WINDOW_MS = 120000;
const MAX_RANGE_MS = 16 * H;

// 기록한 사람이 같은지: 시리가 붙인 "(시리)"는 떼고 견줌(서버 sameOwner_와 같음)
const owner = (by) => String(by ?? '').replace(/\(시리\)$/, '');
const isOpen = (r, babyId, item) => !r.deleted && r.babyId === babyId && r.item === item && r.end === null;

/** also: 시작할 때 함께 끝낼 항목들(예: 수유 뒤 수면이 켜져 있으면 수유 시작 → 진행 중 수면 끝) */
export function localToggle(records, { babyId, item, at, newId, by, also = [] }) {
  const same = records.find((r) => r.id === newId);
  if (same) return { rec: same, ended: [] };
  const open = records.find((r) => isOpen(r, babyId, item));
  if (open) {
    if (at <= open.start) return { rec: open, ended: [] };
    if (at - open.start < DUP_WINDOW_MS && owner(open.by) !== owner(by)) return { rec: open, ended: [] };
    return { rec: { ...open, end: at, updated: at }, ended: [] };
  }
  const already = records.find((r) => !r.deleted && r.babyId === babyId && r.item === item && r.end === at);
  if (already) return { rec: already, ended: [] };
  const ended = [];
  const others = [AUTO_END[item], ...also].filter(Boolean);
  for (const r of records) if (others.some((o) => isOpen(r, babyId, o))) ended.push({ ...r, end: Math.max(at, r.start), updated: at });
  const created = {
    id: newId, babyId, item, start: at, end: null, ml: null, poo: null, value: null, memo: '',
    by, created: at, updated: at, deleted: false,
  };
  return { created, rec: created, ended };
}

export const validRange = (start, end) => end >= start && end - start <= MAX_RANGE_MS;

// 시간 바퀴의 시:분을 baseMs 가 속한 한국 날짜에 붙인다. after 보다 앞이면 다음 날.
export function wheelToMs(baseMs, hh, mm, { after } = {}) {
  let ms = dayStart(baseMs) + hh * H + mm * MIN;
  if (after !== undefined && after !== null && ms < after) ms += DAY;
  return ms;
}

export { TIMED };

/**
 * 지난 수유(start–end)를 넣을 때 그 아기 수면을 맞추는 방법(순수 함수).
 * 수유 전부터 이어진 수면: 수유 시작에 끝내고, 남은 잠은 수유 끝부터 새 수면으로(진행 중이면 계속 진행 중).
 * 수유 중에 시작해 뒤까지 이어진 수면: 시작을 수유 끝으로. 수유 안에 다 들어간 짧은 수면은 사람이 적은 그대로 둠.
 * 이 수유가 마지막이면(뒤에 수유·수면이 없고 24시간 안) 수유 끝부터 진행 중인 수면을 시작.
 * 반환 { patches: [{id, patch, before}], adds: [{start, end}] }
 */
export function splitSleep(records, babyId, start, end, now, feeds) {
  const patches = [], adds = [];
  const mine = records.filter((r) => !r.deleted && r.babyId === babyId && (r.item === '수면' || feeds.includes(r.item)));
  if (end > start) for (const r of mine) {
    if (r.item !== '수면') continue;
    const after = r.end === null || r.end > end;
    if (r.start < start && (r.end === null || r.end > start)) {
      patches.push({ id: r.id, patch: { end: start }, before: { end: r.end } });
      if (after) adds.push({ start: end, end: r.end });
    } else if (r.start >= start && r.start < end && after) {
      patches.push({ id: r.id, patch: { start: end }, before: { start: r.start } });
    }
  }
  const last = !mine.some((r) => r.end === null || r.end > end || r.start >= end && r.start > start);
  if (last && end <= now && now - end < DAY) adds.push({ start: end, end: null });
  return { patches, adds };
}

/**
 * 저장된 수유의 시간을 고쳤을 때(old → next) 맞닿은 앞뒤 수면을 따라가게 하는 방법(순수 함수).
 * 앞뒤 수면이 다 있으면 원래 자리를 이어 붙인 뒤 새 시간에서 나눔. 한쪽만 있으면 그쪽 끝을 새 시간에 맞춤(사이에 다른 수유·수면이 있으면 안 늘림).
 * 새 시간과 겹치는 다른 수면도 나눔. 진행 중이던 수유를 고쳐서 끝냈고 마지막이면 수면 시작.
 * 반환 { patches: [{id, patch, before}], removes: [id], adds: [{start, end}] }
 */
export function moveSleep(records, old, next, now, feeds) {
  const out = { patches: [], removes: [], adds: [] };
  if (old.start === next.start && old.end === next.end || next.end !== null && (next.end < next.start || next.end > now)) return out;
  const hi = (v) => (v === null ? Infinity : v);
  const near = (a, b) => typeof a === 'number' && typeof b === 'number' && Math.abs(a - b) < MIN; // 바퀴는 분까지라 1분 안은 맞닿은 것
  const mine = records.filter((r) => !r.deleted && r.id !== old.id && r.babyId === old.babyId && (r.item === '수면' || feeds.includes(r.item))).map((r) => ({ ...r }));
  const sleeps = mine.filter((r) => r.item === '수면'), was = new Map(sleeps.map((r) => [r.id, { start: r.start, end: r.end }]));
  const A = sleeps.find((r) => near(r.end, old.start) && r.start < old.start);
  const B = old.end === null ? undefined : sleeps.find((r) => r !== A && near(r.start, old.end) && hi(r.end) > old.end);
  const clear = (from, to) => to - from < DAY && !mine.some((r) => r !== A && r !== B && r.start < to && hi(r.end) > from);
  let joined = false;
  if (A && B && next.end !== null && clear(A.end, B.start)) { A.end = B.end; B.deleted = joined = true; }
  else {
    if (A && next.start > A.end && clear(A.end, next.start)) A.end = next.start;
    if (B && next.end !== null && next.end < B.start && clear(next.end, B.start)) B.start = next.end;
  }
  const cut = splitSleep([...mine, next], next.babyId, next.start, next.end ?? next.start, old.end === null && next.end !== null ? now : -Infinity, feeds);
  if (next.end === null && A && A.end > next.start && next.start > A.start) A.end = next.start;
  for (const c of cut.patches) Object.assign(sleeps.find((r) => r.id === c.id), c.patch);
  for (const a of cut.adds) {
    if (joined && B.deleted) Object.assign(B, a, { deleted: false }); // 뒤 수면은 새로 만들지 않고 그대로 씀
    else out.adds.push(a);
  }
  for (const r of sleeps) {
    const b = was.get(r.id);
    if (r.deleted) { out.removes.push(r.id); continue; }
    const patch = {}, before = {};
    for (const k of ['start', 'end']) if (r[k] !== b[k]) { patch[k] = r[k]; before[k] = b[k]; }
    if (Object.keys(patch).length) out.patches.push({ id: r.id, patch, before });
  }
  return out;
}

/**
 * 수유를 지웠을 때 그 수유로 끊긴 수면을 다시 잇는 방법(순수 함수).
 * 앞뒤 수면이 다 맞닿아 있으면 하나로. 진행 중이던 수유는 앞 수면을 다시 진행 중으로(뒤에 다른 수유·수면이 없을 때).
 * 앞 수면 없이 이 수유 뒤에 저절로 시작돼 진행 중인 수면은 뺌. 그 밖에 한쪽만 있거나 그 자리에 다른 수유·수면이 있으면 그대로 둠.
 * 반환 모양은 moveSleep 과 같음
 */
export function joinSleep(records, feed, feeds) {
  const out = { patches: [], removes: [], adds: [] };
  const near = (a, b) => typeof a === 'number' && typeof b === 'number' && Math.abs(a - b) < MIN;
  const mine = records.filter((r) => !r.deleted && r.id !== feed.id && r.babyId === feed.babyId && (r.item === '수면' || feeds.includes(r.item)));
  const A = mine.find((r) => r.item === '수면' && near(r.end, feed.start) && r.start < feed.start);
  const B = feed.end === null ? null : mine.find((r) => r.item === '수면' && r !== A && near(r.start, feed.end) && (r.end === null || r.end > feed.end));
  if (!A) {
    if (B && B.end === null && !mine.some((r) => r !== B && (r.end === null || r.end > feed.start))) out.removes.push(B.id);
    return out;
  }
  if (feed.end !== null && !B) return out;
  const to = B ? B.start : Infinity;
  if (mine.some((r) => r !== A && r !== B && r.start < to && (r.end === null || r.end > A.end))) return out;
  out.patches.push({ id: A.id, patch: { end: B ? B.end : null }, before: { end: A.end } });
  if (B) out.removes.push(B.id);
  return out;
}
