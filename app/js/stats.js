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
export const TOGETHER = 15 * MIN; // 이 안에 적은 소변·대변은 기저귀 한 번

/** 기저귀 간 시각들. 15분 안에 적은 소변·대변은 몇 개든 한 번(먼저 적은 시각). */
export function diaperTimes(records, babyId) {
  const out = [];
  for (const r of live(records, babyId).filter((x) => x.item === '소변' || x.item === '대변').sort((a, b) => a.start - b.start)) {
    if (!out.length || r.start - out[out.length - 1] > TOGETHER) out.push(r.start);
  }
  return out;
}
/** 기저귀 사이 간격(ms): 그 구간에 간 것마다 바로 앞 기저귀부터. 3일 넘게 빈 것은 뺌 */
function diaperGaps(records, babyId, from, to) {
  const t = diaperTimes(records, babyId), out = [];
  for (let i = 1; i < t.length; i++) if (t[i] >= from && t[i] < to && t[i] - t[i - 1] <= 3 * DAY) out.push(t[i] - t[i - 1]);
  return out;
}
const diaperCount = (records, babyId, from, to) => diaperTimes(records.filter((r) => r.start >= from - DAY && r.start < to), babyId).filter((t) => t >= from && t < to).length;

/** 대변과 함께(같은 시각) 저장된 소변. 소변을 주면 그 짝인 대변. 없으면 null */
export function diaperMate(records, rec) {
  const other = { 대변: '소변', 소변: '대변' }[rec.item];
  return (other && live(records, rec.babyId).find((r) => r.item === other && Math.abs(r.start - rec.start) < 1000)) || null;
}
/** 이 시각의 15분 안에 적은 그 항목들 */
export const nearDiaper = (records, babyId, item, t) => live(records, babyId).filter((r) => r.item === item && Math.abs(r.start - t) <= TOGETHER);
/** 이 시각 가까이에 대변과 함께 저장된 소변(소변을 또 넣지 않고 이것을 고침) */
export const pairedPee = (records, babyId, t) => nearDiaper(records, babyId, '대변', t).map((r) => diaperMate(records, r)).find(Boolean) || null;
const mean = (a) => (a.length ? a.reduce((s, x) => s + x, 0) / a.length : 0);

export const MAX_CUSTOM_DAYS = 366;

// custom = {from, to}: 시작·끝 날짜(그날 0시, 끝 날 포함). 비교 기간은 바로 앞의 같은 길이.
export function periodRange(kind, now, custom) {
  if (kind === 'custom') {
    const from = dayStart(custom.from), to = dayStart(custom.to) + DAY;
    return { from, to, prevFrom: from - (to - from), prevTo: from };
  }
  const to = dayStart(now) + DAY;
  if (kind === 'day') {
    const from = dayStart(now);
    return { from, to, prevFrom: from - 7 * DAY, prevTo: from };
  }
  const n = { '1w': 7, '1m': 30, '3m': 91, '6m': 182, '1y': 365 }[kind];
  if (!n) throw new Error('unknown period: ' + kind);
  const from = to - n * DAY;
  return { from, to, prevFrom: from - n * DAY, prevTo: from };
}

/** 기간 선택 검증: 끝 < 시작이면 'order', 366일 넘으면 'long', 아니면 null */
export function customError(from, to) {
  if (to < from) return 'order';
  if (Math.round((dayStart(to) - dayStart(from)) / DAY) + 1 > MAX_CUSTOM_DAYS) return 'long';
  return null;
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
  const maxMl = Math.max(0, ...daily(records, babyId, from, to, 'ml').map((p) => p.value));
  return {
    maxMl, mlTotal,
    dailyMl: Math.round(mlTotal / days),
    perFeedMl: ml.length ? Math.round(mlTotal / ml.length) : 0,
    perDay: r1(feeds.length / days),
    gapMin: Math.round(mean(gaps)),
    breastMinPerDay: Math.round(breast / days),
  };
}

