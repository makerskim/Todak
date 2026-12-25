// 한국 시간(Asia/Seoul) 계산. 서머타임이 없으므로 +9시간을 UTC로 읽는다.
const H = 3600e3, DAY = 24 * H, OFF = 9 * H;
const WEEK = ['일요일', '월요일', '화요일', '수요일', '목요일', '금요일', '토요일'];
const pad = (n) => String(n).padStart(2, '0');

export function kstParts(ms) {
  const d = new Date(ms + OFF);
  return { y: d.getUTCFullYear(), m: d.getUTCMonth() + 1, d: d.getUTCDate(), hh: d.getUTCHours(), mm: d.getUTCMinutes(), dow: d.getUTCDay() };
}
export const dayStart = (ms) => Math.floor((ms + OFF) / DAY) * DAY - OFF;
const dayNum = (ms) => Math.floor((ms + OFF) / DAY);
export function hm(ms) { const p = kstParts(ms); return `${pad(p.hh)}:${pad(p.mm)}`; }

export function durText(min) {
  const t = Math.max(1, Math.round(min));
  const h = Math.floor(t / 60), m = t % 60;
  if (!h) return `${m}분`;
  return m ? `${h}시간 ${m}분` : `${h}시간`;
}
export const rangeText = (start, end) => `${hm(start)} – ${hm(end)} · ${durText((end - start) / 60e3)}`;

/** 진행 시간: 늘 시:분:초 (0:03:41) */
export function clock(ms) {
  const s = Math.max(0, Math.floor(ms / 1000));
  const h = Math.floor(s / 3600), m = Math.floor(s / 60) % 60, ss = s % 60;
  return `${h}:${pad(m)}:${pad(ss)}`;
}

// 태어난 날 = 1일 (한국 날짜 기준, 시각 무시)
export const dPlus = (birthMs, nowMs) => dayNum(nowMs) - dayNum(birthMs) + 1;

// 돌까지 남은 날(0이면 오늘 돌, 지났으면 음수). 2월 29일생 돌은 2월 28일
function dolLeft(birthMs, nowMs) {
  const b = kstParts(birthMs);
  let d = b.d;
  if (b.m === 2 && d === 29) d = 28;
  return Date.UTC(b.y + 1, b.m - 1, d) / DAY - dayNum(nowMs);
}

export function milestone(birthMs, nowMs) {
  const n = dPlus(birthMs, nowMs);
  if (n < 100) return `백일까지 ${100 - n}일`;
  if (n === 100) return '오늘 백일';
  const left = dolLeft(birthMs, nowMs);
  if (left > 0) return `돌까지 ${left}일`;
  if (left === 0) return '오늘 돌';
  return `${n}일째`;
}

/** 아기 추가 화면의 두 줄: 백일(지났으면 빈 글자)과 돌(지났으면 빈 글자) */
export function milestones(birthMs, nowMs) {
  const n = dPlus(birthMs, nowMs);
  const left = dolLeft(birthMs, nowMs);
  return [n < 100 ? `백일까지 ${100 - n}일` : n === 100 ? '오늘 백일' : '', left > 0 ? `돌까지 ${left}일` : left === 0 ? '오늘 돌' : ''];
}

export function dateTitle(ms) { const p = kstParts(ms); return `${p.m}월 ${p.d}일 ${WEEK[p.dow]}`; }

export function splitByDay(start, end) {
  const out = [];
  let s = start;
  while (s < end) {
    const day = dayStart(s), next = day + DAY;
    out.push({ day, start: s, end: Math.min(end, next) });
    s = next;
  }
  if (!out.length) out.push({ day: dayStart(start), start, end });
  return out;
}

// 날짜만: "12월 19일"
/** 홈 맨 위: "12월 20일 (일)" */
export function dayLabel(ms) { const p = kstParts(ms); return `${p.m}월 ${p.d}일 (${WEEK[p.dow][0]})`; }
/** 홈 맨 위 시계: "오전 3:12" "오후 12:05" (한국 시각) */
export function wallClock(ms) { const p = kstParts(ms); const h12 = p.hh % 12 || 12; return `${p.hh < 12 ? '오전' : '오후'} ${h12}:${pad(p.mm)}`; }

export function md(ms) { const p = kstParts(ms); return `${p.m}월 ${p.d}일`; }

// 가까운 날짜를 짧게: 오늘 / 어제 / 18일(같은 달) / 11월 30일(같은 해) / 2025년 12월 18일
export function relDay(ms, nowMs) {
  const n = dayNum(nowMs) - dayNum(ms);
  if (n === 0) return '오늘';
  if (n === 1) return '어제';
  const a = kstParts(ms), b = kstParts(nowMs);
  if (a.y !== b.y) return `${a.y}년 ${a.m}월 ${a.d}일`;
  return a.m === b.m ? `${a.d}일` : `${a.m}월 ${a.d}일`;
}

// 지난 시간: "2시간 10분 전"
export const ago = (ms) => `${durText(ms / 60e3)} 전`;

/** 설정의 시각 값 → "HH:mm". 서버가 옛 버전이라 "1899-12-30T10:32:08.000Z" 같은 날짜 글자가 오면 이 기기 시각으로 읽고, 못 읽으면 fallback. */
export function hhmmOf(v, fallback) {
  const s = String(v ?? '').trim();
  const m = /^(\d{1,2}):(\d{2})(?::\d{2})?$/.exec(s);
  if (m) return +m[1] < 24 && +m[2] < 60 ? `${pad(+m[1])}:${m[2]}` : fallback;
  if (!/^\d{4}-\d{2}-\d{2}T/.test(s)) return fallback;
  const d = new Date(s);
  return Number.isNaN(d.getTime()) ? fallback : `${pad(d.getHours())}:${pad(d.getMinutes())}`;
}
