import { test } from 'node:test';
import assert from 'node:assert/strict';
import { makeGoogle } from './fake-google.mjs';
import { loadGas } from './load.mjs';
import { KAKAO, post, setupAdmin, setKakaoKey } from './helpers.mjs';

const T0 = Date.UTC(2026, 11, 20, 3, 0, 0);
const DAY = 86400000;
const plain = (v) => JSON.parse(JSON.stringify(v));

const boot = () => {
  const g = makeGoogle({ now: () => T0, kakao: KAKAO });
  const gas = loadGas(g.globals);
  return { g, gas };
};
const call = (gas, body) => post(gas, { redirect: 'https://x.test/cb', ...body }).json;
const login = (gas, code, invite) => call(gas, { a: 'login', code, ...(invite ? { invite } : {}) });
const toggleOp = (id) => ({ opId: id, t: 'toggle', babyId: 'b1', item: '분유', at: T0, newId: 'n' + id });

// 관리자 + 초대로 들어온 가족 하나
function family(role = '기록', code = 'code-dad') {
  const { g, gas } = boot();
  const admin = setupAdmin(g, gas);
  const inv = call(gas, { a: 'invite.create', k: admin.key, role });
  const r = login(gas, code, inv.code);
  assert.equal(r.ok, true, r.err);
  return { g, gas, admin, member: r, inv };
}

test('config: 키 없을 때 빈 값, 속성/전역 상수로 읽고, authorizeUrl 기본값과 덮어쓰기', () => {
  const { g, gas } = boot();
  let r = call(gas, { a: 'config' });
  assert.deepEqual(plain(r), { ok: true, kakaoKey: '', hasAdmin: false, recordName: '', authorizeUrl: 'https://kauth.kakao.com/oauth/authorize', scriptId: 'script-test-id-0123456789', serverVersion: '', google: true });
  setKakaoKey(g, 'ABC');
  g.globals.PropertiesService.getScriptProperties().setProperty('KAKAO_AUTH_URL', 'http://localhost:1/auth');
  r = call(gas, { a: 'config' });
  assert.equal(r.kakaoKey, 'ABC'); assert.equal(r.authorizeUrl, 'http://localhost:1/auth');
  setupAdmin(g, gas, { recordName: '우리 집' });
  r = call(gas, { a: 'config' });
  assert.equal(r.hasAdmin, true); assert.equal(r.recordName, '우리 집');

  const g2 = makeGoogle({ now: () => T0, kakao: KAKAO });
  const gas2 = loadGas({ ...g2.globals, KAKAO_REST_KEY: 'CONST' });
  assert.equal(call(gas2, { a: 'config' }).kakaoKey, 'CONST');
});

test('setup: 관리자 생성, k로 pull, 기록이름 저장, 두 번째는 already_setup', () => {
  const { g, gas } = boot();
  setKakaoKey(g);
  const r = call(gas, { a: 'setup', code: 'code-mom', recordName: '토닥이네', name: '해커', id: 'kakao:9' });
  assert.equal(r.ok, true);
  assert.equal(r.k.length, 32);
  assert.deepEqual(plain(r.me), { id: 'kakao:1001', name: '엄마', kind: '카카오', role: '관리자', joined: T0, removed: false, hasSiriKey: false });
  const p = call(gas, { a: 'pull', k: r.k, since: 0 });
  assert.equal(p.ok, true);
  assert.equal(p.settings.recordName, '토닥이네');
  assert.deepEqual(plain(p.me), plain(r.me));
  assert.equal(p.family.length, 1);
  assert.equal(plain(gas.readAll('가족'))[0]['로그인종류'], '카카오');
  assert.equal(call(gas, { a: 'setup', code: 'code-dad', recordName: 'x' }).err, 'already_setup');
  assert.equal(gas.readAll('가족').length, 1);
});

test('카카오 확인은 UrlFetchApp로 두 주소를 부르고, 실패하면 kakao', () => {
  const { g, gas } = boot();
  setKakaoKey(g, 'MYKEY');
  call(gas, { a: 'setup', code: 'code-mom', recordName: 'x' });
  const [tok, me] = g.fetchLog;
  assert.equal(tok.url, 'https://kauth.kakao.com/oauth/token'); assert.equal(tok.method, 'post');
  const form = typeof tok.payload === 'string' ? Object.fromEntries(new URLSearchParams(tok.payload)) : tok.payload;
  assert.deepEqual(plain(form), { grant_type: 'authorization_code', client_id: 'MYKEY', redirect_uri: 'https://x.test/cb', code: 'code-mom' });
  assert.equal(me.url, 'https://kapi.kakao.com/v2/user/me'); assert.equal(me.method, 'get');
  assert.equal(me.headers.Authorization, 'Bearer tok-code-mom');
  assert.equal(login(gas, 'nope-code').err, 'kakao');
  assert.equal(call(gas, { a: 'setup', code: 'nope-code', recordName: 'x' }).err, 'already_setup');
  const fresh = boot();
  setKakaoKey(fresh.g);
  assert.equal(call(fresh.gas, { a: 'setup', code: 'nope-code', recordName: 'x' }).err, 'kakao');
  assert.equal(fresh.gas.readAll('가족').length, 0);
});

