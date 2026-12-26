// 할 일 알림: 언제 뜨는지(순수 계산)와 체크 합치기
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { dueList, applyCheck, splitItems, keyOf } from '../../app/js/reminders.js';

const K = (s) => Date.parse(s + ':00+09:00');
const babies = [{ id: 'a', name: '시영' }, { id: 'b', name: '지안' }];
const R = (o) => ({ id: 'r1', text: '유산균, 비타민D', time: '10:00', babies: ['a', 'b'], on: true, since: K('2026-12-20T00:00'), ...o });
const due = (r, now, more = {}) => dueList({ settings: { reminders: [].concat(r), reminderDone: more.done }, babies, now: K(now), snoozed: more.snoozed });

test('시각이 되면 뜨고, 그 전·꺼짐·만들기 전 시각은 안 뜸', () => {
  assert.equal(due(R(), '2026-12-26T09:59').length, 0);
  const [o] = due(R(), '2026-12-26T10:00');
  assert.equal(o.day, '2026-12-26'); assert.equal(o.keys.length, 4); assert.deepEqual(o.items, ['유산균', '비타민D']);
  assert.equal(due(R({ on: false }), '2026-12-26T10:00').length, 0);
  assert.equal(due(R({ since: K('2026-12-26T12:00') }), '2026-12-26T13:00').length, 0, '지난 시각으로 만들면 내일부터');
  assert.equal(due(R({ since: K('2026-12-26T12:00') }), '2026-12-27T10:00').length, 1);
});

test('다 체크하면 안 뜨고 다음 날 다시, 일부만이면 계속', () => {
  const all = ['a', 'b'].flatMap((b) => ['유산균', '비타민D'].map((i) => keyOf(b, i)));
  const part = applyCheck({}, { day: '2026-12-26', id: 'r1', keys: all.slice(0, 3), on: true });
  assert.equal(due(R(), '2026-12-26T11:00', { done: part }).length, 1);
  const full = applyCheck(part, { day: '2026-12-26', id: 'r1', keys: all, on: true });
  assert.equal(full['2026-12-26'].r1.length, 4);
  assert.equal(due(R(), '2026-12-26T11:00', { done: full }).length, 0);
  assert.equal(due(R(), '2026-12-27T10:00', { done: full }).length, 1);
  assert.equal(applyCheck(full, { day: '2026-12-26', id: 'r1', keys: [all[0]], on: false })['2026-12-26'].r1.length, 3);
});

test('10분 뒤, 자정을 넘긴 어제 것은 3시간까지, 이른 것부터', () => {
  assert.equal(due(R(), '2026-12-26T10:05', { snoozed: { '2026-12-26/r1': K('2026-12-26T10:10') } }).length, 0);
  assert.equal(due(R(), '2026-12-26T10:11', { snoozed: { '2026-12-26/r1': K('2026-12-26T10:10') } }).length, 1);
  assert.equal(due(R({ time: '23:30' }), '2026-12-27T01:00')[0].day, '2026-12-26');
  assert.equal(due(R({ time: '23:30' }), '2026-12-27T03:00').length, 0);
  assert.deepEqual(due([R({ id: 'x', time: '11:00' }), R({ id: 'y' })], '2026-12-26T12:00').map((o) => o.r.id), ['y', 'x']);
});

test('지운 아기만 남은 알림은 안 뜸, 쉼표 나누기', () => {
  assert.equal(due(R({ babies: ['gone'] }), '2026-12-26T10:00').length, 0);
  assert.deepEqual(splitItems(' 유산균 ,, 비타민D，목욕, 목욕'), ['유산균', '비타민D', '목욕']);
});
