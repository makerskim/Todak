// 오늘 시계·통계 화면용 숫자 계산. 순수 함수. 삭제된 기록은 어디서나 무시.
import { dayStart, kstParts, splitByDay } from './time.js';

const MIN = 60e3, DAY = 86400e3;
const FEEDS = ['분유', '모유', '유축수유'];
const ML_ITEMS = ['분유', '유축수유'];
const NIGHT = { from: '19:00', to: '07:00' };

const r1 = (x) => Math.round(x * 10) / 10;
const live = (records, babyId) => records.filter((r) => !r.deleted && r.babyId === babyId);
const inRange = (r, from, to) => r.start >= from && r.start < to;
const daysIn = (from, to) => Math.max(1, Math.round((dayStart(to - 1) - dayStart(from)) / DAY) + 1);
const mean = (a) => (a.length ? a.reduce((s, x) => s + x, 0) / a.length : 0);

export function periodRange(kind, now) {
  const to = dayStart(now) + DAY;
  if (kind === 'day') {
    const from = dayStart(now);
    return { from, to, prevFrom: from - 7 * DAY, prevTo: from };
  }
  const n = { '1m': 30, '3m': 91, '6m': 182, '1y': 365 }[kind];
  if (!n) throw new Error('unknown period: ' + kind);
  const from = to - n * DAY;
  return { from, to, prevFrom: from - n * DAY, prevTo: from };
}

// 수면 기록을 날짜별 조각으로. 끝나지 않은 기록은 now 를 줄 때만 now 까지.
function sleepPieces(records, babyId, now) {
  const out = [];
  for (const r of live(records, babyId)) {
    if (r.item !== '수면') continue;
    const end = r.end !== null ? r.end : now;
    if (end === undefined || end === null || end <= r.start) continue;
    for (const p of splitByDay(r.start, end)) out.push({ ...p, rec: r });
  }
  return out;
}

export function sleepMinIn(records, babyId, from, to, now) {
  let ms = 0;
  for (const p of sleepPieces(records, babyId, now)) {
    const s = Math.max(p.start, from), e = Math.min(p.end, to);
    if (e > s) ms += e - s;
  }
  return ms / MIN;
}

const tod = (t) => { const [h, m] = t.split(':').map(Number); return h * 60 + m; };
function isNight(start, night) {
  const p = kstParts(start), t = p.hh * 60 + p.mm, a = tod(night.from), b = tod(night.to);
  return a <= b ? t >= a && t < b : t >= a || t < b;
}

export function feedStats(records, babyId, from, to) {
  const days = daysIn(from, to);
  const feeds = live(records, babyId).filter((r) => FEEDS.includes(r.item) && inRange(r, from, to)).sort((a, b) => a.start - b.start);
  const ml = feeds.filter((r) => ML_ITEMS.includes(r.item) && typeof r.ml === 'number');
  const mlTotal = ml.reduce((s, r) => s + r.ml, 0);
  const gaps = [];
  for (let i = 1; i < feeds.length; i++) gaps.push((feeds[i].start - feeds[i - 1].start) / MIN);
  const breast = feeds.filter((r) => r.item === '모유' && r.end !== null).reduce((s, r) => s + (r.end - r.start) / MIN, 0);
  return {
    dailyMl: Math.round(mlTotal / days),
    perFeedMl: ml.length ? Math.round(mlTotal / ml.length) : 0,
    perDay: r1(feeds.length / days),
    gapMin: Math.round(mean(gaps)),
    breastMinPerDay: Math.round(breast / days),
  };
}

// 끝난 수면만. 밤잠 = 시작 시각이 밤 구간 안. longestNightMin = 밤잠이 있는 날들의 '그날 가장 긴 밤잠' 평균.
export function sleepStats(records, babyId, from, to, opts = {}) {
  const night = opts.night || NIGHT;
  const days = daysIn(from, to);
  const closed = live(records, babyId).filter((r) => r.item === '수면' && r.end !== null && inRange(r, from, to));
  const total = sleepMinIn(records, babyId, from, to);
  const perDayLongest = new Map();
  let napCount = 0, napMs = 0;
  for (const r of closed) {
    if (isNight(r.start, night)) {
      const d = dayStart(r.start);
      perDayLongest.set(d, Math.max(perDayLongest.get(d) || 0, (r.end - r.start) / MIN));
    } else { napCount++; napMs += r.end - r.start; }
  }
  return {
    dailyMin: Math.round(total / days),
    longestNightMin: Math.round(mean([...perDayLongest.values()])),
    napCount: r1(napCount / days),
    napMin: Math.round(napMs / MIN / days),
  };
}

