import { test } from 'node:test';
import assert from 'node:assert/strict';
import * as S from '../../app/js/stats.js';

const K = (s) => Date.parse(s + ':00+09:00');
const DAY = 86400e3;
let n = 0;
const rec = (item, start, end = null, extra = {}) => ({ id: 'r' + n++, babyId: 'b1', item, start, end, ml: null, poo: null, value: null, memo: '', by: '엄마', created: start, updated: start, deleted: false, ...extra });

test('periodRange', () => {
  const now = K('2026-12-20T15:00');
  const end = K('2026-12-21T00:00');
  assert.deepEqual(S.periodRange('day', now), { from: K('2026-12-20T00:00'), to: end, prevFrom: K('2026-12-13T00:00'), prevTo: K('2026-12-20T00:00') });
  const m = S.periodRange('1m', now);
  assert.equal(m.to, end); assert.equal(m.from, end - 30 * DAY); assert.equal(m.prevTo, m.from); assert.equal(m.prevFrom, m.from - 30 * DAY);
  assert.equal(S.periodRange('3m', now).to - S.periodRange('3m', now).from, 91 * DAY);
  assert.equal(S.periodRange('6m', now).to - S.periodRange('6m', now).from, 182 * DAY);
  assert.equal(S.periodRange('1y', now).to - S.periodRange('1y', now).from, 365 * DAY);
});

test('daySummary / dialArcs: 자정 넘는 수면 (Review 2)', () => {
  const r = [rec('수면', K('2026-12-19T22:00'), K('2026-12-20T02:00'))];
  assert.equal(S.daySummary(r, 'b1', K('2026-12-19T00:00')).sleepMin, 120);
  assert.equal(S.daySummary(r, 'b1', K('2026-12-20T00:00')).sleepMin, 120);
  assert.deepEqual(S.dialArcs(r, 'b1', K('2026-12-20T00:00')).sleep, [[0, 2]]);
  assert.deepEqual(S.dialArcs(r, 'b1', K('2026-12-19T00:00')).sleep, [[22, 24]]);
});

test('daySummary 합산, 삭제 무시, 다른 아기 무시', () => {
  const d = K('2026-12-20T00:00');
  const r = [
    rec('분유', K('2026-12-20T08:00'), K('2026-12-20T08:20'), { ml: 120 }),
    rec('유축수유', K('2026-12-20T10:00'), K('2026-12-20T10:10'), { ml: 60 }),
    rec('모유', K('2026-12-20T12:00'), K('2026-12-20T12:15')),
    rec('분유', K('2026-12-20T14:00'), K('2026-12-20T14:20'), { ml: 999, deleted: true }),
    rec('분유', K('2026-12-20T15:00'), K('2026-12-20T15:20'), { ml: 999, babyId: 'b2' }),
    rec('소변', K('2026-12-20T09:00')), rec('대변', K('2026-12-20T09:30')),
    rec('수면', K('2026-12-20T13:00'), K('2026-12-20T14:30')),
  ];
  assert.deepEqual(S.daySummary(r, 'b1', d), { feedMl: 180, sleepMin: 90, pee: 1, poo: 1, diapers: 2 });
  assert.deepEqual(S.dialArcs(r, 'b1', d).feeds, [8, 10, 12]);
});

test('진행 중 수면은 now를 줄 때만 반영', () => {
  const r = [rec('수면', K('2026-12-20T10:00'))];
  const d = K('2026-12-20T00:00');
  assert.equal(S.daySummary(r, 'b1', d).sleepMin, 0);
  assert.equal(S.daySummary(r, 'b1', d, K('2026-12-20T11:30')).sleepMin, 90);
  assert.deepEqual(S.dialArcs(r, 'b1', d, K('2026-12-20T11:30')).sleep, [[10, 11.5]]);
});

test('feedStats: 30일 하루 분유 6번 x 120ml', () => {
  const from = K('2026-11-21T00:00'), to = from + 30 * DAY;
  const r = [];
  for (let d = 0; d < 30; d++) for (let i = 0; i < 6; i++) r.push(rec('분유', from + d * DAY + (2 + 4 * i) * 3600e3, from + d * DAY + (2 + 4 * i) * 3600e3 + 20 * 60e3, { ml: 120 }));
  assert.deepEqual(S.feedStats(r, 'b1', from, to), { dailyMl: 720, perFeedMl: 120, perDay: 6, gapMin: 240, breastMinPerDay: 0 });
});

