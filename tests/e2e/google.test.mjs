// 구글로 시트 만들기 · 서버 업데이트: 구글 로그인 스크립트와 구글 API는 page.route로 흉내(이 컨테이너는 구글에 못 감).
import test, { before, after } from 'node:test';
import assert from 'node:assert/strict';
import { chromium } from './pw.mjs';
import { startServer } from './server.mjs';
import { setupFamily, joinAs, noHScroll, shot } from './helpers.mjs';
import { SHEETS, SCRIPT, API_OFF, mockGoogle, happy } from './google-mock.mjs';

let srv, browser;
const shared = {}; // 설정 시험끼리: 관리자 열쇠
before(async () => { srv = await startServer(); browser = await chromium.launch(); });
after(async () => { await browser?.close(); await srv?.close(); });

async function phone({ width = 375, height = 812 } = {}) {
  const ctx = await browser.newContext({ viewport: { width, height }, deviceScaleFactor: 1, serviceWorkers: 'block' });
  const page = await ctx.newPage();
  const errors = [];
  page.on('pageerror', (e) => errors.push(String(e)));
  return { ctx, page, errors };
}
const btn = (page, name) => page.getByRole('button', { name, exact: true });
const lsGet = (page, k) => page.evaluate((x) => localStorage.getItem(x), k);
const current = (page) => page.locator('.gsteps li[aria-current=step]').innerText();

test('구글 클라이언트 ID가 비어 있으면 구글 버튼 없이 시트 주소 입력만', async () => {
  const { ctx, page, errors } = await phone();
  try {
    await page.goto(srv.url + '/');
    await page.evaluate(() => import('./js/shell.js').then((m) => m.showView('setup')));
    await page.getByLabel('시트 주소').waitFor();
    assert.equal(await page.getByText('구글로 시트 만들기').count(), 0);
    assert.deepEqual(errors, []);
  } finally { await ctx.close(); }
});

test('구글로 시트 만들기: 구글 연결 → 시트·서버 → 허용(새 창) → 구글로 시작(시트 주인 = 관리자) → 아기 추가', async () => {
  const fresh = await startServer(); // 아직 관리자가 없는 새 서버
  const { ctx, page, errors } = await phone();
  try {
    const execUrl = fresh.macroUrl('dep-t');
    fresh.setNeedAllow(true);
    const calls = await mockGoogle(ctx, { replies: happy(execUrl) });
    await page.goto(fresh.url + '/');
    await page.evaluate(() => import('./js/shell.js').then((m) => m.showView('setup')));
    const go = btn(page, '구글로 시트 만들기');
    await go.waitFor();
    assert.equal(await current(page), '1\n구글 연결');
    await noHScroll(page);
    await shot(page, 'google-setup-1-start.png');
    // 작은 링크 둘: 방법 보기(안내), 시트 주소 직접 입력(예전 방법)
    assert.equal(await page.getByRole('link', { name: '방법 보기' }).getAttribute('href'), 'guide/start.html');
    await btn(page, '시트 주소 직접 입력').click();
    await page.getByLabel('시트 주소').waitFor();
    await page.getByRole('button', { name: '뒤로' }).click();
    await go.click();
    await btn(page, '허용').waitFor();
    assert.match(await current(page), /허용/);
    assert.equal(await page.locator('.gsteps li.done').count(), 2);
    await shot(page, 'google-setup-3-allow.png');
    // 구글에 보낸 요청: 순서와 토큰, 서버 코드에 카카오 키
    assert.deepEqual(calls.map((c) => c.key), [`POST ${SHEETS}`, `POST ${SCRIPT}`, `PUT ${SCRIPT}/script-t/content`, `POST ${SCRIPT}/script-t/versions`, `POST ${SCRIPT}/script-t/deployments`]);
    assert.ok(calls.every((c) => c.auth === 'Bearer tok-test'));
    assert.deepEqual(calls[1].body, { title: '토닥', parentId: 'sheet-t' });
    const code = calls[2].body.files.find((f) => f.name === '코드').source;
    assert.match(code, /^const KAKAO_REST_KEY = 'test-rest-key';$/m);
    assert.match(code, /^const KAKAO_CLIENT_SECRET = '';$/m);
    const cfg = await page.evaluate(() => window.__gisCfg);
    assert.equal(cfg.client_id, 'test-client.apps.googleusercontent.com');
    assert.equal(cfg.scope.split(' ').length, 4);
    assert.match(cfg.scope, /userinfo\.email/);
    assert.equal(JSON.parse(await lsGet(page, 'bl.gsetup')).endpoint, execUrl);
    // 허용 전에는 넘어가지 않음 → [확인]은 "허용 필요"
    await btn(page, '확인').click();
    await page.getByText('허용 필요').waitFor();
    // 허용: 새 창에 주소가 열리고(구글 허용 화면 자리) 연결 완료 페이지
    const [popup] = await Promise.all([ctx.waitForEvent('page'), btn(page, '허용').click()]);
    await popup.waitForLoadState();
    assert.equal(popup.url(), execUrl);
    await popup.getByText('토닥 연결 완료').waitFor();
    await popup.close();
    // 3초마다 묻다가 답하면 구글로 시작 단계로(만들 때 받은 토큰으로 바로 관리자)
    await page.locator('.gsteps li[aria-current=step]', { hasText: '구글로 시작' }).waitFor({ timeout: 10000 });
    await shot(page, 'google-setup-4-start.png');
    await page.locator('.gsetup [data-login=google]').click();
    await page.waitForSelector('[data-view="baby-edit"]');
    const me = await page.evaluate(() => JSON.parse(localStorage.getItem('bl.state') || '{}').me);
    assert.equal(me && me.role, '관리자');
    assert.equal(me && me.kind, '구글');
    assert.equal(await lsGet(page, 'bl.endpoint'), execUrl);
    assert.equal(await lsGet(page, 'bl.gsetup'), null);
    assert.deepEqual(errors, []);
  } finally { await ctx.close(); await fresh.close(); }
});

