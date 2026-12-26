// 구글로 시작(기록 주인) · 초대받은 가족은 카카오나 구글: 구글 창·드라이브·시트 API는 page.route로, 구글 사용자 정보는 가짜 서버가 흉내.
import test, { before, after } from 'node:test';
import assert from 'node:assert/strict';
import { chromium } from './pw.mjs';
import { startServer } from './server.mjs';
import { setupFamily, joinAs, seedBabies, api, noHScroll, shot } from './helpers.mjs';
import { mockGoogle, driveRecords, SCRIPT } from './google-mock.mjs';

let srv, browser, admin;
before(async () => {
  srv = await startServer(); browser = await chromium.launch();
  admin = await setupFamily(srv); // 카카오로 시작한 주인(엄마)
  await seedBabies(srv, admin.k, [{ name: '하준', birth: Date.UTC(2026, 10, 1, 15) }, { name: '서아', sex: '여아', birth: Date.UTC(2026, 10, 1, 15) }]);
  srv.setGoogleUser('tok-other', { sub: 'g-other', email: 'stranger@example.com', name: '남' });
  srv.setGoogleUser('tok-aunt', { sub: 'g-aunt', email: 'aunt@example.com', name: '이모' });
});
after(async () => { await browser?.close(); await srv?.close(); });

async function phone(width = 390, { token, records } = {}) {
  const ctx = await browser.newContext({ viewport: { width, height: 844 }, deviceScaleFactor: 1, serviceWorkers: 'block' });
  if (token) await ctx.addInitScript((t) => { window.__gTok = t; }, token);
  const calls = await mockGoogle(ctx, { replies: driveRecords(records || [{ id: 'sheet-home-0001', name: '토닥이네', address: srv.execUrl }]) });
  const page = await ctx.newPage();
  const errors = [];
  page.on('pageerror', (e) => errors.push(String(e)));
  return { ctx, page, errors, calls };
}
const btn = (page, name) => page.getByRole('button', { name, exact: true });
const lsState = async (page) => JSON.parse(await page.evaluate(() => localStorage.getItem('bl.state')) || '{}');

test('첫 화면(초대 없음): 구글로 시작만, 초대 안내·새 기록·시트 주소 링크 없음', async () => {
  const { ctx, page, errors } = await phone(390);
  try {
    await page.goto(srv.url + '/');
    await page.locator('[data-login=google]').waitFor();
    assert.equal(await page.locator('[data-login=kakao]').count(), 0);
    assert.equal(await page.locator('.lhint, .lnks').count(), 0);
    await page.getByText('기록은 내 구글 드라이브에').waitFor();
    await noHScroll(page);
    await shot(page, 'login-google-390.png');
    assert.deepEqual(errors, []);
  } finally { await ctx.close(); }
});

test('주인이 새 기기에서 구글로 시작 → 드라이브에서 기록을 찾아 같은 기록 홈(카카오로 만든 관리자와 같은 사람)', async () => {
  const { ctx, page, errors, calls } = await phone(390);
  try {
    await page.goto(srv.url + '/');
    await page.locator('[data-login=google]').click();
    await page.waitForSelector('[data-view="home"] .baby');
    assert.deepEqual(await page.locator('.baby .bn').allInnerTexts(), ['하준', '서아']);
    const st = await lsState(page);
    assert.equal(st.me.id, admin.me.id);
    assert.equal(st.me.role, '관리자');
    assert.equal(await page.evaluate(() => localStorage.getItem('bl.endpoint')), srv.execUrl);
    assert.ok(calls.some((c) => c.key.startsWith('GET https://www.googleapis.com/drive/v3/files') && c.auth === 'Bearer tok-test'));
    const cfg = await page.evaluate(() => window.__gisCfg);
    // 주인 쪽: 서버 업데이트 권한도 같은 창에서(체크를 풀어도 로그인은 됨)
    assert.deepEqual(cfg.scope.split(' ').sort(), ['https://www.googleapis.com/auth/drive.file', 'https://www.googleapis.com/auth/script.deployments', 'https://www.googleapis.com/auth/script.projects', 'https://www.googleapis.com/auth/userinfo.email']);
    assert.equal(await page.evaluate(() => Object.keys(localStorage).filter((k) => /tok-test|owner@example\.com/.test(k + localStorage.getItem(k))).length), 0, '토큰·구글 계정을 저장하지 않음');
    assert.deepEqual(errors, []);
  } finally { await ctx.close(); }
});

test('기록이 여럿이면 기록 이름으로 고름, 하나도 없으면 안내', async () => {
  let { ctx, page, errors } = await phone(390, { records: [
    { id: 'sheet-old-00001', name: '예전 기록', address: srv.macroUrl('old-dep') },
    { id: 'sheet-home-0001', name: '토닥이네', address: srv.execUrl },
    { id: 'sheet-noaddr-01', name: '주소 없음' },
  ] });
  try {
    await page.goto(srv.url + '/');
    await page.locator('[data-login=google]').click();
    await page.locator('.sheet [data-record]').first().waitFor();
    assert.deepEqual(await page.locator('.sheet [data-record] b').allInnerTexts(), ['예전 기록', '토닥이네']);
    await page.locator('.sheet [data-record="sheet-home-0001"]').click();
    await page.waitForSelector('[data-view="home"] .baby');
    assert.deepEqual(errors, []);
  } finally { await ctx.close(); }
  ({ ctx, page, errors } = await phone(390, { records: [] }));
  try {
    await page.goto(srv.url + '/');
    await page.locator('[data-login=google]').click();
    await page.getByText('내 구글 드라이브에 기록 없음').waitFor();
    assert.deepEqual(errors, []);
  } finally { await ctx.close(); }
});

