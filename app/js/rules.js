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

/**
 * 저장하려는 기록과 같은 때에 이미 있는 기록(같은 아기의 수유끼리, 수면끼리, 수유 안에 다 든 수면). 1분 넘게 겹치거나 같은 분에 시작했을 때. 없으면 null.
 * fits: 수면을 고칠 때처럼 걸친 수면은 저절로 맞춰지면, 다른 수면이 통째로 덮은 때만
 */
export function clash(records, next, feeds, fits = false) {
  const group = (i) => (feeds.includes(i) ? 'feed' : i === '수면' ? 'sleep' : null);
  const g = group(next.item), hi = (r) => r.end ?? (TIMED.includes(r.item) ? Infinity : r.start);
  if (!g) return null;
  const over = (r) => Math.min(hi(r), hi(next)) - Math.max(r.start, next.start) >= MIN;
  const inside = (z, f) => z.start >= f.start && hi(z) <= hi(f); // 수유 안에 다 든 수면은 저절로 맞출 수 없음
  return records.filter((r) => !r.deleted && r.id !== next.id && r.babyId === next.babyId && group(r.item)
    && (group(r.item) === g ? fits && g === 'sleep' ? over(r) && inside(next, r) : over(r) || Math.abs(r.start - next.start) < MIN : over(r) && (g === 'sleep' ? inside(next, r) : inside(r, next))))
    .sort((a, b) => a.start - b.start)[0] || null;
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
    const after = r.end === null || r.end - end >= MIN; // 1분이 안 되는 자투리 잠은 남기지 않음
    if (start - r.start < MIN && r.start < start && after) {
      patches.push({ id: r.id, patch: { start: end }, before: { start: r.start } });
    } else if (r.start < start && (r.end === null || r.end > start)) {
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
 * 새 시간과 겹치는 다른 수면도 나눔. 끝을 새로 정했고 뒤에 수유·수면이 없는 마지막 수유면 그 끝부터 수면 시작.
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
  const fresh = next.end !== null && old.end !== next.end && !B; // 끝을 새로 정했고 뒤 수면이 없음
  const cut = splitSleep([...mine, next], next.babyId, next.start, next.end ?? next.start, fresh ? now : -Infinity, feeds);
  if (next.end === null) for (const r of sleeps) if (r.start < next.start && hi(r.end) > next.start) r.end = next.start; // 진행 중인 수유의 시작에 걸친 수면은 거기서 끝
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

/**
 * 시리가 진행 중이던 수유를 끝내며 시작한 수면을 바로(10분 안) 지움 = 시리 입력을 무름: 그 수유를 다시 진행 중으로(순수 함수).
 * 수유와 수면이 같은 순간에 끝나고 시작했을 때만. 시리가 새로 적은 수유(만든 때 = 끝)나 그 사이 다른 수유·수면이 있으면 그대로.
 * 반환 모양은 moveSleep 과 같음. 양도 시리가 적은 것이라 비움.
 */
export function reopenFeed(records, sleep, now, feeds) {
  const out = { patches: [], removes: [], adds: [] };
  if (sleep.item !== '수면' || sleep.end !== null || !/\(시리\)$/.test(sleep.by || '') || now - sleep.start > 10 * MIN) return out;
  const mine = records.filter((r) => !r.deleted && r.id !== sleep.id && r.babyId === sleep.babyId && (r.item === '수면' || feeds.includes(r.item)));
  const feed = mine.find((r) => feeds.includes(r.item) && r.end === sleep.start && r.start < r.end && r.created !== r.end);
  if (!feed || mine.some((r) => r !== feed && (r.end === null || r.end > feed.end || r.start >= feed.end))) return out;
  out.patches.push({ id: feed.id, patch: { end: null, ml: null }, before: { end: feed.end, ml: feed.ml ?? null } });
  return out;
}

/**
 * 수면의 시간을 직접 고쳤을 때(old → next) 겹치는 수유·다른 수면을 맞추는 방법(순수 함수).
 * 끝이 걸친 수유는 수면에 맞춰 물러남, 수면 안에 다 들어간 수유는 그대로 두고 수면을 나눔.
 * 줄인 쪽은 깨어 있던 시간으로 보고 다른 기록을 안 건드림(원래 겹쳐 있던 수유도 그대로). 1분 안의 겹침은 맞닿은 것으로 봄.
 * 반환 { patches, removes, adds, split(수유를 빼고 나눴는지), fed(수유를 고쳤는지) }
 */
export function fitSleep(records, old, next, now, feeds) {
  const out = { patches: [], removes: [], adds: [], split: false, fed: false };
  const hi = (v) => (v === null ? Infinity : v), lo = (v) => (v === Infinity ? null : v);
  const s = next.start, e = hi(next.end);
  if (old.start === s && old.end === next.end || e <= s || next.end !== null && e > now) return out;
  const held = (t) => t >= old.start && t <= hi(old.end); // 원래 수면 안의 시각 = 줄인 쪽
  if (held(s) && held(e)) return out; // 줄이기만 함
  const near = records.filter((r) => !r.deleted && r.id !== next.id && r.babyId === next.babyId && Math.min(e, hi(r.end)) - Math.max(s, r.start) >= MIN);
  const patch = (r, p) => out.patches.push({ id: r.id, patch: p, before: Object.fromEntries(Object.keys(p).map((k) => [k, r[k]])) });
  // 1) 수유: 걸친 것은 물러나고, 안에 든 것은 수면에서 뺌
  let pieces = [[s, e]];
  for (const f of near.filter((r) => feeds.includes(r.item)).sort((a, b) => a.start - b.start)) {
    const fe = hi(f.end);
    if (f.start < s && fe > e) continue; // 수유 안에 든 수면: 사람이 적은 그대로
    if (f.start < s) { if (!held(s)) { patch(f, { end: s }); out.fed = true; } }
    else if (fe > e) { if (!held(e)) { patch(f, { start: e }); out.fed = true; } }
    else { pieces = pieces.flatMap(([a, b]) => (f.start < b && fe > a ? [[a, f.start], [fe, b]].filter(([x, y]) => y - x >= MIN) : [[a, b]])); out.split = true; }
  }
  // 2) 다른 수면: 이미 덮고 있으면 그 조각은 버리고, 조각 안에 든 것은 조각으로 합치고, 걸친 것은 물러남
  const sleeps = near.filter((r) => r.item === '수면');
  const kept = pieces.filter(([a, b]) => !sleeps.some((r) => r.start <= a && hi(r.end) >= b));
  if (!kept.length) { // 모두 덮여 있음: 나눈 게 아니면 그대로, 나눴으면 고친 기록은 필요 없음
    if (out.split) out.removes.push(next.id);
    return out;
  }
  const mine = kept.find(([a, b]) => a < hi(old.end) && b > old.start) || kept[0];
  const done = new Set();
  for (const p of kept) {
    let [a, b] = p, used = p === mine;
    for (const r of sleeps) {
      if (done.has(r.id) || Math.min(b, hi(r.end)) - Math.max(a, r.start) < MIN) continue;
      done.add(r.id);
      if (r.start >= a && hi(r.end) <= b) {
        if (used) out.removes.push(r.id);
        else { patch(r, { start: a, end: lo(b) }); used = true; }
      } else if (r.start < a) patch(r, { end: a });
      else patch(r, { start: b });
    }
    if (!used) out.adds.push({ start: a, end: lo(b) });
  }
  const p = {};
  if (mine[0] !== s) p.start = mine[0];
  if (mine[1] !== e) p.end = lo(mine[1]);
  if (Object.keys(p).length) patch(next, p);
  return out;
}