test('Apps Script API 스위치가 꺼져 있으면 스위치 켜기 → 다시 시도, 시트는 하나만', async () => {
  const fresh = await startServer();
  const { ctx, page, errors } = await phone({ width: 320, height: 640 });
  try {
    const execUrl = fresh.macroUrl('dep-t');
    let off = true;
    const replies = { ...happy(execUrl), [`POST ${SCRIPT}`]: () => (off ? API_OFF : { body: { scriptId: 'script-t' } }) };
    const calls = await mockGoogle(ctx, { replies });
    await page.goto(fresh.url + '/');
    await page.evaluate(() => import('./js/shell.js').then((m) => m.showView('setup')));
    await btn(page, '구글로 시트 만들기').click();
    await page.getByText('스위치 켜기 필요').waitFor();
    assert.match(await current(page), /시트·서버 만들기/);
    assert.equal(await page.getByRole('link', { name: '스위치 켜기' }).getAttribute('href'), 'https://script.google.com/home/usersettings');
    await noHScroll(page);
    await shot(page, 'google-setup-2-switch.png');
    assert.deepEqual(JSON.parse(await lsGet(page, 'bl.gsetup')), { spreadsheetId: 'sheet-t' });
    off = false;
    await btn(page, '다시 시도').click();
    // 허용은 이미 된 서버: 바로 구글로 시작 단계
    await page.locator('.gsteps li[aria-current=step]', { hasText: '구글로 시작' }).waitFor();
    assert.equal(calls.filter((c) => c.key === `POST ${SHEETS}`).length, 1);
    assert.equal(calls.filter((c) => c.key === `POST ${SCRIPT}`).length, 2);
    // 앱을 껐다 켜도 이어서(허용 단계부터, 구글에 다시 보내지 않음)
    const n = calls.length;
    await page.reload();
    await page.evaluate(() => import('./js/shell.js').then((m) => m.showView('setup')));
    await page.locator('.gsteps li[aria-current=step]', { hasText: '구글로 시작' }).waitFor();
    assert.equal(calls.length, n);
    assert.deepEqual(errors, []);
  } finally { await ctx.close(); await fresh.close(); }
});

