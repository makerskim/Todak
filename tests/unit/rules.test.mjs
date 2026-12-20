import { test } from 'node:test';
import assert from 'node:assert/strict';
import { TOGGLE_CASES } from '../shared/toggle-cases.mjs';
import { localToggle, overdue, validRange, wheelToMs } from '../../app/js/rules.js';

const K = (s) => Date.parse(s + ':00+09:00');
const MIN = 60000;

for (const c of TOGGLE_CASES) {
  test(`localToggle 표: ${c.name}`, () => {
    const records = JSON.parse(JSON.stringify(c.existing));
    const snapshot = JSON.stringify(records);
    const r = localToggle(records, { ...c.op, by: c.me });
    assert.equal(!!r.created, c.expect.created);
    for (const [k, v] of Object.entries(c.expect.rec)) assert.equal(r.rec[k], v, k);
    assert.deepEqual(r.ended.map((e) => ({ id: e.id, end: e.end })), c.expect.ended);
    assert.equal(JSON.stringify(records), snapshot, '입력 불변');
  });
}

test('localToggle 새 기록 칸', () => {
  const r = localToggle([], { babyId: 'b1', item: '분유', at: 5, newId: 'n', by: '엄마' });
  assert.deepEqual(r.created, { id: 'n', babyId: 'b1', item: '분유', start: 5, end: null, ml: null, poo: null, value: null, memo: '', by: '엄마', created: 5, updated: 5, deleted: false });
  assert.equal(r.rec, r.created);
});

test('localToggle 삭제된 진행 중 기록은 무시', () => {
  const r = localToggle([{ id: 'x', babyId: 'b1', item: '수면', start: 1, end: null, deleted: true, by: '엄마' }], { babyId: 'b1', item: '수면', at: 1e6, newId: 'n', by: '엄마' });
  assert.equal(r.created.id, 'n');
});

test('overdue', () => {
  const now = K('2026-12-20T12:00');
  assert.equal(overdue({ item: '분유', start: now - 61 * MIN, end: null }, now), true);
  assert.equal(overdue({ item: '분유', start: now - 59 * MIN, end: null }, now), false);
  assert.equal(overdue({ item: '모유', start: now - 60 * MIN, end: null }, now), true);
  assert.equal(overdue({ item: '수면', start: now - 479 * MIN, end: null }, now), false);
  assert.equal(overdue({ item: '수면', start: now - 480 * MIN, end: null }, now), true);
  assert.equal(overdue({ item: '수면', start: now - 900 * MIN, end: now }, now), false);
  assert.equal(overdue({ item: '소변', start: now - 900 * MIN, end: null }, now), false);
});

test('validRange (Review 5)', () => {
  assert.equal(validRange(K('2026-12-20T20:06'), K('2026-12-20T18:30')), false);
  assert.equal(validRange(K('2026-12-20T18:30'), K('2026-12-20T20:06')), true);
  assert.equal(validRange(K('2026-12-20T18:30'), K('2026-12-20T18:30')), true);
  assert.equal(validRange(0, 16 * 60 * MIN), true);
  assert.equal(validRange(0, 16 * 60 * MIN + 1), false);
});

test('wheelToMs (Review 5)', () => {
  const a = K('2026-12-19T23:50');
  assert.equal(wheelToMs(a, 0, 10, { after: a }), K('2026-12-20T00:10'));
  assert.equal(wheelToMs(a, 23, 55, { after: a }), K('2026-12-19T23:55'));
  assert.equal(wheelToMs(a, 8, 5), K('2026-12-19T08:05'));
});
