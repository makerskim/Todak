// 구글로 시트 만들기(app/js/google-setup.js): 가짜 fetch로 구글에 보내는 주소·본문을 확인한다.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  SCOPES, createSetup, updateServer, fillServerCode, deploymentIdFromUrl, endpointOf, GoogleError, loadServerCode,
} from '../../app/js/google-setup.js';

const CODE = "// 머리글\nconst KAKAO_REST_KEY = '';\nconst KAKAO_CLIENT_SECRET = '';\nconst SERVER_VERSION = 'abc';\nfunction doPost() {}\n";
const TOKEN = 'tok-1';
const SHEETS = 'https://sheets.googleapis.com/v4/spreadsheets';
const SCRIPT = 'https://script.googleapis.com/v1/projects';

const res = (status, body) => ({ ok: status >= 200 && status < 300, status, text: async () => (body === undefined ? '' : JSON.stringify(body)), json: async () => body });

// 가짜 구글: 요청을 모두 적어 두고, routes[method url]로 답함
function fakeGoogle(routes = {}) {
  const calls = [];
  const fetch = async (url, init = {}) => {
    const method = (init.method || 'GET').toUpperCase();
    const body = init.body ? JSON.parse(init.body) : undefined;
    calls.push({ method, url, body, headers: init.headers || {} });
    const key = `${method} ${url}`;
    const r = routes[key];
    if (r) return typeof r === 'function' ? r({ body, calls }) : r;
    if (key === `POST ${SHEETS}`) return res(200, { spreadsheetId: 'sheet-1', spreadsheetUrl: 'https://docs.google.com/x' });
    if (key === `POST ${SCRIPT}`) return res(200, { scriptId: 'script-1' });
    if (key === `PUT ${SCRIPT}/script-1/content`) return res(200, { scriptId: 'script-1', files: body.files });
    if (key === `POST ${SCRIPT}/script-1/versions`) return res(200, { versionNumber: 3 });
    if (key === `POST ${SCRIPT}/script-1/deployments`) return res(200, { deploymentId: 'dep-1', entryPoints: [{ entryPointType: 'WEB_APP', webApp: { url: 'https://script.google.com/macros/s/dep-1/exec' } }] });
    if (key === `PUT ${SCRIPT}/script-1/deployments/dep-1`) return res(200, { deploymentId: 'dep-1' });
    throw new Error('모르는 요청: ' + key);
  };
  return { fetch, calls };
}

const API_OFF = res(403, { error: { code: 403, status: 'PERMISSION_DENIED', message: 'User has not enabled the Apps Script API. Enable it by visiting https://script.google.com/home/usersettings then retry. If you enabled this API recently, wait a few minutes for the action to propagate to our systems and retry.' } });

test('범위 네 개: 내가 만든 파일, 스크립트 프로젝트, 배포, 이메일(다 만든 뒤 구글로 시작)', () => {
  assert.deepEqual(SCOPES, [
    'https://www.googleapis.com/auth/drive.file',
    'https://www.googleapis.com/auth/script.projects',
    'https://www.googleapis.com/auth/script.deployments',
    'https://www.googleapis.com/auth/userinfo.email',
  ]);
});

test('처음 만들기: 시트 → 스크립트(시트에 붙임) → 코드 올리기 → 버전 → 웹 앱 배포, 주소는 /exec', async () => {
  const g = fakeGoogle();
  const saved = [];
  const out = await createSetup({ fetch: g.fetch, token: TOKEN, code: CODE, kakaoKey: 'REST123', save: (p) => saved.push({ ...p }) });
  assert.equal(out.endpoint, 'https://script.google.com/macros/s/dep-1/exec');
  assert.deepEqual(g.calls.map((c) => `${c.method} ${c.url}`), [
    `POST ${SHEETS}`, `POST ${SCRIPT}`, `PUT ${SCRIPT}/script-1/content`, `POST ${SCRIPT}/script-1/versions`, `POST ${SCRIPT}/script-1/deployments`,
  ]);
  for (const c of g.calls) {
    assert.equal(c.headers.Authorization, 'Bearer ' + TOKEN);
    assert.match(c.headers['Content-Type'], /application\/json/);
  }
  assert.deepEqual(g.calls[0].body, { properties: { title: '토닥 기록', locale: 'ko_KR', timeZone: 'Asia/Seoul' } });
  assert.deepEqual(g.calls[1].body, { title: '토닥', parentId: 'sheet-1' });
  const files = g.calls[2].body.files;
  assert.deepEqual(files.map((f) => [f.name, f.type]), [['appsscript', 'JSON'], ['코드', 'SERVER_JS']]);
  const manifest = JSON.parse(files[0].source);
  assert.deepEqual(manifest, { timeZone: 'Asia/Seoul', runtimeVersion: 'V8', exceptionLogging: 'STACKDRIVER', webapp: { executeAs: 'USER_DEPLOYING', access: 'ANYONE_ANONYMOUS' } });
  assert.equal('oauthScopes' in manifest, false);
  assert.match(files[1].source, /^const KAKAO_REST_KEY = 'REST123';$/m);
  assert.match(files[1].source, /^const KAKAO_CLIENT_SECRET = '';$/m);
  assert.match(files[1].source, /function doPost\(\)/);
  assert.equal(g.calls[3].body.description, '토닥');
  assert.deepEqual(g.calls[4].body, { versionNumber: 3, manifestFileName: 'appsscript', description: '토닥' });
  // 진행 상황을 단계마다 저장(다시 시도할 때 두 번 만들지 않게)
  assert.deepEqual(saved.at(-1), { spreadsheetId: 'sheet-1', scriptId: 'script-1', versionNumber: 3, deploymentId: 'dep-1', endpoint: out.endpoint });
  assert.equal(saved[0].spreadsheetId, 'sheet-1');
});