test('feedStats: 모유는 시간만, 유축은 수유 아님', () => {
  const from = K('2026-12-20T00:00'), to = from + DAY;
  const r = [
    rec('분유', K('2026-12-20T06:00'), K('2026-12-20T06:20'), { ml: 100 }),
    rec('유축수유', K('2026-12-20T09:00'), K('2026-12-20T09:20'), { ml: 50 }),
    rec('모유', K('2026-12-20T12:00'), K('2026-12-20T12:30')),
    rec('유축', K('2026-12-20T13:00'), K('2026-12-20T13:20'), { ml: 500 }),
  ];
  const f = S.feedStats(r, 'b1', from, to);
  assert.equal(f.dailyMl, 150); assert.equal(f.perFeedMl, 75); assert.equal(f.perDay, 3);
  assert.equal(f.breastMinPerDay, 30); assert.equal(f.gapMin, 180);
});

test('sleepStats: 밤잠과 낮잠', () => {
  const from = K('2026-12-19T00:00'), to = from + 2 * DAY;
  const r = [
    rec('수면', K('2026-12-19T21:00'), K('2026-12-20T05:00')), // 8h 밤
    rec('수면', K('2026-12-20T13:00'), K('2026-12-20T14:00')), // 낮잠 60
    rec('수면', K('2026-12-20T16:00'), K('2026-12-20T16:30')), // 낮잠 30
    rec('수면', K('2026-12-20T19:30'), K('2026-12-20T20:30')), // 밤 1h
  ];
  const s = S.sleepStats(r, 'b1', from, to);
  assert.equal(s.dailyMin, Math.round((480 + 60 + 30 + 60) / 2));
  assert.equal(s.longestNightMin, 270); // 날마다 가장 긴 밤잠(480, 60)의 평균
  assert.equal(s.napCount, 1); assert.equal(s.napMin, 45);
  const single = S.sleepStats(r.slice(0, 1), 'b1', from, to);
  assert.equal(single.longestNightMin, 480);
  const o = S.sleepStats(r, 'b1', from, to, { night: { from: '22:00', to: '06:00' } });
  assert.equal(o.napCount, 2);
});

test('sleepStats: 낮 시작은 밤잠 아님, 02:00 시작은 밤잠', () => {
  const from = K('2026-12-20T00:00'), to = from + DAY;
  const s = S.sleepStats([rec('수면', K('2026-12-20T02:00'), K('2026-12-20T04:00')), rec('수면', K('2026-12-20T07:00'), K('2026-12-20T08:00'))], 'b1', from, to);
  assert.equal(s.longestNightMin, 120); assert.equal(s.napCount, 1); assert.equal(s.napMin, 60);
});

test('diaperStats 하루 평균 소수 1자리', () => {
  const from = K('2026-12-20T00:00'), to = from + 2 * DAY;
  const r = [rec('소변', from + 3600e3), rec('소변', from + 7200e3), rec('소변', from + DAY + 3600e3), rec('대변', from + 5e3)];
  assert.deepEqual(S.diaperStats(r, 'b1', from, to), { pee: 1.5, poo: 0.5 });
});

test('daily / movingAvg / bucketWeekly', () => {
  const from = K('2026-12-14T00:00'), to = from + 14 * DAY;
  const r = [];
  for (let d = 0; d < 14; d++) r.push(rec('분유', from + d * DAY + 3600e3, from + d * DAY + 7200e3, { ml: 100 + d }));
  const s = S.daily(r, 'b1', from, to, 'ml');
  assert.equal(s.length, 14); assert.deepEqual(s[0], { day: from, value: 100 }); assert.equal(s[13].value, 113);
  assert.equal(S.daily(r, 'b1', from, to, 'feeds')[3].value, 1);
  const ma = S.movingAvg(s, 7);
  assert.equal(ma.length, 14); assert.equal(ma[0].value, 100); assert.equal(ma[6].value, 103);
  const b = S.bucketWeekly(s);
  assert.deepEqual(b, [{ day: from, value: 103 }, { day: from + 7 * DAY, value: 110 }]);
});

test('daily sleep는 자정에서 나눔', () => {
  const from = K('2026-12-19T00:00'), to = from + 2 * DAY;
  const s = S.daily([rec('수면', K('2026-12-19T22:00'), K('2026-12-20T02:00'))], 'b1', from, to, 'sleep');
  assert.deepEqual(s.map((x) => x.value), [120, 120]);
});

test('change', () => {
  assert.deepEqual(S.change(780, 690), { pct: 13, up: true });
  assert.deepEqual(S.change(600, 800), { pct: 25, up: false });
  assert.deepEqual(S.change(5, 0), { pct: null, up: true });
  assert.deepEqual(S.change(0, 0), { pct: null, up: false });
});
