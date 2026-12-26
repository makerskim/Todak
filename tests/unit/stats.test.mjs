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
  assert.deepEqual(S.dialArcs(r, 'b1', K('2026-12-20T00:00')).sleep.map((x) => x.slice(0, 2)), [[0, 2]]);
  assert.deepEqual(S.dialArcs(r, 'b1', K('2026-12-19T00:00')).sleep.map((x) => x.slice(0, 2)), [[22, 24]]);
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
  assert.deepEqual(S.daySummary(r, 'b1', d), { feeds: 3, perFeedMl: 90, perSleepMin: 90, diaperGapMin: 30, feedMl: 180, sleepMin: 90, pee: 1, poo: 1, diapers: 2 });
  assert.deepEqual(S.dialArcs(r, 'b1', d).feeds.map((x) => x[0]), [8, 10, 12]);
});

test('진행 중 수면은 now를 줄 때만 반영', () => {
  const r = [rec('수면', K('2026-12-20T10:00'))];
  const d = K('2026-12-20T00:00');
  assert.equal(S.daySummary(r, 'b1', d).sleepMin, 0);
  assert.equal(S.daySummary(r, 'b1', d, K('2026-12-20T11:30')).sleepMin, 90);
  assert.deepEqual(S.dialArcs(r, 'b1', d, K('2026-12-20T11:30')).sleep.map((x) => x.slice(0, 2)), [[10, 11.5]]);
});

