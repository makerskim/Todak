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

test('splitSleep: 지난 수유를 넣으면 겹친 수면을 나눔(진행 중·끝난 수면·수유 중 시작), 다른 아기·지운 것·맞닿은 것은 그대로', async () => {
  const { splitSleep } = await import('../../app/js/rules.js');
  const z = (id, start, end, x = {}) => ({ id, babyId: 'b1', item: '수면', start, end, deleted: false, ...x });
  const go = (...rs) => splitSleep(rs, 'b1', 100, 130, 500, ['분유', '모유', '유축수유']);
  assert.deepEqual(go(z('a', 10, null)), { patches: [{ id: 'a', patch: { end: 100 }, before: { end: null } }], adds: [{ start: 130, end: null }] });
  assert.deepEqual(go(z('a', 10, 200)), { patches: [{ id: 'a', patch: { end: 100 }, before: { end: 200 } }], adds: [{ start: 130, end: 200 }] });
  assert.deepEqual(go(z('a', 10, 120)), { patches: [{ id: 'a', patch: { end: 100 }, before: { end: 120 } }], adds: [{ start: 130, end: null }] });
  assert.deepEqual(go(z('a', 110, null)), { patches: [{ id: 'a', patch: { start: 130 }, before: { start: 110 } }], adds: [] });
  assert.deepEqual(go(z('a', 10, 100), z('b', 130, null), z('c', 105, 120), z('d', 10, null, { babyId: 'b2' }), z('e', 10, null, { deleted: true })), { patches: [], adds: [] });
  // 자던 기록이 없고 이 수유가 마지막 → 끝난 시각부터 수면 시작(넣은 수유 자신은 안 셈)
  const f = (id, start, end) => z(id, start, end, { item: '분유' });
  const begin = { patches: [], adds: [{ start: 130, end: null }] }, none = { patches: [], adds: [] };
  assert.deepEqual(go(f('me', 100, 130), z('a', 10, 90), f('old', 5, 9), z('d', 140, null, { babyId: 'b2' })), begin);
  // 뒤에 다른 수유·수면이 있거나, 수유가 진행 중이거나, 하루가 지났으면 시작 안 함
  for (const r of [f('n', 200, 230), z('n', 200, 210), f('n', 90, null), f('n', 200, null)]) assert.deepEqual(go(f('me', 100, 130), r), none);
  assert.deepEqual(splitSleep([], 'b1', 100, 130, 130 + 24 * 3600e3, []), none);
});