// 밤잠·낮잠은 끝난 수면만. 밤잠 = 시작 시각이 밤 구간 안. longestNightMin = 밤잠이 있는 날들의 '그날 가장 긴 밤잠' 평균.
// 잔 시간(하루 평균·하루 최대)은 opts.now를 주면 진행 중인 수면도 지금까지 셈(오늘 시계 daySummary와 같은 규칙).
export function sleepStats(records, babyId, from, to, opts = {}) {
  const night = opts.night || NIGHT;
  const days = daysIn(from, to);
  const closed = live(records, babyId).filter((r) => r.item === '수면' && r.end !== null && inRange(r, from, to));
  const total = sleepMinIn(records, babyId, from, to, opts.now);
  const perDayLongest = new Map();
  let napCount = 0, napMs = 0, nightMax = 0;
  for (const r of closed) {
    if (isNight(r.start, night)) {
      const d = dayStart(r.start);
      perDayLongest.set(d, Math.max(perDayLongest.get(d) || 0, (r.end - r.start) / MIN));
      nightMax = Math.max(nightMax, (r.end - r.start) / MIN);
    } else { napCount++; napMs += r.end - r.start; }
  }
  return {
    dailyMin: Math.round(total / days),
    totalMin: Math.round(total),
    perSleepMin: Math.round(mean(closed.map((r) => r.end - r.start)) / MIN), // 1회 평균(끝난 수면)
    perDay: r1(closed.length / days),
    maxMin: Math.max(0, ...daily(records, babyId, from, to, 'sleep', opts.now).map((p) => p.value)),
    nightMaxMin: Math.round(nightMax),
    longestNightMin: Math.round(mean([...perDayLongest.values()])),
    napCount: r1(napCount / days),
    napMin: Math.round(napMs / MIN / days),
  };
}

export function diaperStats(records, babyId, from, to) {
  const days = daysIn(from, to);
  const rs = live(records, babyId).filter((r) => inRange(r, from, to));
  const diapersSum = diaperCount(records, babyId, from, to); // 함께 간 소변·대변은 한 번
  return {
    pee: r1(rs.filter((r) => r.item === '소변').length / days),
    poo: r1(rs.filter((r) => r.item === '대변').length / days),
    peeMax: Math.max(0, ...daily(records, babyId, from, to, 'pee').map((p) => p.value)),
    pooMax: Math.max(0, ...daily(records, babyId, from, to, 'poo').map((p) => p.value)),
    diapers: r1(diapersSum / days),
    diapersMax: Math.max(0, ...daily(records, babyId, from, to, 'diapers').map((p) => p.value)),
    diapersSum,
    gapMin: Math.round(mean(diaperGaps(records, babyId, from, to)) / MIN),
    peeSum: rs.filter((r) => r.item === '소변').length,
    pooSum: rs.filter((r) => r.item === '대변').length,
    days, // 평균을 정수로 보일 때 합계 ÷ 날수로 한 번만 반올림
  };
}

const WEIGHT_ITEMS = ['체중', '키몸무게']; // 예전 키몸무게의 값도 kg 체중(홈과 같게)
const num = (v) => (v === null || v === undefined || v === '' ? NaN : Number(v));
const valued = (records, babyId, item, from, to) => live(records, babyId)
  .filter((r) => (item === '체중' ? WEIGHT_ITEMS.includes(r.item) : r.item === item) && inRange(r, from, to) && Number.isFinite(num(r.value)))
  .map((r) => (typeof r.value === 'number' ? r : { ...r, value: num(r.value) }))
  .sort((a, b) => a.start - b.start);

/** 체온(도): 기간 최고·최저·마지막, 38.0 이상 횟수(소수 첫째 자리로 반올림한 값으로 셈). 기록 없으면 null. */
export function tempStats(records, babyId, from, to) {
  const rs = valued(records, babyId, '체온', from, to);
  if (!rs.length) return null;
  const v = rs.map((r) => r1(r.value));
  const max = Math.max(...v);
  return { count: rs.length, max, min: Math.min(...v), last: v[v.length - 1], maxAt: rs[v.indexOf(max)].start, fever: v.filter((x) => x >= 38).length };
}

/** 체중(kg): 처음 → 마지막, 늘어난 g, 하루 평균 증가 g(처음~마지막 기록 사이 날수로 나눔). 기록 하나면 늘어난 양 0, perDay null. */
export function weightStats(records, babyId, from, to) {
  const rs = valued(records, babyId, '체중', from, to);
  if (!rs.length) return null;
  const first = rs[0], last = rs[rs.length - 1];
  const gain = Math.round((last.value - first.value) * 1000);
  const span = Math.round((dayStart(last.start) - dayStart(first.start)) / DAY);
  return { count: rs.length, first: first.value, last: last.value, gain, perDay: span > 0 ? Math.round(gain / span) : null };
}

