import test from 'node:test';
import assert from 'node:assert/strict';
import { rowCols } from '../../app/js/screens/timeline.js';

const K = (s) => Date.parse(s + '+09:00');
const rec = (item, o = {}) => ({ id: 'x', babyId: 'b', item, start: K('2026-12-20T20:00'), end: null, ml: null, poo: null, value: null, memo: '', ...o });
const NOW = K('2026-12-20T21:40');

test('rowCols: 시간 기록·진행 중·한 번 기록의 칸', () => {
  assert.deepEqual(rowCols(rec('분유', { end: K('2026-12-20T20:15'), ml: 120 }), NOW), { start: '20:00', end: '20:15', text: '120ml', kind: '' });
  assert.deepEqual(rowCols(rec('수면', { end: K('2026-12-20T21:36') }), NOW), { start: '20:00', end: '21:36', text: '1시간 36분', kind: '' });
  assert.deepEqual(rowCols(rec('수면'), NOW), { start: '20:00', end: '', text: '진행 중', kind: 'live' });
  assert.deepEqual(rowCols(rec('소변'), NOW), { start: '20:00', end: '', text: '–', kind: 'none' });
  assert.equal(rowCols(rec('대변', { poo: '노랑/보통' }), NOW).text, '노랑 · 보통');
});

test('rowCols: 체온 38.0 이상(반올림 후)은 경고, 체중·키·키몸무게·글·모르는 항목', () => {
  assert.deepEqual(rowCols(rec('체온', { value: 37.2 }), NOW), { start: '20:00', end: '', text: '37.2도', kind: '' });
  assert.equal(rowCols(rec('체온', { value: 37.95 }), NOW).kind, 'hot');
  assert.equal(rowCols(rec('체온', { value: 37.94 }), NOW).kind, '');
  assert.equal(rowCols(rec('체중', { value: 5.24 }), NOW).text, '5.24kg');
  assert.equal(rowCols(rec('키', { value: 52 }), NOW).text, '52cm');
  assert.equal(rowCols(rec('키몸무게', { value: 4.2, memo: '키 52cm' }), NOW).text, '4.2kg · 52cm');
  assert.deepEqual(rowCols(rec('특이사항', { memo: '기침' }), NOW).kind, 'txt');
  assert.equal(rowCols(rec('터미타임', { end: K('2026-12-20T20:07') }), NOW).text, '7분');
  assert.equal(rowCols(rec('산책', { value: 30 }), NOW).text, '30');
  assert.equal(rowCols(rec('목욕'), NOW).text, '–');
});

test('itemGaps·itemDay: 같은 아기·항목의 앞 기록부터의 간격(전날 것도), 횟수·평균·최대·마지막', async () => {
  const { itemGaps, itemDay } = await import('../../app/js/screens/timeline.js');
  const H = 3600e3, D = Date.parse('2026-12-24T00:00+09:00');
  const r = (id, babyId, item, h, x = {}) => ({ id, babyId, item, start: D + h * H, end: null, deleted: false, ...x });
  const recs = [r('y', 'a', '소변', -2), r('1', 'a', '소변', 1), r('2', 'a', '소변', 5), r('x', 'a', '소변', 3, { deleted: true }), r('d', 'a', '대변', 4), r('b1', 'b', '소변', 2), r('3', 'a', '소변', 100)];
  const g = itemGaps(recs, '소변');
  assert.deepEqual([...g].map(([k, v]) => [k, v / H]), [['1', 3], ['2', 4]]); // 3일 넘게 비면 간격 없음
  assert.deepEqual(itemDay(recs, 'a', '소변', D, g), { n: 2, avg: 3.5 * H, max: 4 * H, last: D + 5 * H });
  assert.deepEqual(itemDay(recs, 'b', '소변', D, g), { n: 1, avg: null, max: null, last: D + 2 * H });
  assert.deepEqual(itemDay(recs, 'b', '분유', D, g), { n: 0, avg: null, max: null, last: null });
});