test('login: 가족이 아니면 not_member, 이름을 보내도 믿지 않음', () => {
  const { g, gas } = boot();
  setupAdmin(g, gas);
  assert.equal(call(gas, { a: 'login', code: 'code-dad', name: '엄마', id: 'kakao:1001' }).err, 'not_member');
  assert.equal(gas.readAll('가족').length, 1);
});

test('login: 초대 코드로 가족 추가(권한·사용한사람), 같은 코드 두 번째 사람도 가능', () => {
  const { g, gas } = boot();
  const admin = setupAdmin(g, gas);
  const inv = call(gas, { a: 'invite.create', k: admin.key, role: '보기' });
  assert.equal(inv.code.length, 10); assert.match(inv.code, /^[A-Za-z0-9_-]{10}$/);
  assert.equal(inv.expires, T0 + 7 * DAY);
  const a = login(gas, 'code-dad', inv.code);
  assert.deepEqual(plain(a.me), { id: 'kakao:1002', name: '아빠', kind: '카카오', role: '보기', joined: T0, removed: false, hasSiriKey: false });
  const b = login(gas, 'code-gma', inv.code);
  assert.equal(b.me.role, '보기');
  assert.equal(plain(gas.readAll('초대'))[0]['사용한사람'], '아빠,할머니');
  assert.equal(gas.readAll('가족').length, 3);
  assert.equal(call(gas, { a: 'pull', k: a.k, since: 0 }).ok, true);
});

test('login: 만료(7일 넘음) invite_expired, 모르는 코드 bad_invite, 정확히 만료 시각은 허용', () => {
  const { g, gas } = boot();
  const admin = setupAdmin(g, gas);
  const inv = call(gas, { a: 'invite.create', k: admin.key, role: '기록' });
  assert.equal(login(gas, 'code-dad', 'ZZZZZZZZZZ').err, 'bad_invite');
  g.setNow(T0 + 7 * DAY);
  assert.equal(login(gas, 'code-dad', inv.code).ok, true);
  g.setNow(T0 + 7 * DAY + 1);
  assert.equal(login(gas, 'code-gma', inv.code).err, 'invite_expired');
  assert.equal(gas.readAll('가족').length, 2);
});

test('login: 이미 가족이면 새 기기 열쇠, 가족 줄은 그대로, 이전 열쇠도 유효', () => {
  const { gas, member } = family();
  const before = plain(gas.readAll('가족'));
  const again = login(gas, 'code-dad');
  assert.equal(again.ok, true);
  assert.notEqual(again.k, member.k);
  assert.deepEqual(plain(gas.readAll('가족')), before);
  assert.equal(call(gas, { a: 'pull', k: member.k, since: 0 }).ok, true);
  assert.equal(call(gas, { a: 'pull', k: again.k, since: 0 }).ok, true);
  assert.equal(gas.readAll('기기').length, 3);
});

test('열쇠: 없거나 모르면 bad_key, pull은 시리열쇠를 내보내지 않음', () => {
  const { g, gas, admin } = family();
  for (const k of [undefined, '', 'zzz']) assert.equal(call(gas, { a: 'pull', k }).err, 'bad_key');
  call(gas, { a: 'siri.key', k: admin.key });
  const p = call(gas, { a: 'pull', k: admin.key, since: 0 });
  assert.ok(!JSON.stringify(p).includes(plain(gas.readAll('가족'))[0]['시리열쇠']));
  assert.equal(Object.keys(p.me).sort().join(), 'hasSiriKey,id,joined,kind,name,removed,role');
});

