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
  // 표는 분으로 적고, 계산은 ms 로
  const x60 = (o, k) => Object.fromEntries(Object.entries(o).map(([n, v]) => [n, typeof v === 'number' ? v * k : v && typeof v === 'object' ? x60(v, k) : v]));
  const go = (...rs) => { const p = splitSleep(rs.map((r) => x60(r, 60e3)), 'b1', 100 * 60e3, 130 * 60e3, 500 * 60e3, ['분유', '모유', '유축수유']); return { patches: p.patches.map((c) => x60(c, 1 / 60e3)), adds: p.adds.map((c) => x60(c, 1 / 60e3)) }; };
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

test('moveSleep: 수유 시간을 고치면 앞뒤 수면이 따라감, 다른 때로 옮기면 원래 자리는 잇고 새 자리에서 나눔', async () => {
  const { moveSleep } = await import('../../app/js/rules.js');
  const M = 60e3, F = ['분유', '모유', '유축수유'];
  const r = (id, a, b, x = {}) => ({ id, babyId: 'b1', item: '수면', start: a * M, end: b === null ? null : b * M, deleted: false, ...x });
  const f = (id, a, b) => r(id, a, b, { item: '분유' });
  // 결과를 수면 목록(분)으로 풀어 봄
  const go = (rs, old, a, b, now = 1000) => {
    const next = { ...old, start: a * M, end: b === null ? null : b * M };
    const p = moveSleep([...rs, next], old, next, now * M, F);
    const m = new Map(rs.filter((x) => x.item === '수면' && x.babyId === 'b1').map((x) => [x.id, { ...x }]));
    for (const c of p.patches) Object.assign(m.get(c.id), c.patch);
    for (const id of p.removes) m.delete(id);
    p.adds.forEach((x, i) => m.set('new' + i, x));
    return [...m].map(([id, x]) => [id, x.start / M, x.end === null ? null : x.end / M]).sort((x, y) => x[1] - y[1]);
  };
  const old = f('me', 200, 230), A = r('A', 100, 200), B = r('B', 230, null);
  assert.deepEqual(go([A, B], old, 200, 245), [['A', 100, 200], ['B', 245, null]]); // 종료를 늦춤
  assert.deepEqual(go([A, B], old, 190, 220), [['A', 100, 190], ['B', 220, null]]); // 당김
  assert.deepEqual(go([A, B], old, 210, 230), [['A', 100, 210], ['B', 230, null]]); // 시작만 늦춤
  assert.deepEqual(go([A, B], old, 400, 420), [['A', 100, 400], ['B', 420, null]]); // 멀리
  assert.deepEqual(go([A, B], old, 50, 80), [['A', 100, null]]); // 앞으로 아예 빼면 잠은 이어짐
  assert.deepEqual(go([A, r('B', 230, 300)], old, 200, 310), [['A', 100, 200]]); // 뒤 수면을 다 덮음
  assert.deepEqual(go([B], old, 200, 250), [['B', 250, null]]);
  assert.deepEqual(go([B], old, 190, 215), [['B', 215, null]]);
  assert.deepEqual(go([A], old, 210, 230), [['A', 100, 210]]);
  assert.deepEqual(go([A], old, 180, 230), [['A', 100, 180]]);
  // 사이에 다른 수유가 있으면 그 위로 늘리지 않음
  assert.deepEqual(go([A, f('o', 205, 215)], old, 220, 240), [['A', 100, 200], ['new0', 240, null]]);
  // 다른 수면과 겹치는 곳으로 옮기면 거기도 나눔, 다른 아기는 그대로
  assert.deepEqual(go([r('C', 300, 400), r('X', 300, 400, { babyId: 'b2' })], old, 340, 360), [['C', 300, 340], ['new0', 360, 400]]);
  // 안 바뀜·미래·끝이 앞섬은 아무것도 안 함
  assert.deepEqual(go([A, B], old, 200, 230), [['A', 100, 200], ['B', 230, null]]);
  assert.deepEqual(go([A, B], old, 200, 250, 240), [['A', 100, 200], ['B', 230, null]]);
  // 진행 중이던 수유: 시작만 고치면 앞 수면만, 끝을 넣으면 마지막이라 수면 시작
  const on = f('me', 200, null);
  assert.deepEqual(go([A], on, 190, null), [['A', 100, 190]]);
  assert.deepEqual(go([A], on, 200, 230), [['A', 100, 200], ['new0', 230, null]]);
  // 뒤 수면이 없는 마지막 수유: 끝을 고치면 그 끝부터 수면, 시작만 고치거나 뒤에 다른 기록이 있으면 안 만듦
  assert.deepEqual(go([], old, 200, 240), [['new0', 240, null]]);
  assert.deepEqual(go([], old, 190, 230), []);
  assert.deepEqual(go([f('n', 300, 310)], old, 200, 240), []);
  assert.deepEqual(go([r('Z', 260, 300)], old, 200, 240), [['Z', 260, 300]]);
  assert.deepEqual(go([], old, 200, 240, 240 + 24 * 60), []); // 하루 지난 수유
});

