// 구글 로그인(login.google): 기록 주인은 구글 계정으로 관리자, 구글로 초대받은 가족, 남의 계정은 not_member. 서버 주소(설정 '주소').
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { makeGoogle } from './fake-google.mjs';
import { loadGas } from './load.mjs';
import { KAKAO, post, setupAdmin } from './helpers.mjs';

const T0 = Date.UTC(2026, 11, 20, 3, 0, 0);
const plain = (v) => JSON.parse(JSON.stringify(v));
const GOOGLE = {
  'gtok-owner-123': { sub: 'g-owner', email: 'Owner@gmail.com', name: '김주인' },
  'gtok-other-123': { sub: 'g-other', email: 'stranger@gmail.com', name: '남' },
  'gtok-aunt-1234': { sub: 'g-aunt', email: 'aunt@gmail.com', name: '이모' },
};
const boot = () => {
  const g = makeGoogle({ now: () => T0, kakao: KAKAO, google: GOOGLE, owner: 'owner@gmail.com' });
  return { g, gas: loadGas(g.globals) };
};
const call = (gas, body) => plain(post(gas, body).json);

test('login.google: 새 시트 주인은 구글로 바로 관리자(기록 이름 저장), 다시 하면 같은 사람', () => {
  const { gas } = boot();
  const r = call(gas, { a: 'login.google', accessToken: 'gtok-owner-123', recordName: '시영이네' });
  assert.equal(r.ok, true);
  assert.deepEqual(r.me, { id: 'google:g-owner', name: '김주인', kind: '구글', role: '관리자', joined: T0, removed: false, hasSiriKey: false });
  assert.equal(call(gas, { a: 'pull', k: r.k, since: 0 }).settings.recordName, '시영이네');
  const again = call(gas, { a: 'login.google', accessToken: 'gtok-owner-123' });
  assert.equal(again.me.id, 'google:g-owner');
  assert.notEqual(again.k, r.k);
  assert.equal(plain(gas.readAll('가족')).length, 1);
});

test('login.google: 카카오로 시작한 주인이 구글로 들어오면 같은 관리자(이름·권한 그대로)', () => {
  const { g, gas } = boot();
  const admin = setupAdmin(g, gas);
  const r = call(gas, { a: 'login.google', accessToken: 'gtok-owner-123' });
  assert.equal(r.ok, true);
  assert.equal(r.me.id, admin.me.id);
  assert.equal(r.me.name, '엄마');
  assert.equal(r.me.role, '관리자');
  assert.equal(r.me.kind, '구글'); // 가족 목록에 구글로 보임
  assert.equal(plain(gas.readAll('가족')).length, 1);
  // 이어 둔 뒤에는 시트 주인 확인 없이도 같은 사람
  assert.equal(call(gas, { a: 'login.google', accessToken: 'gtok-owner-123' }).me.id, admin.me.id);
});

test('login.google: 남의 구글 계정은 not_member, 틀린 토큰은 google', () => {
  const { g, gas } = boot();
  setupAdmin(g, gas);
  assert.equal(call(gas, { a: 'login.google', accessToken: 'gtok-other-123' }).err, 'not_member');
  assert.equal(call(gas, { a: 'login.google', accessToken: 'nope-nope-nope' }).err, 'google');
  assert.equal(call(gas, { a: 'login.google' }).err, 'google');
  // 기록이 아직 없는데 주인이 아닌 사람: 관리자가 되지 못함
  const b = boot();
  assert.equal(call(b.gas, { a: 'login.google', accessToken: 'gtok-other-123' }).err, 'not_member');
  assert.equal(plain(b.gas.readAll('가족')).length, 0);
});

test('login.google: 초대받은 가족은 구글로 참여, 새 기기에서 다시(초대 만료 뒤에도) 같은 사람', () => {
  const { g, gas } = boot();
  const admin = setupAdmin(g, gas);
  const inv = call(gas, { a: 'invite.create', k: admin.key, role: '기록' });
  const r = call(gas, { a: 'login.google', accessToken: 'gtok-aunt-1234', invite: inv.code });
  assert.equal(r.ok, true);
  assert.deepEqual([r.me.id, r.me.name, r.me.kind, r.me.role], ['google:g-aunt', '이모', '구글', '기록']);
  g.setNow(T0 + 30 * 86400e3);
  const again = call(gas, { a: 'login.google', accessToken: 'gtok-aunt-1234', invite: inv.code });
  assert.equal(again.ok, true);
  assert.equal(again.me.id, 'google:g-aunt');
});

test('카카오 가족도 쓴 초대 링크(만료 뒤)로 새 기기에서 다시 로그인', () => {
  const { g, gas } = boot();
  const admin = setupAdmin(g, gas);
  const inv = call(gas, { a: 'invite.create', k: admin.key, role: '보기' });
  g.globals.PropertiesService.getScriptProperties().setProperty('KAKAO_REST_KEY', 'REST-KEY');
  assert.equal(call(gas, { a: 'login', code: 'code-dad', redirect: 'https://x.test/cb', invite: inv.code }).ok, true);
  g.setNow(T0 + 30 * 86400e3);
  const r = call(gas, { a: 'login', code: 'code-dad', redirect: 'https://x.test/cb', invite: inv.code });
  assert.equal(r.ok, true);
  assert.equal(r.me.id, 'kakao:1002');
});

test('서버 주소: config가 설정 탭 "주소"를 채우고, 관리자는 바른 주소만 저장', () => {
  const { g, gas } = boot();
  const admin = setupAdmin(g, gas);
  call(gas, { a: 'config' });
  const row = plain(gas.readAll('설정')).find((x) => x['이름'] === '주소');
  assert.equal(row['값'], 'https://script.google.com/macros/s/FAKE-DEPLOY-ID/exec');
  assert.equal(call(gas, { a: 'pull', k: admin.key, since: 0 }).settings.address, 'https://script.google.com/macros/s/FAKE-DEPLOY-ID/exec');
  assert.equal(call(gas, { a: 'settings.save', k: admin.key, settings: { address: 'https://evil.example/exec' } }).err, 'bad_request');
  const ok = call(gas, { a: 'settings.save', k: admin.key, settings: { address: 'https://script.google.com/macros/s/NEW_id-2/exec' } });
  assert.equal(ok.settings.address, 'https://script.google.com/macros/s/NEW_id-2/exec');
  assert.equal(typeof g, 'object');
});