test('권한: 보기는 ops forbidden, 기록은 ops 되고 관리자 일은 forbidden', () => {
  const view = family('보기');
  const r = call(view.gas, { a: 'ops', k: view.member.k, ops: [toggleOp('o1')] });
  assert.equal(r.err, 'forbidden');
  assert.equal(view.gas.readAll('기록').length, 0);
  assert.equal(call(view.gas, { a: 'pull', k: view.member.k, since: 0 }).ok, true);
  assert.equal(call(view.gas, { a: 'siri.key', k: view.member.k }).err, 'forbidden');

  const rec = family('기록');
  assert.equal(call(rec.gas, { a: 'ops', k: rec.member.k, ops: [toggleOp('o1')] }).ok, true);
  assert.equal(call(rec.gas, { a: 'siri.key', k: rec.member.k }).ok, true);
  for (const b of [
    { a: 'family.update', id: 'kakao:1001', role: '보기' },
    { a: 'invite.create', role: '보기' },
    { a: 'settings.save', settings: { recordName: 'x' } },
  ]) assert.equal(call(rec.gas, { ...b, k: rec.member.k }).err, 'forbidden', b.a);
  assert.equal(rec.gas.readAll('초대').length, 1);
});

test('invite.create: 잘못된 권한 bad_role, 코드는 매번 다름', () => {
  const { g, gas } = boot();
  const { key } = setupAdmin(g, gas);
  assert.equal(call(gas, { a: 'invite.create', k: key, role: '왕' }).err, 'bad_role');
  assert.equal(call(gas, { a: 'invite.create', k: key }).err, 'bad_role');
  const a = call(gas, { a: 'invite.create', k: key, role: '관리자' });
  const b = call(gas, { a: 'invite.create', k: key, role: '관리자' });
  assert.notEqual(a.code, b.code);
});

test('settings.save: 관리자는 기록이름을 바꿀 수 있다', () => {
  const { g, gas } = boot();
  const { key } = setupAdmin(g, gas);
  const r = call(gas, { a: 'settings.save', k: key, settings: { recordName: '새 이름', nightStart: '20:00' } });
  assert.equal(r.ok, true);
  assert.equal(r.settings.recordName, '새 이름'); assert.equal(r.settings.nightStart, '20:00'); assert.equal(r.settings.nightEnd, '07:00');
});

test('family.update: 권한 변경, 내보내면 모든 기기 열쇠와 시리 열쇠가 죽는다', () => {
  const { gas, admin, member } = family('기록');
  const second = login(gas, 'code-dad');
  const siri = call(gas, { a: 'siri.key', k: member.k }).siriKey;
  assert.equal(siri.length, 32);
  assert.equal(plain(gas.readAll('가족')).find((f) => f.id === 'kakao:1002')['시리열쇠'], siri);
  const up = call(gas, { a: 'family.update', k: admin.key, id: 'kakao:1002', role: '보기' });
  assert.equal(up.member.role, '보기');
  assert.equal(call(gas, { a: 'ops', k: member.k, ops: [toggleOp('o1')] }).err, 'forbidden');

  const rm = call(gas, { a: 'family.update', k: admin.key, id: 'kakao:1002', removed: true });
  assert.equal(rm.member.removed, true);
  for (const k of [member.k, second.k]) assert.equal(call(gas, { a: 'pull', k, since: 0 }).err, 'bad_key');
  assert.equal(plain(gas.readAll('가족')).find((f) => f.id === 'kakao:1002')['시리열쇠'], '');
  assert.equal(login(gas, 'code-dad').err, 'not_member');
  assert.equal(call(gas, { a: 'family.update', k: admin.key, id: 'nobody', role: '보기' }).err, 'not_found');
  assert.equal(call(gas, { a: 'family.update', k: admin.key, id: 'kakao:1002', role: '왕' }).err, 'bad_role');
});

test('내보낸 사람은 초대로 복귀(옛 열쇠는 되살아나지 않음)', () => {
  const { gas, admin, member } = family('기록');
  call(gas, { a: 'family.update', k: admin.key, id: 'kakao:1002', removed: true });
  const inv = call(gas, { a: 'invite.create', k: admin.key, role: '보기' });
  const back = login(gas, 'code-dad', inv.code);
  assert.equal(back.ok, true);
  assert.deepEqual([back.me.role, back.me.removed], ['보기', false]);
  assert.equal(call(gas, { a: 'pull', k: back.k, since: 0 }).ok, true);
  assert.equal(call(gas, { a: 'pull', k: member.k, since: 0 }).err, 'bad_key');
  assert.equal(gas.readAll('가족').length, 2);
});