test('joinSleep: 수유를 지우면 앞뒤 수면을 하나로, 한쪽만 있거나 그 자리에 다른 기록이 있으면 그대로', async () => {
  const { joinSleep } = await import('../../app/js/rules.js');
  const M = 60e3, F = ['분유', '모유', '유축수유'];
  const r = (id, a, b, x = {}) => ({ id, babyId: 'b1', item: '수면', start: a * M, end: b === null ? null : b * M, deleted: false, ...x });
  const f = (id, a, b) => r(id, a, b, { item: '분유' });
  const go = (rs, feed) => joinSleep(rs, feed, F), none = { patches: [], removes: [], adds: [] };
  const me = f('me', 200, 230), A = r('A', 100, 200), B = r('B', 230, null);
  const joined = (end) => ({ patches: [{ id: 'A', patch: { end }, before: { end: 200 * M } }], removes: ['B'], adds: [] });
  assert.deepEqual(go([A, B, { ...me, deleted: true }], me), joined(null));
  assert.deepEqual(go([A, r('B', 230, 300), f('n', 300, 320)], me), joined(300 * M));
  assert.deepEqual(go([A], me), none);
  assert.deepEqual(go([B], me), { patches: [], removes: ['B'], adds: [] }); // 이 수유로 저절로 시작된 수면
  assert.deepEqual(go([r('B', 230, 300)], me), none);
  assert.deepEqual(go([B, f('dup', 200, 230)], me), none);
  assert.deepEqual(go([A, B, f('dup', 200, 230)], me), none); // 같은 시각에 두 번 적은 수유 하나를 지움
  assert.deepEqual(go([A, r('B', 230, null, { babyId: 'b2' })], me), none);
  // 잘못 눌러 진행 중인 수유를 지움 → 자던 수면이 이어짐, 뒤에 다른 기록이 있으면 그대로
  const on = f('me', 200, null);
  assert.deepEqual(go([A], on), { patches: [{ id: 'A', patch: { end: null }, before: { end: 200 * M } }], removes: [], adds: [] });
  assert.deepEqual(go([A, f('n', 250, 260)], on), none);
});

test('reopenFeed: 시리가 수유를 끝내며 시작한 수면을 바로 지우면 그 수유가 다시 진행 중', async () => {
  const { reopenFeed } = await import('../../app/js/rules.js');
  const M = 60e3, F = ['분유', '모유', '유축수유'];
  const r = (id, a, b, x = {}) => ({ id, babyId: 'b1', item: '수면', start: a * M, end: b === null ? null : b * M, ml: null, by: '아빠', deleted: false, ...x });
  const feed = r('f', 100, 109, { item: '분유', ml: 70 }), z = r('z', 109, null, { by: '아빠(시리)' });
  const n = (rs, s = z, now = 110) => reopenFeed(rs, s, now * M, F).patches;
  assert.deepEqual(n([feed, r('A', 10, 100)]), [{ id: 'f', patch: { end: null, ml: null }, before: { end: 109 * M, ml: 70 } }]);
  assert.deepEqual(n([feed], { ...z, by: '아빠' }), []); // 앱에서 시작한 수면
  assert.deepEqual(n([feed], z, 120), []); // 한참 뒤에 지움
  assert.deepEqual(n([feed], { ...z, end: 115 * M }), []); // 이미 끝난 수면
  assert.deepEqual(n([{ ...feed, start: 109 * M }]), []);
  assert.deepEqual(n([{ ...feed, created: 109 * M }]), []); // 시리가 새로 적은 수유(만든 때 = 끝)
  assert.deepEqual(n([{ ...feed, babyId: 'b2' }]), []);
  assert.deepEqual(n([feed, r('g', 109.5, null, { item: '모유' })]), []); // 그 사이 다른 수유
});

