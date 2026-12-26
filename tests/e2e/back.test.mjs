// 기기의 뒤로가기: 앱이 닫히지 않고 한 겹씩(창 → 설정 안 화면 → 탭 → 홈), 홈에서는 한 번 더 물음. 글씨는 골라지지 않음.
import test, { before, after } from 'node:test';
import assert from 'node:assert/strict';
import { chromium } from './pw.mjs';
import { startServer } from './server.mjs';
import { setupFamily, seedBabies, openPhone } from './helpers.mjs';

let srv, browser, fam;
before(async () => {
  srv = await startServer(); browser = await chromium.launch();
  fam = await setupFamily(srv, { id: 1001, nickname: '엄마' });
  await seedBabies(srv, fam.k, [{ name: '하준', birth: Date.now() - 40 * 86400e3 }, { name: '서아', birth: Date.now() - 40 * 86400e3 }]);
});
after(async () => { await browser?.close(); await srv?.close(); });

const phone = (o = {}) => openPhone(browser, srv, { k: fam.k, ...o });
const tab = (page, t) => page.locator('#tabbar button', { hasText: t }).click();
const view = (page, n) => page.waitForSelector(`#screen > [data-view="${n}"]`, { timeout: 4000 });
const depth = (page, d) => page.waitForFunction((x) => (history.state?.d || 0) === x, d, { timeout: 4000 });
const back = (page) => page.evaluate(() => history.back());
const sheets = (page) => page.locator('.sheet:not(.closing)').count();

test('뒤로가기: 창 → 가족 → 설정 → 홈 → 한 번 더 묻기, 주소는 그대로', async () => {
  const { page, errors } = await phone();
  await view(page, 'home');
  const url = page.url();
  await tab(page, '설정'); await page.locator('[data-row=family]').click(); await view(page, 'family');
  await page.getByRole('button', { name: '초대하기', exact: true }).click();
  await page.waitForSelector('.sheet'); await depth(page, 4);
  await back(page); await page.waitForFunction(() => !document.querySelector('.sheet:not(.closing)')); await view(page, 'family');
  await back(page); await view(page, 'settings');
  await back(page); await view(page, 'home'); await depth(page, 1);
  await back(page); await page.locator('.toast', { hasText: '한 번 더 누르면 앱이 닫힘' }).waitFor(); await view(page, 'home'); await depth(page, 0);
  assert.equal(page.url(), url);
  // 다시 쓰기 시작하면 다시 물음
  await tab(page, '오늘'); await view(page, 'today'); await depth(page, 2);
  await back(page); await view(page, 'home'); await depth(page, 1);
  assert.deepEqual(errors, []);
});

test('화면의 버튼으로 닫거나 탭을 여러 번 옮겨도 자리가 쌓이지 않음', async () => {
  const { page, errors } = await phone();
  await view(page, 'home');
  for (const t of ['오늘', '통계', '설정', '오늘', '통계', '설정']) await tab(page, t);
  await depth(page, 2);
  await page.locator('[data-row=night]').click(); await depth(page, 3);
  await page.keyboard.press('Escape'); await depth(page, 2);
  await page.locator('[data-row=buttons]').click(); await view(page, 'buttons'); await depth(page, 3);
  await page.getByRole('button', { name: '뒤로' }).click(); await view(page, 'settings'); await depth(page, 2);
  await tab(page, '홈'); await depth(page, 1);
  // 빠르게 여러 번 눌러도 화면과 자리가 맞음
  for (let i = 0; i < 6; i++) { await tab(page, '설정'); await tab(page, '홈'); }
  await view(page, 'home'); await depth(page, 1);
  await tab(page, '통계'); await back(page); await view(page, 'home');
  assert.equal(await sheets(page), 0);
  assert.deepEqual(errors, []);
});

