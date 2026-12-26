// 서버: 가족 그룹, 할 일 알림
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { makeGoogle } from './fake-google.mjs';
import { loadGas } from './load.mjs';
import { KAKAO } from './helpers.mjs';

const T0 = Date.UTC(2026, 11, 20, 3, 0, 0);
const plain = (v) => JSON.parse(JSON.stringify(v));
const boss = { id: 'f1', name: '엄마', role: '관리자' };
const setup = () => { const g = makeGoogle({ now: () => T0, kakao: KAKAO }); const gas = loadGas(g.globals); gas.ensureTabs(); return { g, gas }; };
const save = (gas, settings) => plain(gas.settingsSave(boss, { settings }));

test('그룹: 하나씩 합치고, 한 사람은 한 그룹에만, 지우면 그룹만 없어짐', () => {
  const { gas } = setup();
  save(gas, { group: { id: 'g1', name: '부모', members: ['m1', 'm2'] } });
  let r = save(gas, { group: { id: 'g2', name: '조부모', members: ['m2', 'm3', 'm3'] } });
  assert.deepEqual(r.settings.groups, [{ id: 'g1', name: '부모', members: ['m1'] }, { id: 'g2', name: '조부모', members: ['m2', 'm3'] }]);
  assert.equal(save(gas, { group: { id: 'g3', name: '부모', members: [] } }).err, 'bad_request', '같은 이름');
  assert.equal(save(gas, { group: { id: 'g3', name: '열한글자가넘는그룹이름', members: [] } }).err, 'bad_request');
  r = save(gas, { group: { id: 'g1', removed: true } });
  assert.deepEqual(r.settings.groups.map((g) => g.id), ['g2']);
  gas.groupsDrop_('m3');
  assert.deepEqual(plain(gas.settingsFromRows(gas.readAll('설정'))).groups[0].members, ['m2']);
});

test('알림: 그대로면 since 유지, 시간·내용을 바꾸거나 다시 켜면 그때부터, 지우기', () => {
  const { g, gas } = setup();
  const R = (o) => ({ id: 'r1', text: '유산균', time: '10:00', babies: ['a'], on: true, ...o });
  assert.equal(save(gas, { reminder: R() }).settings.reminders[0].since, T0);
  g.setNow(T0 + 1000);
  assert.equal(save(gas, { reminder: R() }).settings.reminders[0].since, T0);
  assert.equal(save(gas, { reminder: R({ time: '11:00' }) }).settings.reminders[0].since, T0 + 1000);
  g.setNow(T0 + 2000);
  save(gas, { reminder: R({ on: false }) });
  g.setNow(T0 + 3000);
  assert.equal(save(gas, { reminder: R() }).settings.reminders[0].since, T0 + 3000);
  for (const bad of [{ time: '25:00' }, { text: '' }, { babies: [] }, { on: 1 }, { id: 'a b' }, { text: '가'.repeat(41) }]) assert.equal(save(gas, { reminder: R(bad) }).err, 'bad_request');
  save(gas, { reminder: R({ id: 'r2' }) });
  assert.deepEqual(save(gas, { reminder: { id: 'r1', removed: true } }).settings.reminders.map((r) => r.id), ['r2']);
});
