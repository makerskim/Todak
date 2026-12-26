// 할 일 알림: 언제 무엇이 뜨는지(순수 계산)
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { dueList, splitItems, seenKey } from '../../app/js/reminders.js';

const K = (s) => Date.parse(s + '+09:00');
const babies = [{ id: 'a', name: '시영' }, { id: 'b', name: '지안' }];
const R = (o) => ({ id: 'r1', text: '유산균, 비타민D', time: '10:00', babies: ['a', 'b'], on: true, since: K('2026-12-20T00:00:00'), ...o });
const due = (r, from, now, seen) => dueList({ settings: { reminders: [].concat(r) }, babies, from: K(from), now: K(now), seen });

test('켜져 있는 동안 시각이 되면 뜨고, 그 전·꺼짐·만들기 전 시각은 안 뜸', () => {
  assert.equal(due(R(), '2026-12-26T09:00:00', '2026-12-26T09:59:59').length, 0);
  const [o] = due(R(), '2026-12-26T09:00:00', '2026-12-26T10:00:03');
  assert.equal(o.at, K('2026-12-26T10:00:00'));
  assert.deepEqual(o.rows.map((x) => [x.baby.name, x.items]), [['시영', ['유산균', '비타민D']], ['지안', ['유산균', '비타민D']]]);
  assert.equal(due(R({ on: false }), '2026-12-26T09:00:00', '2026-12-26T10:01:00').length, 0);
  assert.equal(due(R({ since: K('2026-12-26T10:00:30') }), '2026-12-26T09:00:00', '2026-12-26T10:01:00').length, 0);
});

test('꺼져 있던 동안 지난 것은 안 뜸(같은 분에 켜면 뜸), 확인한 것은 다시 안 뜸, 다음 날은 뜸', () => {
  assert.equal(due(R(), '2026-12-26T10:01:00', '2026-12-26T10:02:00').length, 0);
  assert.equal(due(R(), '2026-12-26T10:00:40', '2026-12-26T10:00:45').length, 1);
  const seen = { [seenKey(K('2026-12-26T10:00:00'), 'r1')]: 1 };
  assert.equal(due(R(), '2026-12-26T09:00:00', '2026-12-26T12:00:00', seen).length, 0);
  assert.equal(due(R(), '2026-12-26T09:00:00', '2026-12-27T10:00:00', seen).length, 1);
  assert.equal(due(R({ time: '00:10' }), '2026-12-26T23:50:00', '2026-12-27T00:10:05').length, 1, '자정을 넘겨 켜 둠');
});

test('같은 시각은 한 창에 아기마다 모으고, 다른 시각은 이른 것부터', () => {
  const list = [R({ babies: ['a'], text: '철분제' }), R({ id: 'r2', babies: ['b'], text: '목욕' }), R({ id: 'r3', text: '목욕, 유산균' }), R({ id: 'r4', time: '09:30' })];
  const out = due(list, '2026-12-26T09:00:00', '2026-12-26T10:00:05');
  assert.equal(out.length, 2);
  assert.deepEqual(out[1].rows.map((x) => [x.baby.id, [...x.items].sort()]), [['a', ['목욕', '유산균', '철분제']], ['b', ['목욕', '유산균']]]);
  assert.equal(out[1].keys.length, 3);
});

test('지운 아기만 남은 알림은 안 뜸, 쉼표 나누기', () => {
  assert.equal(due(R({ babies: ['gone'] }), '2026-12-26T09:00:00', '2026-12-26T10:00:05').length, 0);
  assert.deepEqual(splitItems(' 유산균 ,, 비타민D，목욕, 목욕'), ['유산균', '비타민D', '목욕']);
});
