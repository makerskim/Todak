// 시작/종료 임시 판단(서버 gas/src/records.gs 와 같은 규칙)과 작은 검사. 순수 함수.
import { dayStart } from './time.js';

const MIN = 60e3, H = 3600e3, DAY = 24 * H;
const TIMED = ['분유', '모유', '수면'];
const AUTO_END = { '모유': '수면', '수면': '모유' };
const DUP_WINDOW_MS = 120000;
const OVERDUE_MIN = { '분유': 60, '모유': 60, '수면': 480 };
const MAX_RANGE_MS = 16 * H;

const isOpen = (r, babyId, item) => !r.deleted && r.babyId === babyId && r.item === item && r.end === null;

export function localToggle(records, { babyId, item, at, newId, by }) {
  const same = records.find((r) => r.id === newId);
  if (same) return { rec: same, ended: [] };
  const open = records.find((r) => isOpen(r, babyId, item));
  if (open) {
    if (at <= open.start) return { rec: open, ended: [] };
    if (at - open.start < DUP_WINDOW_MS && open.by !== by) return { rec: open, ended: [] };
    return { rec: { ...open, end: at, updated: at }, ended: [] };
  }
  const already = records.find((r) => !r.deleted && r.babyId === babyId && r.item === item && r.end === at);
  if (already) return { rec: already, ended: [] };
  const ended = [];
  const other = AUTO_END[item];
  if (other) {
    for (const r of records) if (isOpen(r, babyId, other)) ended.push({ ...r, end: Math.max(at, r.start), updated: at });
  }
  const created = {
    id: newId, babyId, item, start: at, end: null, ml: null, poo: null, value: null, memo: '',
    by, created: at, updated: at, deleted: false,
  };
  return { created, rec: created, ended };
}

export function overdue(rec, now) {
  const lim = OVERDUE_MIN[rec.item];
  if (!lim || rec.deleted || rec.end !== null) return false;
  return now - rec.start >= lim * MIN;
}

export const validRange = (start, end) => end >= start && end - start <= MAX_RANGE_MS;

// 시간 바퀴의 시:분을 baseMs 가 속한 한국 날짜에 붙인다. after 보다 앞이면 다음 날.
export function wheelToMs(baseMs, hh, mm, { after } = {}) {
  let ms = dayStart(baseMs) + hh * H + mm * MIN;
  if (after !== undefined && after !== null && ms < after) ms += DAY;
  return ms;
}

export { TIMED, OVERDUE_MIN };
