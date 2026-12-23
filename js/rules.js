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
