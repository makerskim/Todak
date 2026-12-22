// 홈 버튼 목록 풀기(설계 14.6): 설정 값 → 전체 버튼(꺼진 것 포함). 틀린 줄은 버리고, 빠진 기본 버튼은 뒤에.
import test from 'node:test';
import assert from 'node:assert/strict';
import { parseButtons, BUTTONS, RESERVED, allButtons, homeButtons, isTimedItem, unitOf, buttonOf } from '../../app/js/screens/home/buttons.js';
import * as store from '../../app/js/store.js';
import { customStats } from '../../app/js/screens/stats-data.js';

const ids = (l) => l.map((b) => b.id);

test('설정이 없으면 기본 8개(모두 켜짐, base)', () => {
  for (const raw of [undefined, null, 'x', {}]) {
    const l = parseButtons(raw);
    assert.deepEqual(ids(l), ['분유', '모유', '수면', '소변', '대변', '체온', '체중', '특이사항']);
    assert.ok(l.every((b) => b.on && b.base));
  }
});

test('순서·끔·새 버튼, 기본 버튼 이름·종류는 바꿀 수 없음, 빠진 기본 버튼은 뒤에 붙음', () => {
  const l = parseButtons([
    { id: '수면', on: true }, { id: '분유', name: '우유', kind: 'once', on: false },
    { id: 'c1', name: '터미타임', icon: 'blocks', kind: 'time', on: true },
    { id: 'c2', name: '이유식', icon: 'bowl', kind: 'value', unit: 'g', step: 10, on: false },
  ]);
  assert.deepEqual(ids(l), ['수면', '분유', 'c1', 'c2', '모유', '소변', '대변', '체온', '체중', '특이사항']);
  assert.deepEqual([l[1].name, l[1].kind, l[1].on], ['분유', 'time', false]);
  assert.deepEqual(l[3], { id: 'c2', name: '이유식', icon: 'bowl', kind: 'value', on: false, unit: 'g', step: 10 });
});

test('틀린 줄은 버림: 같은 id·같은 이름·예약 이름·모르는 종류·이름 없음', () => {
  const l = parseButtons([
    ...BUTTONS, { id: 'c1', name: '목욕', kind: 'once', on: true }, { id: 'c1', name: '책', kind: 'once', on: true },
    { id: 'c2', name: '목욕', kind: 'once', on: true }, { id: 'c3', name: '유축', kind: 'once', on: true },
    { id: 'c4', name: '놀이', kind: 'video', on: true }, { id: 'c5', name: ' ', kind: 'once', on: true },
  ]);
  assert.deepEqual(ids(l).slice(8), ['c1']);
  assert.ok(RESERVED.includes('키몸무게') && RESERVED.includes('특이사항'));
});

test('사본 설정에서: 홈 버튼은 켜진 것만, 새 시간 버튼(꺼져도)은 시작/종료 항목, 숫자 단위', () => {
  store.state.settings = { buttons: [...BUTTONS.map((b) => (b.id === '모유' ? { ...b, on: false } : b)),
    { id: 'c1', name: '터미타임', icon: 'blocks', kind: 'time', on: false }, { id: 'c2', name: '이유식', icon: 'bowl', kind: 'value', unit: 'g', step: 10, on: true }] };
  assert.equal(allButtons().length, 10);
  assert.deepEqual(homeButtons().map((b) => b.name), ['분유', '수면', '소변', '대변', '체온', '체중', '특이사항', '이유식']);
  assert.equal(isTimedItem('터미타임'), true);
  assert.equal(isTimedItem('이유식'), false);
  assert.equal(isTimedItem('수면'), true);
  assert.equal(unitOf('이유식'), 'g');
  assert.equal(buttonOf('터미타임').id, 'c1');
  // 받은 목록을 고쳐도 사본 값은 그대로
  allButtons()[0].on = false;
  assert.equal(allButtons()[0].on, true);
  store.state.settings = {};
  assert.equal(isTimedItem('터미타임'), false);
});

test('그 외 숫자: 횟수, 하루 횟수(소수 한 자리), 끝난 시간 기록의 총 시간', () => {
  const D = 86400e3, M = 60e3;
  const recs = [
    { item: '터미타임', start: 0, end: 15 * M }, { item: '터미타임', start: D, end: D + 20 * M },
    { item: '터미타임', start: 2 * D, end: null }, { item: '목욕', start: 3 * D, end: null },
  ];
  assert.deepEqual(customStats(recs, '터미타임', 0, 7 * D), { count: 3, perDay: 0.4, totalMin: 35 });
  assert.deepEqual(customStats(recs, '목욕', 0, 7 * D), { count: 1, perDay: 0.1, totalMin: 0 });
  assert.deepEqual(customStats(recs, '산책', 0, 7 * D), { count: 0, perDay: 0, totalMin: 0 });
});