test('새로고침 뒤에도 뒤로가기가 어긋나지 않음(설정 안에서 새로고침 → 홈)', async () => {
  const { page, errors } = await phone();
  await view(page, 'home');
  await tab(page, '설정'); await page.locator('[data-row=family]').click(); await depth(page, 3);
  await page.reload(); await view(page, 'home'); await depth(page, 0);
  await tab(page, '오늘'); await depth(page, 2);
  await back(page); await view(page, 'home');
  assert.deepEqual(errors, []);
});

test('오늘 항목 목록도 뒤로가기로 닫힘, 저장한 창은 그대로', async () => {
  const { page, errors } = await phone({ width: 1180, height: 820 });
  await tab(page, '홈');
  await page.locator('.tcard').first().locator('.tl8[data-item="소변"]').click();
  await depth(page, 2);
  await page.locator('.sheet').getByRole('button', { name: '저장', exact: true }).click(); await depth(page, 1);
  await page.waitForSelector('.sheet', { state: 'detached' });
  await tab(page, '오늘'); await page.locator('[data-pick]').click(); await page.waitForSelector('.imenu'); await depth(page, 3);
  await back(page); await page.waitForSelector('.imenu', { state: 'detached' }); await view(page, 'today'); await depth(page, 2);
  assert.deepEqual(errors, []);
});

test('글씨: 두 번 눌러도 골라지지 않고, 적는 칸은 골라짐', async () => {
  const { page } = await phone();
  await view(page, 'home');
  for (const t of ['홈', '오늘', '통계', '설정']) {
    await tab(page, t);
    const el = page.locator('#screen').getByText(/[가-힣]{2,}/).first();
    const b = await el.boundingBox();
    await page.mouse.dblclick(b.x + b.width / 2, b.y + b.height / 2);
    assert.equal(await page.evaluate(() => getSelection().toString()), '', t);
    await page.keyboard.press('Escape');
  }
  const free = await page.evaluate(() => [...document.querySelectorAll('#screen *')].filter((e) => !/^(INPUT|TEXTAREA)$/.test(e.tagName) && !e.closest('[data-code]') && getComputedStyle(e).userSelect === 'text').length);
  assert.equal(free, 0);
  await page.locator('[data-row=name]').click();
  assert.equal(await page.locator('.sheet input').first().evaluate((e) => getComputedStyle(e).userSelect), 'text');
});

test('버튼 끌기(손가락): 끌면 자리만 바뀌고 켜기는 그대로, 누르면 꺼짐', async () => {
  const { page, ctx, errors } = await phone();
  await tab(page, '설정'); await page.locator('[data-row=buttons]').click(); await view(page, 'buttons');
  const mid = async (n) => { const b = await page.locator(`[data-btn="${n}"]`).boundingBox(); return { x: b.x + b.width / 2, y: b.y + b.height / 2 }; };
  const cdp = await ctx.newCDPSession(page), a = await mid('소변'), z = await mid('분유');
  const send = (type, p) => cdp.send('Input.dispatchTouchEvent', { type, touchPoints: p ? [p] : [] });
  await send('touchStart', a);
  for (let i = 1; i <= 10; i++) await send('touchMove', { x: a.x + (z.x - a.x) * i / 10, y: a.y + (z.y - a.y) * i / 10 });
  await send('touchEnd');
  const ids = () => page.locator('[data-btn]').evaluateAll((es) => es.map((e) => e.dataset.btn));
  assert.deepEqual((await ids()).slice(0, 4), ['소변', '분유', '모유', '수면']);
  await page.waitForTimeout(500);
  assert.equal(await page.locator('[data-btn].on').count(), 8);
  const m = await mid('모유'); await send('touchStart', m); await send('touchEnd');
  await page.waitForFunction(() => document.querySelector('[data-btn="모유"]').getAttribute('aria-checked') === 'false');
  assert.equal(await page.locator('[data-btn="모유"]').getAttribute('aria-checked'), 'false');
  assert.deepEqual(errors, []);
});
