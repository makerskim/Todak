import test from 'node:test';
import assert from 'node:assert/strict';
import { buildStats, rangeLabel, compareLabel, vs, isWeekly } from '../../app/js/screens/stats-data.js';
import { periodRange, feedStats } from '../../app/js/stats.js';

const DAY = 86400e3, MIN = 60e3;
const NOW = Date.parse('2026-12-20T21:40+09:00');
const babies = [{ id: 'a', name: '하준' }, { id: 'b', name: '서아' }];

function many(days) {
  const out = [];
  const t0 = Math.floor((NOW + 9 * 3600e3) / DAY) * DAY - 9 * 3600e3;
  let n = 0;
  for (let d = 0; d < days; d++) for (const b of babies) {
    const day = t0 - d * DAY;
    for (const h of [2, 6, 10, 14, 18, 21]) out.push({ id: 'r' + n++, babyId: b.id, item: '분유', start: day + h * 60 * MIN, end: day + h * 60 * MIN + 15 * MIN, ml: 100, deleted: false });
    out.push({ id: 'r' + n++, babyId: b.id, item: '수면', start: day + 30 * MIN, end: day + 330 * MIN, deleted: false });
    for (const h of [6, 10, 15, 20]) out.push({ id: 'r' + n++, babyId: b.id, item: '소변', start: day + h * 60 * MIN, end: null, deleted: false });
  }
  return out;
}

test('1년치 쌍둥이 약 7천 건: 한 번 계산이 빠르고, 추세선은 주별 53점', () => {
  const records = many(365);
  assert.ok(records.length > 6900, String(records.length));
  const t = Date.now();
  const m = buildStats({ records, babies, period: '1y', now: NOW });
  const ms = Date.now() - t;
  assert.ok(ms < 2500, `계산 ${ms}ms`);
  assert.equal(m.rows[0].trend.feed.length, 53);
  });

test('값은 stats.js 를 그대로 부름, 이전이 0 이면 pct null, 기록 없는 종류는 has=false', () => {
  const records = many(40).filter((r) => r.item !== '수면');
  const m = buildStats({ records, babies, period: '1m', now: NOW });
  const r = periodRange('1m', NOW);
  assert.deepEqual(m.rows[0].feed[0], feedStats(records, 'a', r.from, r.to));
  assert.deepEqual(m.rows[0].has, { feed: true, sleep: false, pee: true, poo: false, diaper: true, temp: false, weight: false });
  assert.equal(vs(5, 0).pct, null);
  assert.equal(vs(110, 100).pct, 10);
  assert.equal(rangeLabel(r), '11.21 – 12.20');
  assert.equal(rangeLabel(periodRange('day', NOW)), '12.20');
  assert.equal(rangeLabel(periodRange('1y', NOW)), '2025.12.21 – 12.20'); // 해가 다르면 해를 붙임
});

test('태어난 지 49일: 3개월 하루 수유량 = 49일 평균, 지난 기간은 통째로 태어나기 전이라 증감 없음, 추세선은 태어난 날부터', () => {
  const t0 = Math.floor((NOW + 9 * 3600e3) / DAY) * DAY - 9 * 3600e3;
  const young = [{ id: 'a', name: '하준', birth: t0 - 48 * DAY + 3 * 3600e3 }];
  const records = many(49).filter((r) => r.babyId === 'a');
  const m = buildStats({ records, babies: young, period: '3m', now: NOW });
  const row = m.rows[0];
  const sum = records.filter((r) => r.item === '분유').reduce((a, r) => a + r.ml, 0);
  assert.equal(row.feed[0].dailyMl, Math.round(sum / 49));
  assert.equal(row.feed[1].dailyMl, 0);
  assert.equal(vs(row.feed[0].dailyMl, row.feed[1].dailyMl).pct, null);
  assert.equal(row.trend.feed.length, 49);
  assert.equal(row.trend.feed[0].day, t0 - 48 * DAY);
  assert.equal(m.labelFrom, t0 - 48 * DAY);
  const two = buildStats({ records: many(49), babies: [...young, { id: 'b', name: '서아', birth: t0 - 10 * DAY }], period: '3m', now: NOW });
  assert.equal(two.rows[1].trend.feed.length, 11);
});

