import { test } from 'node:test';
import assert from 'node:assert/strict';
import { TOGGLE_CASES } from '../shared/toggle-cases.mjs';
import { localToggle, validRange, wheelToMs } from '../../app/js/rules.js';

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

test('2분 안이라도 내가 시리로 시작한 것은 앱에서 끝남(남의 것만 보호)', () => {
  const open = { id: 'x', babyId: 'b1', item: '수면', start: 1000, end: null, deleted: false, by: '엄마(시리)' };
  const mine = localToggle([open], { babyId: 'b1', item: '수면', at: 31000, newId: 'n', by: '엄마' });
  assert.equal(mine.rec.end, 31000);
  const other = localToggle([open], { babyId: 'b1', item: '수면', at: 31000, newId: 'n', by: '아빠' });
  assert.equal(other.rec.end, null);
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

test('localToggle also: 수유 뒤 수면이 켜져 있으면 분유 시작이 진행 중 수면을 끝냄', () => {
  const sleep = { id: 's1', babyId: 'a', item: '수면', start: 1000, end: null, deleted: false, by: '엄마' };
  const off = localToggle([sleep], { babyId: 'a', item: '분유', at: 5000, newId: 'n1', by: '엄마' });
  assert.equal(off.ended.length, 0);
  const on = localToggle([sleep], { babyId: 'a', item: '분유', at: 5000, newId: 'n2', by: '엄마', also: ['수면'] });
  assert.deepEqual(on.ended.map((r) => [r.id, r.end]), [['s1', 5000]]);
});
