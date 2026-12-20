import test from 'node:test';
import assert from 'node:assert/strict';
import { buildStats, rangeLabel, vs } from '../../app/js/screens/stats-data.js';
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

test('1년치 쌍둥이 약 7천 건: 한 번 계산이 빠르고, 추세선은 주별 53점, 목록은 365일', () => {
  const records = many(365);
  assert.ok(records.length > 6900, String(records.length));
  const t = Date.now();
  const m = buildStats({ records, babies, period: '1y', now: NOW });
  const ms = Date.now() - t;
  assert.ok(ms < 2500, `계산 ${ms}ms`);
  assert.equal(m.rows[0].trend.feed.length, 53);
  assert.equal(m.rows[0].days.length, 365);
  assert.equal(m.rows[0].days[0].day, periodRange('1y', NOW).to - DAY); // 최근이 위
});

test('값은 stats.js 를 그대로 부름, 이전이 0 이면 pct null, 기록 없는 종류는 has=false', () => {
  const records = many(40).filter((r) => r.item !== '수면');
  const m = buildStats({ records, babies, period: '1m', now: NOW });
  const r = periodRange('1m', NOW);
  assert.deepEqual(m.rows[0].feed[0], feedStats(records, 'a', r.from, r.to));
  assert.deepEqual(m.rows[0].has, { feed: true, sleep: false, diaper: true });
  assert.equal(vs(5, 0).pct, null);
  assert.equal(vs(110, 100).pct, 10);
  const day = buildStats({ records, babies, period: 'day', now: NOW });
  assert.equal(day.rows[0].days.length, 7);
  assert.equal(day.rows[0].trend.feed.length, 14);
  assert.equal(rangeLabel(r), '11.21 – 12.20');
  assert.equal(rangeLabel(periodRange('day', NOW)), '12.20');
});
