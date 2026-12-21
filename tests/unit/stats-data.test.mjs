import test from 'node:test';
import assert from 'node:assert/strict';
import { buildStats, rangeLabel, compareLabel, vs } from '../../app/js/screens/stats-data.js';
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
  assert.deepEqual(m.rows[0].has, { feed: true, sleep: false, pee: true, poo: false, temp: false, weight: false });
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
  assert.deepEqual(e.rows[0].has, { feed: false, sleep: false, pee: false, poo: false, temp: false, weight: false });
});

test('아기가 늦게 태어나면 기간 선택 시작도 태어난 날로 잘려 평균이 나뉨', () => {
  const t0 = Math.floor((NOW + 9 * 3600e3) / DAY) * DAY - 9 * 3600e3;
  const b = [{ id: 'a', name: '하준', birth: t0 - 4 * DAY + 3600e3 }];
  const m = buildStats({ records: many(5).filter((r) => r.babyId === 'a'), babies: b, period: 'custom', custom: { from: t0 - 30 * DAY, to: t0 }, now: NOW });
  assert.equal(m.labelFrom, t0 - 4 * DAY);
  assert.equal(m.rows[0].feed[0].dailyMl, 600);
  assert.equal(m.rows[0].feed[0].maxMl, 600);
});