export function diaperStats(records, babyId, from, to) {
  const days = daysIn(from, to);
  const rs = live(records, babyId).filter((r) => inRange(r, from, to));
  return {
    pee: r1(rs.filter((r) => r.item === '소변').length / days),
    poo: r1(rs.filter((r) => r.item === '대변').length / days),
  };
}

// metric: ml | feeds | breast(분) | sleep(분) | pee | poo | diapers
function dayValue(records, babyId, day, metric) {
  const end = day + DAY;
  const rs = live(records, babyId).filter((r) => inRange(r, day, end));
  switch (metric) {
    case 'ml': return rs.filter((r) => ML_ITEMS.includes(r.item)).reduce((s, r) => s + (typeof r.ml === 'number' ? r.ml : 0), 0);
    case 'feeds': return rs.filter((r) => FEEDS.includes(r.item)).length;
    case 'breast': return Math.round(rs.filter((r) => r.item === '모유' && r.end !== null).reduce((s, r) => s + (r.end - r.start), 0) / MIN);
    case 'sleep': return Math.round(sleepMinIn(records, babyId, day, end));
    case 'pee': return rs.filter((r) => r.item === '소변').length;
    case 'poo': return rs.filter((r) => r.item === '대변').length;
    case 'diapers': return rs.filter((r) => r.item === '소변' || r.item === '대변').length;
    default: throw new Error('unknown metric: ' + metric);
  }
}

export function daily(records, babyId, from, to, metric) {
  const out = [];
  for (let d = dayStart(from); d < to; d += DAY) out.push({ day: d, value: dayValue(records, babyId, d, metric) });
  return out;
}

export function movingAvg(series, n = 7) {
  return series.map((p, i) => ({ day: p.day, value: r1(mean(series.slice(Math.max(0, i - n + 1), i + 1).map((x) => x.value))) }));
}

// 늘고 줄었는지는 up, pct 는 크기(절댓값, 반올림 정수). 이전이 0 이면 pct 없음.
export function change(cur, prev) {
  if (!prev) return { pct: null, up: cur > 0 };
  return { pct: Math.round(Math.abs((cur - prev) / prev) * 100), up: cur > prev };
}

export function bucketWeekly(series) {
  const out = [];
  for (let i = 0; i < series.length; i += 7) {
    const chunk = series.slice(i, i + 7);
    out.push({ day: chunk[0].day, value: r1(mean(chunk.map((x) => x.value))) });
  }
  return out;
}

export function daySummary(records, babyId, day, now) {
  const end = day + DAY;
  const rs = live(records, babyId).filter((r) => inRange(r, day, end));
  return {
    feedMl: dayValue(records, babyId, day, 'ml'),
    sleepMin: Math.round(sleepMinIn(records, babyId, day, end, now)),
    pee: rs.filter((r) => r.item === '소변').length,
    poo: rs.filter((r) => r.item === '대변').length,
    diapers: rs.filter((r) => r.item === '소변' || r.item === '대변').length,
  };
}

export function dialArcs(records, babyId, day, now) {
  const end = day + DAY, h = (ms) => (ms - day) / 3600e3;
  const sleep = [];
  for (const p of sleepPieces(records, babyId, now)) {
    const s = Math.max(p.start, day), e = Math.min(p.end, end);
    if (e > s) sleep.push([h(s), h(e)]);
  }
  sleep.sort((a, b) => a[0] - b[0]);
  const feeds = live(records, babyId).filter((r) => FEEDS.includes(r.item) && inRange(r, day, end)).map((r) => h(r.start)).sort((a, b) => a - b);
  return { sleep, feeds };
}
