// 통계 화면이 쓰는 숫자를 한 번에 모음(순수 함수). 계산은 모두 ../stats.js 가 하고, 여기서는 기간·아기별로 불러 묶기만 한다.
import { periodRange, feedStats, sleepStats, diaperStats, tempStats, weightStats, valueDays, daily, movingAvg, change, bucketWeekly } from '../stats.js';
import { kstParts, dayStart } from '../time.js';

const DAY = 86400e3;
const FEEDS = ['분유', '모유', '유축수유'];
const r1 = (x) => Math.round(x * 10) / 10;

// 하루는 없음(오늘 화면에 있음). 'custom' = 기간 선택
export const PERIODS = [['1w', '1주'], ['1m', '1개월'], ['3m', '3개월'], ['6m', '6개월'], ['1y', '1년'], ['custom', '기간']];
const PREV_LABEL = { '1w': '지난 1주', '1m': '지난 1개월', '3m': '지난 3개월', '6m': '지난 6개월', '1y': '지난 1년' };
/** 추세선을 주별로 묶는 기준: 기간이 92일 넘으면(6개월·1년·긴 직접 선택). 1주·1개월·3개월(91일)은 7일 평균 */
export const isWeekly = (range) => range.to - range.from > 92 * DAY;
export const dot = (ms) => { const p = kstParts(ms); return `${String(p.m).padStart(2, '0')}.${String(p.d).padStart(2, '0')}`; };
const dotShort = (ms) => { const p = kstParts(ms); return `${p.m}.${p.d}`; };
/** "11.22 – 12.21" (해가 다르면 앞에 해: "2025.12.22 – 12.21") */
export const rangeLabel = (r) => {
  if (r.to - r.from <= DAY) return dotShort(r.from);
  const a = kstParts(r.from), b = kstParts(r.to - 1);
  return `${a.y === b.y ? '' : a.y + '.'}${dotShort(r.from)} – ${dotShort(r.to - 1)}`;
};
/** 머리 오른쪽 글: "지난 1개월 대비", 기간 선택은 "앞 21일 대비" */
export const compareLabel = (period, range) => `${PREV_LABEL[period] || `앞 ${Math.round((range.to - range.from) / DAY)}일`} 대비`;

/** 값과 지난 값 → {cur, prev, pct, up} (pct 는 지난 값이 0 이면 null) */
export const vs = (cur, prev) => ({ cur, prev, ...change(cur, prev) });

/** 새 버튼(그 외) 한 개의 기간 숫자: 횟수, 하루 횟수(소수 한 자리), 총 시간(끝난 시간 기록의 분). recs = 그 아기의 이번 기간 기록 */
export function customStats(recs, name, from, to) {
  const rs = recs.filter((r) => r.item === name);
  const days = Math.max(1, Math.round((to - from) / DAY));
  const totalMin = Math.round(rs.reduce((s, r) => s + (typeof r.end === 'number' && r.end > r.start ? (r.end - r.start) / 60e3 : 0), 0));
  return { count: rs.length, perDay: r1(rs.length / days), totalMin };
}

/** 막대 하나가 며칠인지: 한 달까지 하루, 반년까지 한 주, 그보다 길면 한 달(모두 하루 평균) */
export const barUnit = (range) => { const n = (range.to - range.from) / DAY; return n <= 31 ? 'day' : n <= 190 ? 'week' : 'month'; };
function barsOf(series, range) {
  const unit = barUnit(range);
  if (unit === 'day') return series;
  const out = new Map();
  for (const p of series) {
    const k = unit === 'week' ? p.day - ((Math.round((p.day - range.from) / DAY) % 7) * DAY) : dayStart(p.day) - (kstParts(p.day).d - 1) * DAY;
    (out.get(k) || out.set(k, []).get(k)).push(p.value);
  }
  return [...out].map(([day, v]) => ({ day, value: v.reduce((a, b) => a + b, 0) / v.length }));
}

/**
 * 한 번에 모두 계산. period = '1w'|'1m'|'3m'|'6m'|'1y'|'custom'(+custom={from,to}), night = {from:'HH:MM', to:'HH:MM'} | undefined.
 * customs = 새 버튼 이름들(그 외 카드). 반환 { range, chartFrom, chartStart, labelFrom, firstDay, rows:[{baby, has, feed, sleep, diaper, temp, weight, custom, trend}] }
 *  feed/sleep/diaper = [이번, 지난] stats 결과, temp/weight = 이번 기간 결과(없으면 null),
 *  has = 이번 기간에 그 종류 기록이 있는지, trend = 추세선 점(7일 평균, 반년 넘으면 주별 · 체온·체중은 기록한 날만)
 */
