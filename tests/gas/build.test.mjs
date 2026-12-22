import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { fileURLToPath, pathToFileURL } from 'node:url';
import path from 'node:path';
import { buildGas } from '../../tools/build-gas.mjs';
import { loadGasFile } from './load.mjs';
import { makeGoogle } from './fake-google.mjs';
import { KAKAO, post } from './helpers.mjs';

const ROOT = path.join(path.dirname(fileURLToPath(import.meta.url)), '../..');
const DIST = path.join(ROOT, 'gas/dist/코드.gs');
const dist = () => readFileSync(DIST, 'utf8');

test('묶음 파일: import/export 없음, KAKAO_REST_KEY 선언 1개', () => {
  const s = dist();
  assert.equal(/^\s*(import|export)\s/m.test(s), false);
  assert.equal((s.match(/^const KAKAO_REST_KEY\b/gm) || []).length, 1);
  assert.equal((s.match(/\bKAKAO_REST_KEY\s*=/g) || []).length, 1);
  assert.match(s, /^const KAKAO_REST_KEY = '';$/m);
  assert.equal((s.match(/^const KAKAO_CLIENT_SECRET = '';$/gm) || []).length, 1);
});

test('묶음 파일이 현재 원본의 새 빌드와 같다(낡은 파일 방지)', () => {
  assert.equal(dist(), buildGas());
});

test('묶음 파일 왕복: config → setup → 같은 opId 두 번 → pull, 기록 1줄', () => {
  const google = makeGoogle({ kakao: KAKAO });
  google.globals.PropertiesService.getScriptProperties().setProperty('KAKAO_REST_KEY', 'REST-KEY');
  const gas = loadGasFile(DIST, google.globals);
  assert.equal(post(gas, { a: 'config' }).json.ok, true);
  const s = post(gas, { a: 'setup', code: 'code-mom', redirect: 'https://x.test/cb', recordName: '우리 아기' }).json;
  assert.equal(s.ok, true);
  const op = { opId: 'o1', t: 'add', rec: { id: 'u1', babyId: 'b1', item: '소변', start: 1000 } };
  assert.equal(post(gas, { a: 'ops', k: s.k, ops: [op] }).json.results[0].ok, true);
  assert.equal(post(gas, { a: 'ops', k: s.k, ops: [op] }).json.results[0].ok, true);
  const p = post(gas, { a: 'pull', k: s.k, since: 0 }).json;
  assert.equal(p.ok, true);
  assert.equal(p.records.length, 1);
});

test('묶음 파일: SERVER_VERSION 한 줄, 앱이 아는 최신 버전(app/js/server-version.js)과 같다', async () => {
  const s = dist();
  const m = s.match(/^const SERVER_VERSION = '([0-9a-f]{10})';$/m);
  assert.ok(m, 'SERVER_VERSION 줄 없음');
  assert.equal((s.match(/\bSERVER_VERSION\s*=/g) || []).length, 1);
  const app = await import(pathToFileURL(path.join(ROOT, 'app/js/server-version.js')).href);
  assert.equal(app.SERVER_VERSION, m[1]);
});

test('앱이 내려받는 서버 코드(app/server/code.gs.txt)가 묶음 파일과 글자 하나까지 같다', () => {
  assert.equal(readFileSync(path.join(ROOT, 'app/server/code.gs.txt'), 'utf8'), dist());
});

test('묶음 파일: config가 scriptId와 serverVersion을 돌려주고, doGet은 연결 완료 페이지', () => {
  const google = makeGoogle({ kakao: KAKAO });
  const gas = loadGasFile(DIST, google.globals);
  const c = post(gas, { a: 'config' }).json;
  assert.equal(c.scriptId, 'script-test-id-0123456789');
  assert.equal(c.serverVersion, dist().match(/^const SERVER_VERSION = '([^']+)';$/m)[1]);
  const page = gas.doGet({ parameter: {} });
  assert.match(page.getContent(), /토닥 연결 완료/);
  assert.match(page.getContent(), /이 창을 닫고 토닥으로 돌아가기/);
  assert.equal(page.getTitle(), '토닥');
});