test('Apps Script API 스위치가 꺼져 있으면 api_off, 만든 시트는 기억하고 다시 시도하면 시트를 또 만들지 않음', async () => {
  let off = true;
  const g = fakeGoogle({ [`POST ${SCRIPT}`]: () => (off ? API_OFF : res(200, { scriptId: 'script-1' })) });
  let progress = {};
  const save = (p) => { progress = { ...p }; };
  await assert.rejects(createSetup({ fetch: g.fetch, token: TOKEN, code: CODE, kakaoKey: 'K', progress, save }), (e) => e instanceof GoogleError && e.code === 'api_off');
  assert.deepEqual(progress, { spreadsheetId: 'sheet-1' });
  off = false;
  const n = g.calls.length;
  const out = await createSetup({ fetch: g.fetch, token: TOKEN, code: CODE, kakaoKey: 'K', progress, save });
  assert.equal(out.endpoint, 'https://script.google.com/macros/s/dep-1/exec');
  const after = g.calls.slice(n).map((c) => `${c.method} ${c.url}`);
  assert.equal(after.includes(`POST ${SHEETS}`), false);
  assert.equal(after[0], `POST ${SCRIPT}`);
});

test('이미 배포까지 끝난 진행 상황이면 구글에 다시 보내지 않고 같은 주소', async () => {
  const g = fakeGoogle();
  const progress = { spreadsheetId: 'sheet-1', scriptId: 'script-1', deploymentId: 'dep-1', endpoint: 'https://script.google.com/macros/s/dep-1/exec' };
  const out = await createSetup({ fetch: g.fetch, token: TOKEN, code: CODE, kakaoKey: 'K', progress });
  assert.equal(out.endpoint, progress.endpoint);
  assert.equal(g.calls.length, 0);
});

test('오류 종류: 401 → auth, 429·500 → busy, 프로젝트 쪽 API 꺼짐(403 다른 글) → google, 연결 끊김 → network', async () => {
  const cases = [
    [res(401, { error: { code: 401, message: 'Request had invalid authentication credentials.' } }), 'auth'],
    [res(429, { error: { code: 429, message: 'Quota exceeded' } }), 'busy'],
    [res(500, { error: { code: 500, message: 'Internal error' } }), 'busy'],
    [res(403, { error: { code: 403, message: 'Google Sheets API has not been used in project 1 before or it is disabled.' } }), 'google'],
    [res(400, 'not json'), 'google'],
  ];
  for (const [r, code] of cases) {
    const g = fakeGoogle({ [`POST ${SHEETS}`]: r });
    await assert.rejects(createSetup({ fetch: g.fetch, token: TOKEN, code: CODE, kakaoKey: 'K' }), (e) => e instanceof GoogleError && e.code === code, code);
  }
  const down = async () => { throw new TypeError('Failed to fetch'); };
  await assert.rejects(createSetup({ fetch: down, token: TOKEN, code: CODE, kakaoKey: 'K' }), (e) => e.code === 'network');
});

test('배포 응답에 웹 앱 주소가 없으면 deploymentId로 /exec 주소를 만든다', () => {
  assert.equal(endpointOf({ deploymentId: 'D1' }), 'https://script.google.com/macros/s/D1/exec');
  assert.equal(endpointOf({ deploymentId: 'D1', entryPoints: [{ entryPointType: 'WEB_APP', webApp: { url: 'https://script.google.com/macros/s/D1/exec' } }] }), 'https://script.google.com/macros/s/D1/exec');
});

test('저장된 주소에서 배포 id 꺼내기(회사 계정 /a/도메인/ 주소 포함)', () => {
  assert.equal(deploymentIdFromUrl('https://script.google.com/macros/s/AKfy_x-1/exec'), 'AKfy_x-1');
  assert.equal(deploymentIdFromUrl('https://script.google.com/a/macros/example.com/s/AKfy2/exec'), 'AKfy2');
  assert.equal(deploymentIdFromUrl('https://script.google.com/macros/s/AKfy3/dev'), null);
  assert.equal(deploymentIdFromUrl('nope'), null);
});

