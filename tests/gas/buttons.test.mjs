// 버튼 설정(설계 14.6): 설정 탭 "버튼" = JSON. 관리자만 저장, 검사, 받아오기로 모두 같음, 새 시간 버튼은 시작/종료가 됨.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { makeGoogle } from './fake-google.mjs';
import { loadGas } from './load.mjs';
import { post, setupAdmin } from './helpers.mjs';

const T0 = Date.UTC(2026, 11, 20, 3, 0, 0);
const plain = (v) => JSON.parse(JSON.stringify(v));
const BASE = [['분유', 'bottle', 'time'], ['모유', 'breast', 'time'], ['수면', 'moon', 'time'], ['소변', 'drop', 'once'], ['대변', 'poo', 'once'], ['체온', 'temp', 'value'], ['체중', 'scale', 'value'], ['특이사항', 'note', 'memo']]
  .map(([n, icon, kind]) => ({ id: n, name: n, icon, kind, on: true, base: true }));
const tummy = { id: 'c1', name: '터미타임', icon: 'blocks', kind: 'time', on: true };

function boot() {
  let now = T0;
  const g = makeGoogle({ now: () => now, kakao: { 'code-mom': { id: 1001, nickname: '엄마' }, 'code-dad': { id: 1002, nickname: '아빠' } } });
  const gas = loadGas(g.globals);
  const admin = setupAdmin(g, gas);
  const save = (buttons, k = admin.key) => post(gas, { a: 'settings.save', k, settings: { buttons } }).json;
  return { g, gas, admin, save, tick: (ms) => { now += ms; } };
}

test('settings: 저장 전에는 buttons 없음(null), 저장하면 받아오기에 그대로(순서·끔·새 버튼)', () => {
  const { gas, admin, save } = boot();
  assert.equal(post(gas, { a: 'pull', k: admin.key, since: 0 }).json.settings.buttons, null);
  const list = [BASE[2], { ...BASE[0], on: false }, ...BASE.filter((b) => b.id !== '분유' && b.id !== '수면'), tummy, { id: 'c2', name: '이유식', icon: 'bowl', kind: 'value', unit: 'g', step: 10, on: true }];
  const r = save(list);
  assert.equal(r.ok, true, JSON.stringify(r));
  const got = post(gas, { a: 'pull', k: admin.key, since: 0 }).json.settings.buttons;
  assert.deepEqual(got.map((b) => b.id), ['수면', '분유', '모유', '소변', '대변', '체온', '체중', '특이사항', 'c1', 'c2']);
  assert.equal(got[1].on, false);
  assert.deepEqual(plain(got[9]), { id: 'c2', name: '이유식', icon: 'bowl', kind: 'value', unit: 'g', step: 10, on: true });
  assert.equal(got[0].base, true);
  assert.equal(got[8].base, undefined);
  // 시트 설정 탭에 JSON 한 칸
  const row = plain(gas.readAll('설정')).find((x) => x['이름'] === '버튼');
  assert.equal(JSON.parse(row['값']).length, 10);
});

test('settings: 기본 버튼의 이름·종류는 바꿀 수 없음(서버가 기본값으로 되돌림), 켜기/끄기만', () => {
  const { save } = boot();
  const list = BASE.map((b) => (b.id === '체온' ? { ...b, name: '열', kind: 'once', on: false } : b));
  const r = save(list);
  assert.equal(r.ok, true);
  const t = r.settings.buttons.find((b) => b.id === '체온');
  assert.deepEqual([t.name, t.kind, t.on], ['체온', 'value', false]);
});

test('settings: 검사 — 기본 버튼 빼기, 이름 7자·빈 이름·같은 이름·예약 이름, 모르는 종류, 25개, 배열 아님, 숫자의 단위·간격', () => {
  const { save } = boot();
  const bad = [
    BASE.slice(1),
    [...BASE, { ...tummy, name: '터미타임놀이시' }],
    [...BASE, { ...tummy, name: '  ' }],
    [...BASE, tummy, { ...tummy, id: 'c2' }],
    [...BASE, { ...tummy, name: '수면' }],
    [...BASE, { ...tummy, name: '유축' }],
    [...BASE, { ...tummy, kind: 'video' }],
    [...BASE, tummy, { ...tummy, name: '목욕' }],
    [...BASE, ...Array.from({ length: 17 }, (_, i) => ({ ...tummy, id: 'x' + i, name: '놀이' + i }))],
    'abc',
    [...BASE, { ...tummy, kind: 'value', unit: '', step: 10 }],
    [...BASE, { ...tummy, kind: 'value', unit: 'g', step: 0 }],
    [...BASE, { ...tummy, kind: 'value', unit: 'kgkgkgk', step: 1 }],
    [...BASE, { ...tummy, icon: '<svg>' }],
    [...BASE, { ...tummy, icon: 'rocket' }],
  ];
  for (const b of bad) assert.equal(save(b).err, 'bad_request', JSON.stringify(b).slice(0, 120));
  assert.equal(save([...BASE, ...Array.from({ length: 16 }, (_, i) => ({ ...tummy, id: 'x' + i, name: '놀이' + i }))]).ok, true, '24개까지');
  assert.equal(save([...BASE, { ...tummy, name: '터미타임놀이' }]).err, 'bad_request', '저장된 16개가 다시 붙어 25개');
});