/** 값이 있는 날만의 점들: 체온 = 그날 가장 높은 값, 체중 = 그날 마지막 값 */
export function valueDays(records, babyId, item, from, to) {
  const by = new Map();
  for (const r of valued(records, babyId, item, from, to)) {
    const d = dayStart(r.start), v = item === '체온' ? r1(r.value) : r.value;
    by.set(d, item === '체온' ? Math.max(by.get(d) ?? -Infinity, v) : v);
  }
  return [...by].map(([day, value]) => ({ day, value }));
}

// metric: ml | feeds | breast(분) | sleep(분, now를 주면 진행 중인 수면도 지금까지) | pee | poo | diapers
function dayValue(records, babyId, day, metric, now) {
  const end = day + DAY;
  const rs = live(records, babyId).filter((r) => inRange(r, day, end));
  switch (metric) {
    case 'ml': return rs.filter((r) => ML_ITEMS.includes(r.item)).reduce((s, r) => s + (typeof r.ml === 'number' ? r.ml : 0), 0);
    case 'feeds': return rs.filter((r) => FEEDS.includes(r.item)).length;
    case 'breast': return Math.round(rs.filter((r) => r.item === '모유' && r.end !== null).reduce((s, r) => s + (r.end - r.start), 0) / MIN);
    case 'sleep': return Math.round(sleepMinIn(records, babyId, day, end, now));
    case 'pee': return rs.filter((r) => r.item === '소변').length;
    case 'poo': return rs.filter((r) => r.item === '대변').length;
    case 'diapers': return diaperCount(records, babyId, day, end);
    default: throw new Error('unknown metric: ' + metric);
  }
}

export function daily(records, babyId, from, to, metric, now) {
  const by = new Map();
  for (const r of live(records, babyId)) { const d = dayStart(r.start); (by.get(d) || by.set(d, []).get(d)).push(r); }
  const none = [], out = [];
  for (let d = dayStart(from); d < to; d += DAY) {
    const rs = by.get(d) || none;
    // 수면은 전날에 시작해 넘어오는 것까지(24시간을 넘는 수면은 없다고 봄), 기저귀는 자정에 걸친 짝까지
    const src = metric === 'sleep' || metric === 'diapers' ? rs.concat(by.get(d - DAY) || none) : rs;
    out.push({ day: d, value: dayValue(src, babyId, d, metric, now) });
  }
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
  const mls = rs.filter((r) => ML_ITEMS.includes(r.item) && typeof r.ml === 'number').map((r) => r.ml);
  const slept = rs.filter((r) => r.item === '수면' && r.end !== null).map((r) => (r.end - r.start) / MIN);
  return {
    feeds: rs.filter((r) => FEEDS.includes(r.item)).length,
    perFeedMl: mls.length ? Math.round(mean(mls)) : null,
    perSleepMin: slept.length ? Math.round(mean(slept)) : null, // 그날 시작해 끝난 수면만
    diaperGapMin: Math.round(mean(diaperGaps(records, babyId, day, end)) / MIN) || null,
    feedMl: dayValue(records, babyId, day, 'ml'),
    sleepMin: dayValue(records, babyId, day, 'sleep', now),
    pee: rs.filter((r) => r.item === '소변').length,
    poo: rs.filter((r) => r.item === '대변').length,
    diapers: dayValue(records, babyId, day, 'diapers'),
  };
}

export function dialArcs(records, babyId, day, now) {
  const end = day + DAY, h = (ms) => (ms - day) / 3600e3;
  const sleep = [];
  for (const p of sleepPieces(records, babyId, now)) {
    const s = Math.max(p.start, day), e = Math.min(p.end, end);
    if (e > s) sleep.push([h(s), h(e), p.rec.id]);
  }
  sleep.sort((a, b) => a[0] - b[0]);
  const feeds = live(records, babyId).filter((r) => FEEDS.includes(r.item) && inRange(r, day, end)).map((r) => [h(r.start), r.id]).sort((a, b) => a[0] - b[0]);
  return { sleep, feeds };
}
