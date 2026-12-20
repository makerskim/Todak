import { test } from 'node:test';
import assert from 'node:assert/strict';
import { makeGoogle } from './fake-google.mjs';
import { loadGas } from './load.mjs';
import { KAKAO, post, setupAdmin } from './helpers.mjs';

const T0 = Date.UTC(2026, 11, 20, 3, 0, 0);
const DAY = 86400000;
const b = (name, extra = {}) => ({ name, sex: '남아', birth: Date.UTC(2026, 10, 1, 15), color: '#3366E6', ...extra });

function setup() {
  const g = makeGoogle({ now: () => T0, kakao: KAKAO });
  const gas = loadGas(g.globals);
  const admin = setupAdmin(g, gas, { recordName: '토닥이네' });
  const call = (body) => post(gas, { redirect: 'https://x.test/cb', ...body }).json;
  return { g, gas, admin, call };
}

test('invite.peek: 열쇠 없이 기록 이름과 숨기지 않은 아기 이름만, 순서대로', () => {
  const s = setup();
  assert.deepEqual(s.call({ a: 'invite.peek', invite: 'nope' }).err, 'bad_invite');
  const inv = s.call({ a: 'invite.create', k: s.admin.key, role: '기록' });
  assert.deepEqual(JSON.parse(JSON.stringify(s.call({ a: 'invite.peek', invite: inv.code }))), { ok: true, recordName: '토닥이네', babies: [] });
  s.call({ a: 'baby.save', k: s.admin.key, baby: b('서아', { sex: '여아', order: 1 }) });
  s.call({ a: 'baby.save', k: s.admin.key, baby: b('하준', { order: 0 }) });
  s.call({ a: 'baby.save', k: s.admin.key, baby: b('숨김', { order: 2, hidden: true }) });
  const r = s.call({ a: 'invite.peek', invite: inv.code });
  assert.deepEqual(r.babies, ['하준', '서아']);
  assert.deepEqual(Object.keys(r).sort(), ['babies', 'ok', 'recordName']);
});

test('invite.peek: 만료되면 invite_expired, 초대 없이 부르면 bad_invite', () => {
  const s = setup();
  const inv = s.call({ a: 'invite.create', k: s.admin.key, role: '보기' });
  assert.equal(s.call({ a: 'invite.peek' }).err, 'bad_invite');
  s.g.setNow(T0 + 7 * DAY + 1000);
  assert.equal(s.call({ a: 'invite.peek', invite: inv.code }).err, 'invite_expired');
});

test('connect.create: 보기 권한도 가능, 6자리 숫자, 열쇠 없으면 bad_key', () => {
  const s = setup();
  const inv = s.call({ a: 'invite.create', k: s.admin.key, role: '보기' });
  const viewer = s.call({ a: 'login', code: 'code-dad', invite: inv.code });
  assert.equal(viewer.ok, true);
  const c = s.call({ a: 'connect.create', k: viewer.k });
  assert.equal(c.ok, true);
  assert.match(c.code, /^\d{6}$/);
  assert.equal(s.call({ a: 'connect.create' }).err, 'bad_key');
});

test('connect.use: 새 열쇠를 받고, 한 번만 쓰이며, 5분 뒤 만료', () => {
  const s = setup();
  const c = s.call({ a: 'connect.create', k: s.admin.key });
  const u = s.call({ a: 'connect.use', code: c.code });
  assert.equal(u.ok, true);
  assert.equal(u.k.length, 32);
  assert.notEqual(u.k, s.admin.key);
  assert.equal(u.me.id, 'kakao:1001');
  assert.equal(s.call({ a: 'pull', k: u.k, since: 0 }).ok, true);
  assert.equal(s.call({ a: 'pull', k: s.admin.key, since: 0 }).ok, true); // 원래 열쇠도 그대로
  assert.equal(s.call({ a: 'connect.use', code: c.code }).err, 'bad_code'); // 단일 사용
  const c2 = s.call({ a: 'connect.create', k: s.admin.key });
  s.g.setNow(T0 + 5 * 60000 - 1000);
  const c3 = s.call({ a: 'connect.create', k: s.admin.key });
  s.g.setNow(T0 + 5 * 60000 + 1000);
  assert.equal(s.call({ a: 'connect.use', code: c2.code }).err, 'bad_code');
  assert.equal(s.call({ a: 'connect.use', code: c3.code }).ok, true);
});

test('connect.use: 엉뚱한 코드는 bad_code, 10번 틀리면 10분 동안 busy', () => {
  const s = setup();
  const c = s.call({ a: 'connect.create', k: s.admin.key });
  const wrong = c.code === '000000' ? '111111' : '000000';
  for (let i = 0; i < 10; i++) assert.equal(s.call({ a: 'connect.use', code: wrong }).err, 'bad_code', 'try ' + i);
  assert.equal(s.call({ a: 'connect.use', code: c.code }).err, 'busy'); // 맞는 코드도 막힘
  s.g.setNow(T0 + 10 * 60000 + 1000);
  const c2 = s.call({ a: 'connect.create', k: s.admin.key });
  assert.equal(s.call({ a: 'connect.use', code: c2.code }).ok, true); // 처음 코드는 5분이 지나 만료
});

test('connect.use: 내보낸 가족은 열쇠를 못 받음', () => {
  const s = setup();
  const inv = s.call({ a: 'invite.create', k: s.admin.key, role: '기록' });
  const dad = s.call({ a: 'login', code: 'code-dad', invite: inv.code });
  const c = s.call({ a: 'connect.create', k: dad.k });
  s.call({ a: 'family.update', k: s.admin.key, id: 'kakao:1002', removed: true });
  assert.equal(s.call({ a: 'connect.use', code: c.code }).err, 'bad_code');
});

test('connect.use: 12번 틀리면 11번째부터 busy(한꺼번에 와도 세어짐: 읽기·확인·쓰기가 잠금 안)', () => {
  const s = setup();
  const errs = [];
  for (let i = 0; i < 12; i++) errs.push(s.call({ a: 'connect.use', code: '00000' + (i % 10) }).err);
  assert.deepEqual(errs, [...Array(10).fill('bad_code'), 'busy', 'busy']);
  // 잠금이 잡혀 있으면(다른 요청이 처리 중) 세기도 확인도 하지 않고 busy
  s.g.lock.held = true;
  assert.equal(s.call({ a: 'connect.use', code: '123456' }).err, 'busy');
  s.g.lock.held = false;
});