test('settings: 관리자만 버튼 저장(기록 권한은 forbidden)', () => {
  const { g, gas, admin, save } = boot();
  const inv = post(gas, { a: 'invite.create', k: admin.key, role: '기록' }).json;
  const dad = post(gas, { a: 'login', code: 'code-dad', redirect: 'https://x.test/cb', invite: inv.code }).json;
  assert.equal(save([...BASE, tummy], dad.k).err, 'forbidden');
  void g;
});

test('ops toggle: 새 시간 버튼(켜져 있든 꺼져 있든)은 시작/종료가 되고, 모르는 항목·한 번 버튼은 bad_item', () => {
  const { gas, admin, save, tick } = boot();
  const baby = post(gas, { a: 'baby.save', k: admin.key, baby: { name: '하준', sex: '남아', birth: T0 - 10 * 86400e3, color: '#3366E6' } }).json.baby;
  const op = (item, n) => post(gas, { a: 'ops', k: admin.key, ops: [{ opId: 'o' + n, t: 'toggle', babyId: baby.id, item, at: T0 + n * 600000, newId: 'n' + n }] }).json.results[0];
  assert.equal(op('터미타임', 1).err, 'bad_item');
  save([...BASE, tummy, { id: 'c3', name: '목욕', icon: 'bath', kind: 'once', on: true }]);
  const a = op('터미타임', 2);
  assert.equal(a.ok, true); assert.equal(a.rec.end, null);
  tick(1);
  const b = op('터미타임', 4);
  assert.equal(b.rec.id, a.rec.id); assert.equal(b.rec.end, T0 + 4 * 600000);
  assert.equal(op('목욕', 5).err, 'bad_item');
  save([...BASE, { ...tummy, on: false }]);
  assert.equal(op('터미타임', 6).ok, true, '숨긴 버튼도 진행 중인 것을 끝낼 수 있게');
});

test('settings: 두 관리자 — 오래된 목록으로 저장해도 남이 더한 버튼은 지워지지 않고(켜짐 그대로 맨 뒤), 순서·켜기만 바뀜', () => {
  const { save } = boot();
  save([...BASE, tummy]); // 관리자 A가 터미타임 추가
  save([...BASE, { id: 'c9', name: '목욕', icon: 'bath', kind: 'once', on: false }]); // B: 앞서 받은 목록(터미타임 모름) + 목욕
  let r = save([BASE[2], ...BASE.filter((b) => b.id !== '수면')]); // 또 오래된 목록으로 순서만 바꿈
  assert.equal(r.ok, true);
  assert.deepEqual(r.settings.buttons.map((b) => [b.id, b.on]),
    [['수면', true], ['분유', true], ['모유', true], ['소변', true], ['대변', true], ['체온', true], ['체중', true], ['특이사항', true], ['c9', false], ['c1', true]]);
  // 켜기·순서는 보낸 대로
  r = save([...BASE, { id: 'c9', name: '목욕', icon: 'bath', kind: 'once', on: true }, { ...tummy, on: false }]);
  assert.deepEqual(r.settings.buttons.slice(8).map((b) => [b.id, b.on]), [['c9', true], ['c1', false]]);
});

test('settings: 저장된 새 버튼의 이름·종류·아이콘·단위는 바꿀 수 없음(서버가 저장된 값으로)', () => {
  const { save } = boot();
  save([...BASE, { id: 'c2', name: '이유식', icon: 'bowl', kind: 'value', unit: 'g', step: 10, on: true }]);
  const r = save([...BASE, { id: 'c2', name: '간식', icon: 'star', kind: 'time', on: true }]);
  assert.equal(r.ok, true);
  assert.deepEqual(plain(r.settings.buttons[8]), { id: 'c2', name: '이유식', icon: 'bowl', kind: 'value', unit: 'g', step: 10, on: true });
  // 새 id로 같은 이름은 막힘
  assert.equal(save([...BASE, { id: 'c3', name: '이유식', icon: 'bowl', kind: 'once', on: true }]).err, 'bad_request');
});

test('settings: 눈금 간격 소수(1.1, 0.55, 2.01)는 됨', () => {
  const { save } = boot();
  for (const [i, step] of [1.1, 0.55, 2.01, 0.07].entries()) assert.equal(save([...BASE, { id: 'v' + i, name: '값' + i, icon: 'star', kind: 'value', unit: 'cm', step, on: true }]).ok, true, String(step));
});