test('feedStats: 30일 하루 분유 6번 x 120ml', () => {
  const from = K('2026-11-21T00:00'), to = from + 30 * DAY;
  const r = [];
  for (let d = 0; d < 30; d++) for (let i = 0; i < 6; i++) r.push(rec('분유', from + d * DAY + (2 + 4 * i) * 3600e3, from + d * DAY + (2 + 4 * i) * 3600e3 + 20 * 60e3, { ml: 120 }));
  assert.deepEqual(S.feedStats(r, 'b1', from, to), { maxMl: 720, mlTotal: 21600, dailyMl: 720, perFeedMl: 120, perDay: 6, gapMin: 240, breastMinPerDay: 0 });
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
  assert.deepEqual(S.diaperStats(r, 'b1', from, to), { pee: 1.5, poo: 0.5, peeMax: 2, pooMax: 1, diapers: 2, diapersMax: 3, diapersSum: 4, gapMin: 500, peeSum: 3, pooSum: 1, days: 2 }); // 기저귀 = 소변 + 대변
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

test('periodRange: 1주 7일, 기간(직접 고름)은 끝 날 포함, 비교는 바로 앞 같은 길이', () => {
  const now = K('2026-12-21T15:00');
  const w = S.periodRange('1w', now);
  assert.equal(w.from, K('2026-12-15T00:00')); assert.equal(w.to, K('2026-12-22T00:00')); assert.equal(w.prevFrom, K('2026-12-08T00:00'));
  const c = S.periodRange('custom', now, { from: K('2026-12-01T13:00'), to: K('2026-12-21T02:00') });
  assert.equal(c.from, K('2026-12-01T00:00')); assert.equal(c.to, K('2026-12-22T00:00'));
  assert.equal(c.to - c.from, 21 * DAY); assert.equal(c.prevTo, c.from); assert.equal(c.prevFrom, c.from - 21 * DAY);
});

test('customError: 끝이 시작보다 앞이면 order, 366일 넘으면 long, 366일까지는 통과', () => {
  const a = K('2026-01-01T00:00');
  assert.equal(S.customError(a, a), null);
  assert.equal(S.customError(a, a - DAY), 'order');
  assert.equal(S.customError(a, a + 365 * DAY), null); // 366일째
  assert.equal(S.customError(a, a + 366 * DAY), 'long');
});

test('하루 최대: 분유 ml, 수면 분, 소변·대변 횟수, 밤잠 최장(한 번)', () => {
  const from = K('2026-12-18T00:00'), to = from + 3 * DAY;
  const r = [
    rec('분유', from + 3600e3, from + 3700e3, { ml: 100 }), rec('분유', from + 7200e3, null, { ml: 80 }),
    rec('분유', from + DAY + 3600e3, null, { ml: 90 }),
    rec('수면', from + 2 * 3600e3, from + 5 * 3600e3), rec('수면', from + DAY + 20 * 3600e3, from + DAY + 27 * 3600e3), // 7시간, 자정 넘김
    rec('소변', from + 1e3), rec('소변', from + 2e3), rec('소변', from + DAY + 1e3), rec('대변', from + 2 * DAY + 1e3),
  ];
  const f = S.feedStats(r, 'b1', from, to), sl = S.sleepStats(r, 'b1', from, to), d = S.diaperStats(r, 'b1', from, to);
  assert.equal(f.maxMl, 180);
  assert.equal(sl.maxMin, 240); // 12/18: 180분, 12/19: 240분(밤 20시~24시), 12/20: 180분
  assert.equal(sl.nightMaxMin, 420);
  assert.equal(d.peeMax, 2); assert.equal(d.pooMax, 1);
});

test('tempStats: 최고·최저·마지막, 38.0 이상은 반올림한 값으로 셈(37.96 → 38.0 포함, 37.94 제외)', () => {
  const from = K('2026-12-01T00:00'), to = from + 20 * DAY;
  const r = [
    rec('체온', from + 1 * DAY, null, { value: 38.4 }), rec('체온', from + 2 * DAY, null, { value: 37.96 }),
    rec('체온', from + 3 * DAY, null, { value: 37.94 }), rec('체온', from + 5 * DAY, null, { value: 36.5 }),
    rec('체온', from + 4 * DAY, null, { value: 37.2, deleted: true }), rec('체온', from + 6 * DAY, null, { value: null }),
  ];
  const t = S.tempStats(r, 'b1', from, to);
  assert.deepEqual({ ...t, maxAt: 0 }, { count: 4, max: 38.4, min: 36.5, last: 36.5, maxAt: 0, fever: 2 });
  assert.equal(t.maxAt, from + DAY);
  assert.equal(S.tempStats(r, 'b1', from + 10 * DAY, to), null);
  assert.equal(S.tempStats([], 'b1', from, to), null);
});

test('weightStats: 처음 → 마지막, 늘어난 g, 하루 평균(처음~마지막 날 수로), 하나뿐이면 perDay null', () => {
  const from = K('2026-11-22T00:00'), to = from + 30 * DAY;
  const r = [rec('체중', from + 3600e3, null, { value: 4.62 }), rec('체중', from + 29 * DAY + 3600e3, null, { value: 5.24 }), rec('체중', from + 10 * DAY, null, { value: 4.9 })];
  assert.deepEqual(S.weightStats(r, 'b1', from, to), { count: 3, first: 4.62, last: 5.24, gain: 620, perDay: 21 });
  assert.deepEqual(S.weightStats([r[0]], 'b1', from, to), { count: 1, first: 4.62, last: 4.62, gain: 0, perDay: null });
  assert.equal(S.weightStats(r, 'b1', to, to + DAY), null);
  const loss = S.weightStats([rec('체중', from, null, { value: 5 }), rec('체중', from + 2 * DAY, null, { value: 4.9 })], 'b1', from, to);
  assert.equal(loss.gain, -100); assert.equal(loss.perDay, -50);
});

test('valueDays: 체온은 그날 최고, 체중은 그날 마지막, 값 있는 날만', () => {
  const from = K('2026-12-01T00:00'), to = from + 5 * DAY;
  const t = [rec('체온', from + 3600e3, null, { value: 36.8 }), rec('체온', from + 7200e3, null, { value: 37.5 }), rec('체온', from + 2 * DAY, null, { value: 37 })];
  assert.deepEqual(S.valueDays(t, 'b1', '체온', from, to), [{ day: from, value: 37.5 }, { day: from + 2 * DAY, value: 37 }]);
  const w = [rec('체중', from + 3600e3, null, { value: 4.5 }), rec('체중', from + 7200e3, null, { value: 4.52 })];
  assert.deepEqual(S.valueDays(w, 'b1', '체중', from, to), [{ day: from, value: 4.52 }]);
});

test('기록이 없으면 모든 통계가 0·null, NaN 없음', () => {
  const from = K('2026-12-01T00:00'), to = from + 7 * DAY;
  const all = [S.feedStats([], 'b1', from, to), S.sleepStats([], 'b1', from, to), S.diaperStats([], 'b1', from, to)];
  assert.equal(JSON.stringify(all).includes('null') || JSON.stringify(all).includes('NaN'), false);
  assert.equal(S.feedStats([], 'b1', from, to).maxMl, 0);
});

test('weightStats: 키몸무게(예전 기록)의 값도 체중으로, 숫자 글자도 허용, 값 없는 것은 제외', () => {
  const from = K('2026-11-22T00:00'), to = from + 30 * DAY;
  const r = [rec('키몸무게', from + 3600e3, null, { value: '4.50' }), rec('체중', from + 10 * DAY, null, { value: 4.8 }), rec('키몸무게', from + 11 * DAY, null, { value: '' }), rec('키', from + 12 * DAY, null, { value: 55 })];
  assert.deepEqual(S.weightStats(r, 'b1', from, to), { count: 2, first: 4.5, last: 4.8, gain: 300, perDay: 30 });
  assert.deepEqual(S.valueDays(r, 'b1', '체중', from, to).map((p) => p.value), [4.5, 4.8]);
});

test('기저귀: 15분 안의 소변·대변은 몇 개든 1회, 15분 넘으면 따로, 자정에 걸친 짝은 먼저 적은 날에', () => {
  const d = K('2026-12-20T00:00'), M = 60e3;
  const r = [
    rec('소변', d + 60 * M), rec('대변', d + 60 * M + 3e3), // 함께 = 1
    rec('대변', d + 120 * M), rec('소변', d + 135 * M), // 딱 15분 = 1
    rec('소변', d + 200 * M), rec('대변', d + 216 * M), // 16분 = 2
    rec('소변', d + 300 * M), rec('소변', d + 301 * M), rec('대변', d + 302 * M), // 소변 둘 + 대변 하나 = 1
    rec('소변', d + DAY - 2 * M), rec('대변', d + DAY + M), // 자정에 걸침 = 첫날 1
  ];
  assert.equal(S.daySummary(r, 'b1', d).diapers, 6);
  assert.equal(S.daySummary(r, 'b1', d + DAY).diapers, 0);
  assert.equal(S.daySummary(r, 'b1', d + DAY).poo, 1);
  const s = S.diaperStats(r, 'b1', d, d + 2 * DAY);
  assert.deepEqual([s.diapersSum, s.diapersMax, s.peeSum, s.pooSum], [6, 6, 6, 5]);
  assert.deepEqual(S.daily(r, 'b1', d, d + 2 * DAY, 'diapers').map((p) => p.value), [6, 0]);
});

test('함께 저장된 대변·소변 찾기: 같은 시각·같은 아기만, 지운 것은 뺌', () => {
  const t = K('2026-12-20T10:00'), poo = rec('대변', t), pee = rec('소변', t);
  assert.equal(S.diaperMate([poo, pee], poo), pee);
  assert.equal(S.diaperMate([poo, pee], pee), poo);
  assert.equal(S.diaperMate([poo, { ...pee, deleted: true }], poo), null);
  assert.equal(S.diaperMate([poo, { ...pee, babyId: 'b2' }], poo), null);
  assert.equal(S.diaperMate([poo, rec('소변', t + 60e3)], poo), null);
  assert.equal(S.pairedPee([poo, pee], 'b1', t + 15 * 60e3), pee);
  assert.equal(S.pairedPee([poo, pee], 'b1', t + 16 * 60e3), null);
  assert.equal(S.nearDiaper([pee], 'b1', '소변', t - 15 * 60e3).length, 1);
});

test('1회 평균: 수면은 끝난 것만, 없으면 null · 기저귀 간격은 15분 안을 한 번으로', () => {
  const d = K('2026-12-20T00:00');
  const r = [rec('수면', K('2026-12-20T01:00'), K('2026-12-20T03:00')), rec('수면', K('2026-12-20T05:00'), K('2026-12-20T06:00')), rec('수면', K('2026-12-20T08:00'), null),
    rec('소변', K('2026-12-20T02:00')), rec('대변', K('2026-12-20T02:10')), rec('소변', K('2026-12-20T05:00'))];
  const x = S.daySummary(r, 'b1', d, K('2026-12-20T09:00'));
  assert.equal(x.perSleepMin, 90); assert.equal(x.sleepMin, 240); assert.equal(x.diaperGapMin, 180); assert.equal(x.perFeedMl, null);
  const st = S.sleepStats(r, 'b1', d, d + DAY, {});
  assert.equal(st.perSleepMin, 90); assert.equal(st.perDay, 2);
  assert.equal(S.daySummary([], 'b1', d, d).diaperGapMin, null);
});
