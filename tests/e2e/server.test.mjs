import test, { before, after } from 'node:test';
import assert from 'node:assert/strict';
import { startServer } from './server.mjs';

let s;
before(async () => { s = await startServer(); });
after(async () => { await s.close(); });

const post = (body) => fetch(s.execUrl, { method: 'POST', headers: { 'Content-Type': 'text/plain;charset=utf-8' }, body: JSON.stringify(body) });

test('정적 파일: 맞는 MIME, 없는 파일·상위 폴더는 404', async () => {
  const r = await fetch(s.url + '/js/time.js');
  assert.equal(r.status, 200);
  assert.match(r.headers.get('content-type'), /^text\/javascript/);
  assert.equal((await fetch(s.url + '/nope.js')).status, 404);
  for (const p of ['/../package.json', '/%2e%2e/package.json', '/..%2fpackage.json', '/js/../../package.json']) {
    const x = await fetch(s.url + p);
    assert.equal(x.status, 404, p);
  }
  // 루트에서 package.json은 app 밖이므로 보이면 안 된다
  assert.notEqual(new URL(s.url).port, new URL(s.execUrl).port);
});

test('POST /exec config: ok, 가짜 카카오 주소, CORS 허용', async () => {
  const r = await post({ a: 'config' });
  assert.equal(r.headers.get('access-control-allow-origin'), '*');
  assert.match(r.headers.get('content-type'), /application\/json/);
  const j = await r.json();
  assert.equal(j.ok, true);
  assert.equal(j.authorizeUrl, new URL(s.execUrl).origin + '/kakao/authorize');
  assert.equal(j.kakaoKey, 'test-rest-key');
});

test('OPTIONS /exec: 405, CORS 머리글 없음', async () => {
  const r = await fetch(s.execUrl, { method: 'OPTIONS' });
  assert.equal(r.status, 405);
  assert.equal(r.headers.get('access-control-allow-origin'), null);
});

test('카카오 시험 주소: 코드로 돌려보내고 setup이 받는다', async () => {
  const bad = await fetch(new URL(s.execUrl).origin + '/kakao/authorize?client_id=x&redirect_uri=http://a.test/cb&response_type=code&state=s', { redirect: 'manual' });
  assert.equal(bad.status, 400);
  s.setKakaoUser({ id: 2002, nickname: '아빠' });
  const a = `${new URL(s.execUrl).origin}/kakao/authorize?client_id=test-rest-key&redirect_uri=${encodeURIComponent(s.url + '/?x=1#h')}&response_type=code&state=abc`;
  const r = await fetch(a, { redirect: 'manual' });
  assert.equal(r.status, 302);
  const loc = new URL(r.headers.get('location'));
  assert.equal(loc.origin, s.url);
  assert.equal(loc.searchParams.get('x'), '1');
  assert.equal(loc.searchParams.get('state'), 'abc');
  assert.equal(loc.hash, '');
  const code = loc.searchParams.get('code');
  assert.match(code, /^test-\d+$/);
  const j = await (await post({ a: 'setup', code, redirect: s.url + '/?x=1', recordName: '우리' })).json();
  assert.equal(j.ok, true);
  assert.equal(j.me.name, '아빠');
});