test('서버 코드에 카카오 키 넣기: 첫 줄만 채우고 시크릿은 비움, 이상한 키는 거절', () => {
  const withSecret = CODE.replace("KAKAO_CLIENT_SECRET = ''", "KAKAO_CLIENT_SECRET = 'old'");
  const out = fillServerCode(withSecret, 'abcDEF123');
  assert.match(out, /^const KAKAO_REST_KEY = 'abcDEF123';$/m);
  assert.match(out, /^const KAKAO_CLIENT_SECRET = '';$/m);
  assert.throws(() => fillServerCode(CODE, "a'b"));
  assert.throws(() => fillServerCode(CODE, ''));
  assert.throws(() => fillServerCode('function x() {}', 'abc'));
});

const LONG = 'script-abcdefghijklmnopqrstu';
test('서버 업데이트: 새 코드 올리기 → 새 버전 → 같은 배포 id를 새 버전으로 옮김(주소 그대로)', async () => {
  const g = fakeGoogle({
    [`PUT ${SCRIPT}/${LONG}/content`]: res(200, {}),
    [`POST ${SCRIPT}/${LONG}/versions`]: res(200, { versionNumber: 7 }),
    [`PUT ${SCRIPT}/${LONG}/deployments/dep-1`]: res(200, { deploymentId: 'dep-1' }),
  });
  const out = await updateServer({ fetch: g.fetch, token: TOKEN, scriptId: LONG, endpoint: 'https://script.google.com/macros/s/dep-1/exec', code: CODE, kakaoKey: 'REST9' });
  assert.equal(out.versionNumber, 7);
  assert.deepEqual(g.calls.map((c) => `${c.method} ${c.url}`), [
    `PUT ${SCRIPT}/${LONG}/content`, `POST ${SCRIPT}/${LONG}/versions`, `PUT ${SCRIPT}/${LONG}/deployments/dep-1`,
  ]);
  assert.match(g.calls[0].body.files[1].source, /^const KAKAO_REST_KEY = 'REST9';$/m);
  assert.deepEqual(g.calls[2].body, { deploymentConfig: { scriptId: LONG, versionNumber: 7, manifestFileName: 'appsscript', description: '토닥' } });
});

test('서버 업데이트: 주소에 배포 id가 없으면 구글에 보내지 않고 거절', async () => {
  const g = fakeGoogle();
  await assert.rejects(updateServer({ fetch: g.fetch, token: TOKEN, scriptId: LONG, endpoint: 'http://127.0.0.1:1/exec', code: CODE, kakaoKey: 'K' }), (e) => e.code === 'google');
  assert.equal(g.calls.length, 0);
});

test('서버 코드 내려받기: 앱과 함께 올린 server/code.gs.txt, 받지 못하면 network', async () => {
  const seen = [];
  const ok = async (url, init) => { seen.push([url, init && init.cache]); return { ok: true, status: 200, text: async () => CODE }; };
  assert.equal(await loadServerCode(ok), CODE);
  assert.deepEqual(seen, [['server/code.gs.txt', 'no-store']]);
  await assert.rejects(loadServerCode(async () => ({ ok: false, status: 404, text: async () => '' })), (e) => e.code === 'network');
  await assert.rejects(loadServerCode(async () => ({ ok: true, status: 200, text: async () => '<html>' })), (e) => e.code === 'network');
});

test('서버 업데이트: 서버가 준 scriptId가 이상한 모양이면 구글에 보내지 않고 거절', async () => {
  for (const bad of ['', 'short', '../../x/abcdefghijklmnopqrst', 'a?b=abcdefghijklmnopqrstuv', null]) {
    const g = fakeGoogle();
    await assert.rejects(updateServer({ fetch: g.fetch, token: TOKEN, scriptId: bad, endpoint: 'https://script.google.com/macros/s/dep-1/exec', code: CODE, kakaoKey: 'K' }), (e) => e.code === 'google', String(bad));
    assert.equal(g.calls.length, 0);
  }
});

test('배포에서 실패한 뒤 다시 시도하면 만든 버전을 다시 쓰고 코드를 또 올리지 않음', async () => {
  let fail = true;
  const g = fakeGoogle({ [`POST ${SCRIPT}/script-1/deployments`]: () => (fail ? res(500, { error: { code: 500, message: 'x' } }) : res(200, { deploymentId: 'dep-1' })) });
  let progress = {};
  const save = (p) => { progress = { ...p }; };
  await assert.rejects(createSetup({ fetch: g.fetch, token: TOKEN, code: CODE, kakaoKey: 'K', save }), (e) => e.code === 'busy');
  assert.equal(progress.versionNumber, 3);
  fail = false;
  const n = g.calls.length;
  const out = await createSetup({ fetch: g.fetch, token: TOKEN, code: CODE, kakaoKey: 'K', progress, save });
  assert.deepEqual(g.calls.slice(n).map((c) => `${c.method} ${c.url}`), [`POST ${SCRIPT}/script-1/deployments`]);
  assert.equal(g.calls.at(-1).body.versionNumber, 3);
  assert.equal(out.endpoint, 'https://script.google.com/macros/s/dep-1/exec');
});