test('fitSleep: 수면을 직접 고치면 걸친 수유는 물러나고, 덮은 수유는 빼고 나눔, 줄이면 그대로', async () => {
  const { fitSleep } = await import('../../app/js/rules.js');
  const M = 60e3, F = ['분유', '모유', '유축수유'];
  const r = (id, a, b, x = {}) => ({ id, babyId: 'b1', item: '수면', start: a * M, end: b === null ? null : b * M, deleted: false, ...x });
  const f = (id, a, b, x = {}) => r(id, a, b, { item: '분유', ...x });
  const go = (rs, old, a, b, now = 1000) => {
    const next = { ...old, start: a * M, end: b === null ? null : b * M };
    const all = [...rs, next], p = fitSleep(all, old, next, now * M, F);
    const m = new Map(all.map((x) => [x.id, { ...x }]));
    for (const c of p.patches) Object.assign(m.get(c.id), c.patch);
    for (const id of p.removes) m.delete(id);
    p.adds.forEach((x, i) => m.set('new' + i, x));
    // 되돌리면 처음과 같아야 함
    const back = new Map(all.map((x) => [x.id, { ...x, ...(p.patches.find((c) => c.id === x.id)?.patch || {}) }]));
    for (const c of p.patches) Object.assign(back.get(c.id), c.before);
    assert.deepEqual([...back.values()], all);
    return [...m].map(([id, x]) => [id, x.start / M, x.end === null ? null : x.end / M]).sort((x, y) => x[1] - y[1]);
  };
  const A = r('A', 100, 200), me = f('F', 200, 230), B = r('B', 230, null);
  assert.deepEqual(go([me, B], A, 100, 210), [['A', 100, 210], ['F', 210, 230], ['B', 230, null]]); // 끝을 늦춰 수유 시작에 걸침
  assert.deepEqual(go([A, me], B, 220, null), [['A', 100, 200], ['F', 200, 220], ['B', 220, null]]); // 시작을 당겨 수유 끝에 걸침
  assert.deepEqual(go([me, B], A, 100, 180), [['A', 100, 180], ['F', 200, 230], ['B', 230, null]]); // 줄임 = 깨어 있던 시간
  assert.deepEqual(go([A, me], B, 250, null), [['A', 100, 200], ['F', 200, 230], ['B', 250, null]]);
  assert.deepEqual(go([me], A, 100, 300), [['A', 100, 200], ['F', 200, 230], ['new0', 230, 300]]); // 수유를 덮음
  assert.deepEqual(go([me, B], A, 100, 300), [['A', 100, 200], ['F', 200, 230], ['B', 230, null]]); // 뒤 수면이 이미 있음
  assert.deepEqual(go([A, me], B, 190, null), [['A', 100, 200], ['F', 200, 230], ['B', 230, null]]);
  assert.deepEqual(go([me, r('B', 230, 260)], A, 100, 300), [['A', 100, 200], ['F', 200, 230], ['B', 230, 300]]); // 뒤 수면을 늘림
  assert.deepEqual(go([me, f('G', 300, 330)], A, 100, null), [['A', 100, 200], ['F', 200, 230], ['new0', 230, 300], ['G', 300, 330], ['new1', 330, null]]);
  assert.deepEqual(go([me, f('dup', 200, 230)], A, 100, 300), [['A', 100, 200], ['F', 200, 230], ['dup', 200, 230], ['new0', 230, 300]]); // 같은 수유 둘
  // 원래 겹쳐 있던 수면을 줄여도 수유는 그대로(끝·시작·양쪽·진행 중을 끝냄), 한쪽만 줄이고 한쪽은 늘리면 늘린 쪽만 맞춤
  const W = r('W', 100, 300);
  assert.deepEqual(go([me], W, 100, 210), [['W', 100, 210], ['F', 200, 230]]);
  assert.deepEqual(go([me], W, 220, 300), [['F', 200, 230], ['W', 220, 300]]);
  assert.deepEqual(go([me], W, 150, 280), [['W', 150, 280], ['F', 200, 230]]);
  assert.deepEqual(go([me], r('W', 100, null), 100, 215), [['W', 100, 215], ['F', 200, 230]]);
  assert.deepEqual(go([f('E', 80, 95), me], W, 90, 210), [['E', 80, 90], ['W', 90, 210], ['F', 200, 230]]);
  // 다른 수면과 겹침
  assert.deepEqual(go([r('C', 220, 300)], A, 100, 250), [['A', 100, 250], ['C', 250, 300]]);
  assert.deepEqual(go([r('C', 220, 240)], A, 100, 250), [['A', 100, 250]]);
  assert.deepEqual(go([r('Z', 50, 90)], A, 80, 200), [['Z', 50, 80], ['A', 80, 200]]);
  // 1분 안 겹침, 다른 아기, 지운 것, 소변, 미래, 안 바뀜은 그대로
  assert.deepEqual(go([f('F', 199.5, 230)], A, 110, 200), [['A', 110, 200], ['F', 199.5, 230]]);
  assert.deepEqual(go([f('F', 200, 230, { babyId: 'b2' }), f('D', 200, 230, { deleted: true }), r('p', 205, null, { item: '소변' })], A, 100, 210), [['A', 100, 210], ['F', 200, 230], ['D', 200, 230], ['p', 205, null]]);
  assert.deepEqual(go([me], A, 100, 210, 205), [['A', 100, 210], ['F', 200, 230]]);
  assert.deepEqual(go([f('F', 150, 230)], A, 100, 200), [['A', 100, 200], ['F', 150, 230]]);
});