test('1주·기간(직접): 범위·비교 글자·태어나기 전 자르기, 체온·체중 카드 값과 점', () => {
  const t0 = Math.floor((NOW + 9 * 3600e3) / DAY) * DAY - 9 * 3600e3;
  const records = [
    ...many(20),
    { id: 't1', babyId: 'a', item: '체온', start: t0 - 3 * DAY + 3600e3, end: null, value: 38.04, deleted: false },
    { id: 't2', babyId: 'a', item: '체온', start: t0 - 3 * DAY + 7200e3, end: null, value: 36.9, deleted: false },
    { id: 'w1', babyId: 'a', item: '체중', start: t0 - 6 * DAY + 3600e3, end: null, value: 4.5, deleted: false },
    { id: 'w2', babyId: 'a', item: '체중', start: t0 + 3600e3, end: null, value: 4.62, deleted: false },
  ];
  const w = buildStats({ records, babies, period: '1w', now: NOW });
  assert.equal(rangeLabel(w.range), '12.14 – 12.20');
  assert.equal(compareLabel('1w', w.range), '지난 1주 대비');
  const a = w.rows[0];
  assert.equal(a.has.temp, true); assert.equal(a.has.weight, true);
  assert.equal(w.rows[1].has.temp, false); assert.equal(w.rows[1].temp, null);
  assert.deepEqual({ max: a.temp.max, min: a.temp.min, last: a.temp.last, fever: a.temp.fever }, { max: 38, min: 36.9, last: 36.9, fever: 1 });
  assert.equal(a.weight.gain, 120); assert.equal(a.weight.perDay, 20);
  assert.equal(a.trend.temp.length, 1); assert.equal(a.trend.weight.length, 2);
  assert.equal(a.trend.feed.length, 7);
  const c = buildStats({ records, babies, period: 'custom', custom: { from: t0 - 9 * DAY, to: t0 - 1 * DAY }, now: NOW });
  assert.equal(rangeLabel(c.range), '12.11 – 12.19');
  assert.equal(compareLabel('custom', c.range), '앞 9일 대비');
  assert.equal(c.range.prevTo, c.range.from);
  assert.equal(c.rows[0].has.weight, true); assert.equal(c.rows[0].weight.count, 1); assert.equal(c.rows[0].weight.perDay, null);
  assert.equal(c.rows[0].has.temp, true);
  // 이 기간 안에 체온 없음 → null, NaN 없음
  const e = buildStats({ records: [], babies, period: 'custom', custom: { from: t0, to: t0 }, now: NOW });
  assert.equal(JSON.stringify(e).includes('NaN'), false);
  assert.deepEqual(e.rows[0].has, { feed: false, sleep: false, pee: false, poo: false, diaper: false, temp: false, weight: false });
});

test('아기가 늦게 태어나면 기간 선택 시작도 태어난 날로 잘려 평균이 나뉨', () => {
  const t0 = Math.floor((NOW + 9 * 3600e3) / DAY) * DAY - 9 * 3600e3;
  const b = [{ id: 'a', name: '하준', birth: t0 - 4 * DAY + 3600e3 }];
  const m = buildStats({ records: many(5).filter((r) => r.babyId === 'a'), babies: b, period: 'custom', custom: { from: t0 - 30 * DAY, to: t0 }, now: NOW });
  assert.equal(m.labelFrom, t0 - 4 * DAY);
  assert.equal(m.rows[0].feed[0].dailyMl, 600);
  assert.equal(m.rows[0].feed[0].maxMl, 600);
});

test('추세선: 3개월(91일)까지는 7일 평균, 6개월(182일)부터 주별 묶음, 직접 고른 기간은 92일 넘으면 주별', () => {
  const records = many(200);
  const m3 = buildStats({ records, babies, period: '3m', now: NOW });
  assert.equal(m3.rows[0].trend.feed.length, 91);
  assert.equal(isWeekly(m3.range), false);
  const m6 = buildStats({ records, babies, period: '6m', now: NOW });
  assert.equal(isWeekly(m6.range), true);
  assert.equal(m6.rows[0].trend.feed.length, Math.ceil(182 / 7)); // 26주
  const t0 = Math.floor((NOW + 9 * 3600e3) / DAY) * DAY - 9 * 3600e3;
  const c92 = buildStats({ records, babies, period: 'custom', custom: { from: t0 - 91 * DAY, to: t0 }, now: NOW });
  assert.equal(c92.range.to - c92.range.from, 92 * DAY);
  assert.equal(c92.rows[0].trend.feed.length, 92);
  const c93 = buildStats({ records, babies, period: 'custom', custom: { from: t0 - 92 * DAY, to: t0 }, now: NOW });
  assert.equal(c93.rows[0].trend.feed.length, Math.ceil(93 / 7));
});