test('내보낸 사람은 내보내기 전 초대 링크로 다시 못 들어온다(내보내면 살아 있던 초대는 모두 만료)', () => {
  const { gas, admin, inv } = family('기록');
  const other = call(gas, { a: 'invite.create', k: admin.key, role: '보기' });
  call(gas, { a: 'family.update', k: admin.key, id: 'kakao:1002', removed: true });
  assert.equal(login(gas, 'code-dad', inv.code).err, 'invite_expired');
  assert.equal(login(gas, 'code-dad', other.code).err, 'invite_expired');
  assert.equal(call(gas, { a: 'invite.peek', invite: inv.code }).err, 'invite_expired');
  assert.equal(plain(gas.readAll('가족')).find((f) => f.id === 'kakao:1002')['내보냄'], true);
  // 새로 만든 초대는 다른 사람(할머니)에게 그대로 쓰인다
  const fresh = call(gas, { a: 'invite.create', k: admin.key, role: '보기' });
  assert.equal(login(gas, 'code-gma', fresh.code).ok, true);
  // 권한만 바꾸면 초대는 그대로
  const keep = call(gas, { a: 'invite.create', k: admin.key, role: '기록' });
  call(gas, { a: 'family.update', k: admin.key, id: 'kakao:1003', role: '기록' });
  assert.equal(login(gas, 'code-bob', keep.code).ok, true);
});

test('마지막 관리자는 내리거나 내보낼 수 없다', () => {
  const { g, gas } = boot();
  const { key } = setupAdmin(g, gas);
  assert.equal(call(gas, { a: 'family.update', k: key, id: 'kakao:1001', role: '기록' }).err, 'last_admin');
  assert.equal(call(gas, { a: 'family.update', k: key, id: 'kakao:1001', removed: true }).err, 'last_admin');
  const inv = call(gas, { a: 'invite.create', k: key, role: '관리자' });
  login(gas, 'code-dad', inv.code);
  assert.equal(call(gas, { a: 'family.update', k: key, id: 'kakao:1001', role: '기록' }).ok, true);
  assert.equal(call(gas, { a: 'family.update', k: key, id: 'kakao:1002', role: '기록' }).err, 'forbidden'); // 이미 내려가 관리자가 아님
});

test('쓰기 동작은 잠금 안에서 처리하고 풀어 준다, 잠금 실패는 busy', () => {
  const { g, gas } = boot();
  setKakaoKey(g);
  call(gas, { a: 'config' }); // 탭 준비(처음 한 번 잠금)
  g.lock.waits = 0; g.lock.releases = 0;
  call(gas, { a: 'setup', code: 'code-mom', recordName: 'x' });
  assert.equal(g.lock.waits, 1); assert.equal(g.lock.releases, 1);
  g.lock.waits = 0; g.lock.releases = 0;
  const k = login(gas, 'code-mom').k;
  call(gas, { a: 'invite.create', k, role: '보기' });
  call(gas, { a: 'siri.key', k });
  call(gas, { a: 'family.update', k, id: 'kakao:1001', role: '관리자' });
  assert.equal(g.lock.waits, 4); assert.equal(g.lock.releases, 4);
  g.lock.held = true;
  for (const b of [{ a: 'login', code: 'code-mom' }, { a: 'invite.create', k, role: '보기' }, { a: 'siri.key', k }]) {
    assert.equal(call(gas, b).err, 'busy', b.a);
  }
  g.lock.held = false;
});

test('시험용 k:"test" 길은 없다', () => {
  const { g, gas } = boot();
  setupAdmin(g, gas);
  assert.equal(call(gas, { a: 'pull', k: 'test', since: 0 }).err, 'bad_key');
  assert.equal(gas.__testMember, undefined);
});

test('카카오 토큰 요청: 시크릿이 없으면 빼고, 상수나 속성에 있으면 client_secret으로 보낸다', () => {
  const tokenPayload = (g) => g.fetchLog.filter((f) => f.url.includes('/oauth/token')).pop().payload;
  const { g, gas } = boot();
  setupAdmin(g, gas);
  assert.equal('client_secret' in tokenPayload(g), false);

  const g2 = makeGoogle({ now: () => T0, kakao: KAKAO });
  const gas2 = loadGas({ ...g2.globals, KAKAO_CLIENT_SECRET: 'SECRET-CONST' });
  setupAdmin(g2, gas2);
  assert.equal(tokenPayload(g2).client_secret, 'SECRET-CONST');

  const g3 = makeGoogle({ now: () => T0, kakao: KAKAO });
  g3.globals.PropertiesService.getScriptProperties().setProperty('KAKAO_CLIENT_SECRET', 'SECRET-PROP');
  const gas3 = loadGas(g3.globals);
  setupAdmin(g3, gas3);
  assert.equal(tokenPayload(g3).client_secret, 'SECRET-PROP');
});