test('clash: 같은 아기의 수유끼리·수면끼리 겹치거나 같은 분에 시작하면 찾음', async () => {
  const { clash } = await import('../../app/js/rules.js');
  const M = 60e3, F = ['분유', '모유', '유축수유'];
  const r = (id, item, a, b, x = {}) => ({ id, babyId: 'b1', item, start: a * M, end: b === null ? null : b * M, deleted: false, ...x });
  const has = (rs, n) => clash(rs, n, F)?.id ?? null;
  const f = r('f', '분유', 100, 120);
  assert.equal(has([f], r('', '분유', 100, 100)), 'f');
  assert.equal(has([f], r('', '모유', 110, 130)), 'f');
  assert.equal(has([f], r('', '분유', 120, 130)), null); // 맞닿은 것
  assert.equal(has([f], r('f', '분유', 105, 125)), null); // 자기 자신
  assert.equal(has([f], r('', '수면', 100, 130)), null);
  assert.equal(has([f], r('', '수면', 105, 115)), 'f'); // 수유 안에 든 수면
  assert.equal(has([r('z', '수면', 105, 110)], f), 'z');
  assert.equal(has([f], r('', '분유', 100, 120, { babyId: 'b2' })), null);
  assert.equal(has([{ ...f, deleted: true }], r('', '분유', 100, 120)), null);
  assert.equal(has([r('p', '유축수유', 50, null)], r('', '분유', 100, 120)), null); // 시각만 있는 기록은 진행 중이 아님
  assert.equal(has([r('o', '모유', 90, null)], r('', '분유', 100, 120)), 'o');
  assert.equal(has([r('z', '수면', 10, 90)], r('', '수면', 50, 100)), 'z');
  assert.equal(has([f], r('', '소변', 100, null)), null);
  const z = r('z', '수면', 10, 90), fit = (n) => clash([z], n, F, true)?.id ?? null;
  assert.deepEqual([fit(r('', '수면', 50, 100)), fit(r('', '수면', 20, 80))], [null, 'z']); // 걸친 것은 저절로, 통째로 덮인 것은 물음
});

test('splitSleep: 1분이 안 되는 자투리 잠은 남기지 않음', async () => {
  const { splitSleep } = await import('../../app/js/rules.js');
  const M = 60e3, r = (a, b) => ({ id: 'z', babyId: 'b1', item: '수면', start: a * M, end: b === null ? null : b * M, deleted: false });
  const go = (z) => splitSleep([z], 'b1', 100 * M, 110 * M, 200 * M, ['분유']);
  assert.deepEqual(go(r(99.2, null)), { patches: [{ id: 'z', patch: { start: 110 * M }, before: { start: 99.2 * M } }], adds: [] });
  assert.deepEqual(go(r(50, 110.5)).patches, [{ id: 'z', patch: { end: 100 * M }, before: { end: 110.5 * M } }]);
  assert.equal(go(r(50, 110.5)).adds.some((x) => x.end !== null), false);
});
