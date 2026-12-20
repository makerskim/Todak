// 통계 화면이 쓰는 숫자를 한 번에 모음(순수 함수). 계산은 모두 ../stats.js 가 하고, 여기서는 기간·아기별로 불러 묶기만 한다.
import { periodRange, feedStats, sleepStats, diaperStats, daily, movingAvg, change, bucketWeekly } from '../stats.js';
import { kstParts } from '../time.js';

const DAY = 86400e3;
const FEEDS = ['분유', '모유', '유축수유'];
const pad = (n) => String(n).padStart(2, '0');
const r1 = (x) => Math.round(x * 10) / 10;

export const PERIODS = [['day', '하루'], ['1m', '1개월'], ['3m', '3개월'], ['6m', '6개월'], ['1y', '1년']];
export const PREV_LABEL = { day: '최근 7일', '1m': '지난달', '3m': '지난 3개월', '6m': '지난 6개월', '1y': '지난해' };
export const dot = (ms) => { const p = kstParts(ms); return `${pad(p.m)}.${pad(p.d)}`; };
export const rangeLabel = (r) => (r.to - r.from <= DAY ? dot(r.from) : `${dot(r.from)} – ${dot(r.to - 1)}`);

/** 값과 지난 값 → {cur, prev, pct, up} (pct 는 지난 값이 0 이면 null) */
export const vs = (cur, prev) => ({ cur, prev, ...change(cur, prev) });

/**
 * 한 번에 모두 계산. night = {from:'HH:MM', to:'HH:MM'} | undefined.
 * 반환 { range, chartFrom, rows:[{baby, has, feed, sleep, diaper, trend, days}] }
 *  feed/sleep/diaper = [이번, 지난] stats 결과, has = 이번 기간에 그 종류 기록이 있는지,
 *  trend = 추세선 점(7일 평균, 6개월·1년은 주별), days = 날짜별 값(최근이 위, 목록 표용)
 */
export function buildStats({ records, babies, period, now, night }) {
  const range = periodRange(period, now);
  const { from, to, prevFrom, prevTo } = range;
  const chartFrom = period === 'day' ? to - 14 * DAY : from;
  const weekly = period === '6m' || period === '1y';
  const listDays = period === 'day' ? 7 : Math.round((to - from) / DAY);
  const minFrom = Math.min(prevFrom, chartFrom) - DAY; // 하루 전에 시작해 넘어오는 수면까지
  const ids = new Set(babies.map((b) => b.id));
  const by = new Map(babies.map((b) => [b.id, []]));
  for (const r of records) if (!r.deleted && ids.has(r.babyId) && r.start >= minFrom && r.start < to) by.get(r.babyId).push(r);
  const opts = night ? { night } : {};
  const smooth = (s) => (weekly ? bucketWeekly(s) : movingAvg(s, 7));

  const rows = babies.map((baby) => {
    const rs = by.get(baby.id), id = baby.id;
    const inCur = rs.filter((r) => r.start >= from && r.start < to);
    const has = {
      feed: inCur.some((r) => FEEDS.includes(r.item)),
      sleep: inCur.some((r) => r.item === '수면'),
      diaper: inCur.some((r) => r.item === '소변' || r.item === '대변'),
    };
    const diaper = [diaperStats(rs, id, from, to), diaperStats(rs, id, prevFrom, prevTo)].map((d) => ({ ...d, total: r1(d.pee + d.poo) }));
    const ml = daily(rs, id, chartFrom, to, 'ml'), sl = daily(rs, id, chartFrom, to, 'sleep'), di = daily(rs, id, chartFrom, to, 'diapers');
    const days = ml.map((p, i) => ({ day: p.day, ml: p.value, sleep: sl[i].value, diapers: di[i].value })).slice(-listDays).reverse();
    return {
      baby, has,
      feed: [feedStats(rs, id, from, to), feedStats(rs, id, prevFrom, prevTo)],
      sleep: [sleepStats(rs, id, from, to, opts), sleepStats(rs, id, prevFrom, prevTo, opts)],
      diaper,
      trend: { feed: smooth(ml), sleep: smooth(sl), diaper: smooth(di) },
      days,
    };
  });
  return { range, chartFrom, rows };
}