test('남의 구글 계정은 "이 기록의 가족이 아님"', async () => {
  const { ctx, page, errors } = await phone(390, { token: 'tok-other' });
  try {
    await page.goto(srv.url + '/#s=' + encodeURIComponent(srv.execUrl));
    await page.locator('[data-login=google]').click();
    await page.getByText('이 기록의 가족이 아님').waitFor();
    assert.equal(await page.evaluate(() => localStorage.getItem('bl.key')), null);
    assert.deepEqual(errors, []);
  } finally { await ctx.close(); }
});

test('초대 링크: 카카오·구글 둘 다, 가족은 쓴 초대 링크를 새 기기에서 다시 열어 카카오로 → 홈', async () => {
  const inv = await api(srv, 'invite.create', { k: admin.k, role: '기록' });
  const dad = { id: 1002, nickname: '아빠' };
  const first = await joinAs(srv, admin.k, '기록', dad); // 아빠는 다른 초대로 이미 참여
  const { ctx, page, errors } = await phone(390);
  try {
    srv.setKakaoUser(dad);
    await page.goto(`${srv.url}/#s=${encodeURIComponent(srv.execUrl)}&i=${inv.code}`);
    await page.locator('[data-login=kakao]').waitFor();
    assert.deepEqual(await page.locator('[data-login]').evaluateAll((els) => els.map((e) => e.dataset.login)), ['kakao', 'google']);
    await shot(page, 'login-invite-390.png');
    await page.locator('[data-login=kakao]').click();
    await btn(page, '참여').click();
    await page.waitForSelector('[data-view="home"] .baby');
    assert.equal((await lsState(page)).me.id, first.me.id);
    assert.deepEqual(errors, []);
  } finally { await ctx.close(); }
});

test('구글로 초대받은 가족: 초대 링크 → 구글로 시작 → 홈, 설정 가족 줄에 구글 표시', async () => {
  const inv = await api(srv, 'invite.create', { k: admin.k, role: '보기' });
  const { ctx, page, errors } = await phone(390, { token: 'tok-aunt' });
  try {
    await page.goto(`${srv.url}/#s=${encodeURIComponent(srv.execUrl)}&i=${inv.code}`);
    await page.locator('[data-login=google]').click();
    await page.waitForSelector('[data-view="home"] .baby');
    const st = await lsState(page);
    assert.deepEqual([st.me.id, st.me.role, st.me.kind], ['google:g-aunt', '보기', '구글']);
    await page.locator('.sheet.namedlg').waitFor().then(() => page.keyboard.press('Escape')).catch(() => {});
    await page.locator('#tabbar [data-tab="settings"]').click();
    await page.locator('.mecard [data-kind=google]').waitFor();
    await page.locator('[data-row=family]').click();
    await page.locator('[data-member="google:g-aunt"]').waitFor();
    await page.locator(`[data-member="${admin.me.id}"]`).waitFor();
    assert.deepEqual(errors, []);
  } finally { await ctx.close(); }
});

test('옛 서버(구글 로그인 모름): "서버 업데이트 필요 · 쓰던 기기에서 설정 → 서버 → 업데이트 먼저"', async () => {
  const { ctx, page, errors } = await phone(390);
  srv.setOldServer(true);
  try {
    await page.goto(srv.url + '/');
    await page.locator('[data-login=google]').click();
    await page.getByText('서버 업데이트 필요').waitFor();
    await page.getByText('쓰던 기기에서 설정 → 서버 → 업데이트 먼저').waitFor();
    assert.deepEqual(errors, []);
  } finally { srv.setOldServer(false); await ctx.close(); }
});

test('주인이 구글로 시작할 때 서버가 옛 버전이면 저절로 업데이트(같은 구글 창), "서버 업데이트 중 → 완료"', async () => {
  const exec = srv.macroUrl('dep-t');
  const ctx = await browser.newContext({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 1, serviceWorkers: 'block' });
  const calls = await mockGoogle(ctx, { appVersion: 'newer-version', replies: {
    ...driveRecords([{ id: 'sheet-home-0001', name: '토닥이네', address: exec }]),
    [`PUT ${SCRIPT}/script-test-id-0123456789/content`]: { body: { scriptId: 'script-test-id-0123456789' } },
    [`POST ${SCRIPT}/script-test-id-0123456789/versions`]: { body: { versionNumber: 7 } },
    [`PUT ${SCRIPT}/script-test-id-0123456789/deployments/dep-t`]: { body: { deploymentId: 'dep-t' } },
  } });
  const page = await ctx.newPage();
  const errors = [];
  page.on('pageerror', (e) => errors.push(String(e)));
  try {
    await page.goto(srv.url + '/');
    // 알림 글을 모두 모음(금방 사라지거나 다음 알림이 덮어도 확인되게)
    await page.evaluate(() => { window.__toasts = []; new MutationObserver(() => document.querySelectorAll('.toast').forEach((t) => { const x = t.textContent; if (!window.__toasts.includes(x)) window.__toasts.push(x); })).observe(document.body, { childList: true, subtree: true, characterData: true }); });
    await page.locator('[data-login=google]').click();
    await page.waitForSelector('[data-view="home"] .baby');
    const keys = calls.map((c) => c.key);
    assert.ok(keys.includes(`PUT ${SCRIPT}/script-test-id-0123456789/deployments/dep-t`), JSON.stringify(keys));
    const put = calls.find((c) => c.key.endsWith('/content'));
    assert.ok(put.body.files.some((f) => f.name === '코드'));
    const seen = await page.evaluate(() => window.__toasts);
    assert.ok(seen.some((t) => t.includes('서버 업데이트 중')) && seen.some((t) => t.includes('서버 업데이트 완료')), JSON.stringify(seen));
    assert.deepEqual(errors, []);
  } finally { await ctx.close(); }
});