test('처음부터 다시: 남은 진행 상황(지워진 시트)으로 막혀도 새로 시작, 허용 단계에서도 빠져나옴', async () => {
  const fresh = await startServer();
  const { ctx, page, errors } = await phone({ width: 320, height: 640 });
  try {
    const execUrl = fresh.macroUrl('dep-t');
    // 다른 계정이나 지워진 시트를 가리키는 진행 상황: 그 시트에 스크립트를 붙이면 404
    const replies = { ...happy(execUrl), [`POST ${SCRIPT}`]: (b) => (b.parentId === 'sheet-t' ? { body: { scriptId: 'script-t' } } : { status: 404, body: { error: { code: 404, message: 'Requested entity was not found.' } } }) };
    const calls = await mockGoogle(ctx, { replies });
    await ctx.addInitScript(() => { if (!sessionStorage.getItem('seeded')) { sessionStorage.setItem('seeded', '1'); localStorage.setItem('bl.gsetup', JSON.stringify({ spreadsheetId: 'stale-sheet' })); } });
    await page.goto(fresh.url + '/');
    await page.evaluate(() => import('./js/shell.js').then((m) => m.showView('setup')));
    await btn(page, '처음부터 다시').waitFor(); // 진행 상황이 남아 있으면 첫 화면에도
    await btn(page, '구글로 시트 만들기').click();
    await page.getByText('구글 연결 필요').waitFor();
    await btn(page, '다시 시도').click();
    await page.getByText('구글 연결 필요').waitFor();
    assert.equal(calls.filter((c) => c.key === `POST ${SHEETS}`).length, 0);
    await btn(page, '시트 주소 직접 입력').waitFor();
    await noHScroll(page);
    await btn(page, '처음부터 다시').click();
    await btn(page, '구글로 시트 만들기').waitFor();
    assert.equal(await lsGet(page, 'bl.gsetup'), null);
    assert.equal(await btn(page, '처음부터 다시').count(), 0);
    fresh.setNeedAllow(true);
    await btn(page, '구글로 시트 만들기').click();
    await btn(page, '허용').waitFor();
    assert.equal(calls.filter((c) => c.key === `POST ${SHEETS}`).length, 1);
    assert.equal(calls.filter((c) => c.key === `POST ${SCRIPT}`).at(-1).body.parentId, 'sheet-t');
    // 허용 단계(막다른 곳이던 곳)에서도 두 링크가 있고, 처음부터 다시는 저장된 주소까지 지움
    await btn(page, '시트 주소 직접 입력').waitFor();
    await page.evaluate((u) => localStorage.setItem('bl.endpoint', u), execUrl); // 허용 확인 중 저장됐다고 치고
    await btn(page, '처음부터 다시').click();
    await btn(page, '구글로 시트 만들기').waitFor();
    assert.equal(await lsGet(page, 'bl.gsetup'), null);
    assert.equal(await lsGet(page, 'bl.endpoint'), null);
    assert.deepEqual(errors, []);
  } finally { await ctx.close(); await fresh.close(); }
});

test('구글 창을 닫거나 거절하면 "구글 연결 필요" + 다시 시도', async () => {
  const fresh = await startServer();
  const { ctx, page } = await phone();
  try {
    await mockGoogle(ctx, { replies: happy(fresh.macroUrl('dep-t')) });
    await ctx.route('https://accounts.google.com/gsi/client', (r) => r.fulfill({ contentType: 'text/javascript',
      body: `window.google={accounts:{oauth2:{initTokenClient(c){return{requestAccessToken(){setTimeout(()=>c.error_callback({type:'popup_closed'}),0)}}}}}};` }));
    await page.goto(fresh.url + '/');
    await page.evaluate(() => import('./js/shell.js').then((m) => m.showView('setup')));
    await btn(page, '구글로 시트 만들기').click();
    await page.getByText('구글 연결 필요').waitFor();
    await btn(page, '다시 시도').waitFor();
  } finally { await ctx.close(); await fresh.close(); }
});

// 설정(관리자): 서버 줄
async function adminPhone(ctx, fam, execUrl) {
  await ctx.addInitScript(([k, e]) => { try { if (!localStorage.getItem('bl.key')) { localStorage.setItem('bl.key', k); localStorage.setItem('bl.endpoint', e); } } catch {} }, [fam.k, execUrl]);
  const page = await ctx.newPage();
  const errors = [];
  page.on('pageerror', (e) => errors.push(String(e)));
  await page.goto(`${srv.url}/#s=${encodeURIComponent(execUrl)}`);
  await page.waitForSelector('.tabbar button:visible');
  await page.locator('[data-tab=settings]').click();
  return { page, errors };
}

