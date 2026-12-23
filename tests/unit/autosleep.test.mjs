// 지난 기록 수면 채우기: 수유 사이 빈 시간만, 겹치거나 너무 짧고 긴 틈은 건너뜀
import test from 'node:test';
import assert from 'node:assert/strict';
import { sleepGaps } from '../../app/js/autosleep.js';

const M = 60000, H = 60 * M, T = Date.UTC(2026, 11, 20, 0, 0);
const r = (babyId, item, s, e = null, extra = {}) => ({ babyId, item, start: T + s, end: e === null ? null : T + e, deleted: false, ...extra });

test('수유 사이 빈 시간은 수면으로, 아기마다 따로', () => {
  const recs = [r('a', '분유', 0, 15 * M), r('a', '모유', 3 * H, 3 * H + 20 * M), r('b', '분유', 0, 10 * M), r('b', '분유', 2 * H, 2 * H + 10 * M), r('a', '소변', H)];
  const g = sleepGaps(recs, { now: T + 10 * H });
  assert.deepEqual(g.map((x) => [x.babyId, x.item, (x.start - T) / M, (x.end - T) / M]), [['a', '수면', 15, 180], ['b', '수면', 10, 120]]);
});

test('이미 수면이 겹치면, 10분보다 짧거나 8시간보다 길면, 지운 기록·앞으로의 시간은 건너뜀', () => {
  const recs = [
    r('a', '분유', 0, 15 * M), r('a', '수면', 30 * M, 2 * H), r('a', '분유', 3 * H, 3 * H + 10 * M), // 겹침
    r('a', '분유', 3 * H + 15 * M, 3 * H + 30 * M), // 5분 틈
    r('a', '분유', 13 * H, 13 * H + 10 * M), // 9시간 넘는 틈
    r('a', '분유', 15 * H, 15 * H + 10 * M, { deleted: true }),
    r('a', '분유', 30 * H, 30 * H + 10 * M), // now 뒤
  ];
  assert.deepEqual(sleepGaps(recs, { now: T + 20 * H }), []);
});