export function buildStats({ records, babies, period, custom, now, night, customs = [] }) {
  const range = periodRange(period, now, custom);
  const { from, to, prevFrom, prevTo } = range;
  const weekly = isWeekly(range);
  const minFrom = Math.min(prevFrom, from) - DAY; // 하루 전에 시작해 넘어오는 수면까지
  const ids = new Set(babies.map((b) => b.id));
  const by = new Map(babies.map((b) => [b.id, []]));
  for (const r of records) if (!r.deleted && ids.has(r.babyId) && r.start >= minFrom && r.start < to) by.get(r.babyId).push(r);
  const opts = night ? { night, now } : { now }; // 진행 중인 수면은 지금까지(오늘 시계와 같게)
  const smooth = (s) => (weekly ? bucketWeekly(s) : movingAvg(s, 7));
  const birthDay = (b) => (typeof b.birth === 'number' ? dayStart(b.birth) : -Infinity);

  // 첫 기록 전 날도 평균에서 뺌(앱을 쓰기 전은 0이 아니라 모르는 날): 아기·종류마다 처음 적은 날. 고른 기간 밖의 옛 기록까지 봄.
  const firstOf = new Map();
  for (const r of records) {
    if (r.deleted || !ids.has(r.babyId)) continue;
    const k = r.babyId + '|' + (FEEDS.includes(r.item) ? 'feed' : r.item === '수면' ? 'sleep' : r.item === '소변' || r.item === '대변' ? 'diaper' : 'c:' + r.item);
    if (!(firstOf.get(k) <= r.start)) firstOf.set(k, r.start);
  }
  // 태어나기 전 날은 평균에서 뺌: 아기마다 기간 시작을 태어난 날로 자름(R27). 지난 기간이 통째로 태어나기 전이면 기록 없음(pct 없음).
  const rows = babies.map((baby) => {
    const rs = by.get(baby.id), id = baby.id, bStart = birthDay(baby);
    const cFrom = Math.max(from, bStart), pFrom = Math.min(Math.max(prevFrom, bStart), prevTo);
    const first = (k) => (firstOf.has(id + '|' + k) ? dayStart(firstOf.get(id + '|' + k)) : -Infinity);
    const cur = (k) => Math.min(Math.max(cFrom, first(k)), to - DAY), prev = (k) => Math.min(Math.max(pFrom, first(k)), prevTo);
    const inCur = rs.filter((r) => r.start >= cFrom && r.start < to);
    const some = (f) => inCur.some((r) => f(r.item));
    const has = {
      feed: some((i) => FEEDS.includes(i)), sleep: some((i) => i === '수면'), pee: some((i) => i === '소변'), poo: some((i) => i === '대변'), diaper: some((i) => i === '소변' || i === '대변'),
      temp: false, weight: false,
    };
    const diaper = [diaperStats(rs, id, cur('diaper'), to), diaperStats(rs, id, prev('diaper'), prevTo)];
    const temp = tempStats(rs, id, cFrom, to), weight = weightStats(rs, id, cFrom, to);
    has.temp = !!temp; has.weight = !!weight;
    const ser = (m, k) => smooth(daily(rs, id, from, to, m, now).filter((p) => p.day >= bStart && p.day >= first(k))); // 추세선은 태어난 날·처음 적은 날부터
    return {
      baby, has, temp, weight,
      custom: Object.fromEntries(customs.map((n) => [n, customStats(inCur, n, cur('c:' + n), to)])),
      feed: [feedStats(rs, id, cur('feed'), to), feedStats(rs, id, prev('feed'), prevTo)],
      sleep: [sleepStats(rs, id, cur('sleep'), to, opts), sleepStats(rs, id, prev('sleep'), prevTo, opts)],
      diaper,
      days: Object.fromEntries(['feed', 'sleep', 'diaper'].map((k) => [k, Math.round((to - cur(k)) / DAY)])), // 평균을 나눈 날수
      bars: Object.fromEntries([['feed', 'ml'], ['sleep', 'sleep'], ['diaper', 'diapers']].map(([k, m]) => [k, barsOf(daily(rs, id, from, to, m, now).filter((p) => p.day >= bStart && p.day >= first(k)), range)])),
      trend: { feed: ser('ml', 'feed'), sleep: ser('sleep', 'sleep'), diaper: ser('diapers', 'diaper'), temp: valueDays(rs, id, '체온', cFrom, to), weight: valueDays(rs, id, '체중', cFrom, to) },
    };
  });
  const firstBirth = Math.min(...babies.map(birthDay));
  const labelFrom = Math.max(from, firstBirth);
  const firstDay = firstOf.size ? dayStart(Math.min(...firstOf.values())) : -Infinity; // 맨 처음 적은 날(평균은 이날부터 셈)
  return { range, period, chartFrom: from, chartStart: labelFrom, labelFrom, firstDay, rows };
}