test('설정 → 서버: 최신이면 "최신", 아니면 [업데이트] → 새 코드·새 버전·같은 배포 옮기기 → 최신', async () => {
  const fam = await setupFamily(srv);
  shared.fam = fam;
  const execUrl = srv.macroUrl('dep-fam');
  {
    const ctx = await browser.newContext({ viewport: { width: 375, height: 812 }, serviceWorkers: 'block' });
    try {
      await mockGoogle(ctx);
      const { page, errors } = await adminPhone(ctx, fam, execUrl);
      await page.waitForTimeout(800);
      assert.equal(await page.locator('[data-row=server]').count(), 0, '최신이면 줄 없음');
      assert.deepEqual(errors, []);
    } finally { await ctx.close(); }
  }
  const ctx = await browser.newContext({ viewport: { width: 320, height: 640 }, serviceWorkers: 'block' });
  try {
    const replies = {
      [`PUT ${SCRIPT}/script-test-id-0123456789/content`]: { body: { scriptId: 'script-test-id-0123456789' } },
      [`POST ${SCRIPT}/script-test-id-0123456789/versions`]: { body: { versionNumber: 9 } },
      [`PUT ${SCRIPT}/script-test-id-0123456789/deployments/dep-fam`]: { body: { deploymentId: 'dep-fam' } },
    };
    const calls = await mockGoogle(ctx, { replies, appVersion: 'f00d000000' });
    const { page, errors } = await adminPhone(ctx, fam, execUrl);
    const row = page.locator('[data-row=server]');
    await row.filter({ hasText: '업데이트' }).waitFor();
    await noHScroll(page);
    await row.scrollIntoViewIfNeeded();
    await shot(page, 'google-settings-update.png');
    await row.click();
    await row.waitFor({ state: 'detached' });
    assert.deepEqual(calls.map((c) => c.key), [`PUT ${SCRIPT}/script-test-id-0123456789/content`, `POST ${SCRIPT}/script-test-id-0123456789/versions`, `PUT ${SCRIPT}/script-test-id-0123456789/deployments/dep-fam`]);
    assert.deepEqual(calls[2].body, { deploymentConfig: { scriptId: 'script-test-id-0123456789', versionNumber: 9, manifestFileName: 'appsscript', description: '토닥' } });
    const files = calls[0].body.files;
    assert.equal(JSON.parse(files.find((f) => f.name === 'appsscript').source).webapp.access, 'ANYONE_ANONYMOUS');
    assert.match(files.find((f) => f.name === '코드').source, /^const KAKAO_REST_KEY = 'test-rest-key';$/m);
    assert.equal(await lsGet(page, 'bl.endpoint'), execUrl); // 주소 그대로
    assert.deepEqual(errors, []);
  } finally { await ctx.close(); }
});

test('설정 → 서버: 업데이트 중 스위치가 꺼져 있으면 한 줄 안내 + 스위치 켜기 + 다시 시도', async () => {
  assert.ok(shared.fam, '앞 시험의 관리자');
  const ctx = await browser.newContext({ viewport: { width: 375, height: 812 }, serviceWorkers: 'block' });
  try {
    const calls = await mockGoogle(ctx, { replies: { [`PUT ${SCRIPT}/script-test-id-0123456789/content`]: API_OFF }, appVersion: 'f00d000000' });
    const { page, errors } = await adminPhone(ctx, shared.fam, srv.macroUrl('dep-fam'));
    const row = page.locator('[data-row=server]');
    await row.filter({ hasText: '업데이트' }).click();
    await row.filter({ hasText: '스위치 켜기 필요' }).waitFor();
    await row.filter({ hasText: '다시 시도' }).waitFor();
    assert.equal(await page.locator('[data-row=server-switch]').getAttribute('href'), 'https://script.google.com/home/usersettings');
    assert.equal(calls.length, 1);
    await noHScroll(page);
    assert.deepEqual(errors, []);
  } finally { await ctx.close(); }
});

test('설정 → 서버: 관리자가 아니면 줄이 없음', async () => {
  const dad = await joinAs(srv, shared.fam.k, '기록', { id: 1002, nickname: '아빠' });
  const ctx = await browser.newContext({ viewport: { width: 375, height: 812 }, serviceWorkers: 'block' });
  try {
    await mockGoogle(ctx, { appVersion: 'f00d000000' });
    const asked = [];
    ctx.on('request', (r) => { if (r.method() === 'POST' && /"a":"config"/.test(r.postData() || '')) asked.push(r.url()); });
    const { page } = await adminPhone(ctx, dad, srv.macroUrl('dep-fam'));
    // 관리자면 설정을 붙이는 순간 config를 묻는다: 기록 권한은 묻지도 않고 줄도 없음
    await page.locator('[data-row=siri]').waitFor();
    assert.deepEqual(asked, []);
    assert.equal(await page.locator('[data-row=server]').count(), 0);
  } finally { await ctx.close(); }
});