test('예전 키몸무게 기록의 값(kg, 문자열이어도)도 체중 카드에 셈', () => {
  const t0 = Math.floor((NOW + 9 * 3600e3) / DAY) * DAY - 9 * 3600e3;
  const records = [
    { id: 'o1', babyId: 'a', item: '키몸무게', start: t0 - 10 * DAY + 3600e3, end: null, value: '4.50', memo: '52cm', deleted: false },
    { id: 'n1', babyId: 'a', item: '체중', start: t0 + 3600e3, end: null, value: 4.7, deleted: false },
  ];
  const m = buildStats({ records, babies, period: '1m', now: NOW });
  assert.equal(m.rows[0].has.weight, true);
  assert.deepEqual({ first: m.rows[0].weight.first, last: m.rows[0].weight.last, gain: m.rows[0].weight.gain }, { first: 4.5, last: 4.7, gain: 200 });
  assert.equal(m.rows[0].trend.weight.length, 2);
  assert.equal(m.rows[1].has.weight, false);
});

test('진행 중인 수면: 오늘 시계(daySummary)와 통계(오늘·1주 하루 최대·추세선)가 같은 값(지금까지 셈)', async () => {
  const { daySummary } = await import('../../app/js/stats.js');
  const { dayStart } = await import('../../app/js/time.js');
  const today = dayStart(NOW);
  const recs = [
    { id: 's1', babyId: 'a', item: '수면', start: today + 60 * MIN, end: today + 480 * MIN, deleted: false }, // 7시간
    { id: 's2', babyId: 'a', item: '수면', start: NOW - 60 * MIN, end: null, deleted: false }, // 지금 1시간째
  ];
  const sum = daySummary(recs, 'a', today, NOW).sleepMin;
  assert.equal(sum, 480);
  const day = buildStats({ records: recs, babies, period: 'day', now: NOW });
  assert.equal(day.rows[0].sleep[0].dailyMin, sum);
  const week = buildStats({ records: recs, babies, period: '1w', now: NOW });
  assert.equal(week.rows[0].sleep[0].maxMin, sum);
  assert.equal(week.rows[0].sleep[0].nightMaxMin, 420, '밤잠 최장은 끝난 수면만(진행 중 1시간은 빼고)');
});

test('평균은 처음 적은 날부터: 1개월을 골라도 3일만 적었으면 3일로 나눔, 종류마다 따로, 옛 기록이 있으면 빈 날도 셈', () => {
  const t0 = Math.floor((NOW + 9 * 3600e3) / DAY) * DAY - 9 * 3600e3;
  const b = [{ id: 'a', name: '하준', birth: t0 - 25 * DAY }];
  const three = many(3).filter((r) => r.babyId === 'a');
  const recs = three.filter((r) => r.item !== '소변' || r.start >= t0 - DAY); // 소변은 2일만
  const row = buildStats({ records: recs, babies: b, period: '1m', now: NOW }).rows[0];
  assert.deepEqual(row.days, { feed: 3, sleep: 3, diaper: 2 });
  assert.equal(row.feed[0].dailyMl, 600); assert.equal(row.sleep[0].dailyMin, 300);
  assert.equal(row.diaper[0].diapersSum / row.diaper[0].days, 4);
  assert.deepEqual(row.trend.feed.map((p) => p.value), [600, 600, 600]);
  assert.equal(vs(row.feed[0].dailyMl, row.feed[1].dailyMl).pct, null);
  const old = [...recs, { id: 'old', babyId: 'a', item: '분유', start: t0 - 20 * DAY, end: t0 - 20 * DAY + 1, ml: 0, deleted: false }];
  assert.equal(buildStats({ records: old, babies: b, period: '1w', now: NOW }).rows[0].days.feed, 7);
});
