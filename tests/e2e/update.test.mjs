// 새 버전 받기: 옛 화면이 남지 않게. 첫 화면은 인터넷 먼저(보통 새로고침으로 최신), 새 서비스 워커가 자리를 잡으면 한 번 새로고침.
import test, { before, after } from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { chromium } from './pw.mjs';
import { startServer } from './server.mjs';
import { setupFamily, seedBabies } from './helpers.mjs';

let browser;
before(async () => { browser = await chromium.launch(); });
after(async () => { await browser.close(); });

test('새 버전: 새로고침하면 새 index.html, 새 sw.js가 자리를 잡으면 저절로 한 번 새로고침', { timeout: 60000 }, async () => {
  const srv = await startServer();
  const ctx = await browser.newContext({ viewport: { width: 390, height: 844 }, serviceWorkers: 'allow' });
  try {
    const { k } = await setupFamily(srv);
    await seedBabies(srv, k, [{ name: '김시영', birth: Date.now() - 30 * 86400e3 }]);
    await ctx.addInitScript(([key, exec]) => { if (!localStorage.getItem('bl.key')) { localStorage.setItem('bl.key', key); localStorage.setItem('bl.endpoint', exec); } }, [k, srv.execUrl]);
    const page = await ctx.newPage();
    const errors = [];
    page.on('pageerror', (e) => errors.push(String(e)));
    await page.goto(srv.url + '/');
    await page.waitForSelector('[data-view="home"] .baby');
    await page.waitForFunction(() => !!navigator.serviceWorker.controller, null, { timeout: 15000 });

    // 1) 서비스 워커가 있어도 보통 새로고침이면 새 첫 화면
    const html = await readFile(new URL('../../app/index.html', import.meta.url), 'utf8');
    srv.override('/index.html', html.replace('<head>', '<head><meta name="todak-test" content="v2">'));
    await page.reload();
    await page.waitForSelector('[data-view="home"] .baby');
    assert.equal(await page.locator('meta[name="todak-test"]').getAttribute('content'), 'v2');

    // 2) 새 sw.js → 설치·자리 잡기 → 화면이 저절로 한 번 새로고침
    const sw = await readFile(new URL('../../app/sw.js', import.meta.url), 'utf8');
    srv.override('/sw.js', sw.replace(/const VERSION = '[^']+'/, "const VERSION = 'todak-test-next'"));
    await page.evaluate(() => { window.__oldPage = true; });
    await Promise.all([
      page.waitForEvent('load', { timeout: 20000 }),
      page.evaluate(() => navigator.serviceWorker.getRegistration().then((r) => r.update())),
    ]);
    await page.waitForSelector('[data-view="home"] .baby');
    assert.equal(await page.evaluate(() => window.__oldPage === undefined), true);
    assert.deepEqual(await page.evaluate(() => caches.keys()), ['todak-test-next']);
    // 한 번만(되풀이 새로고침 없음)
    await page.evaluate(() => { window.__stay = true; });
    await page.waitForTimeout(1500);
    assert.equal(await page.evaluate(() => window.__stay), true);
    assert.deepEqual(errors, []);
  } finally { await ctx.close(); await srv.close(); }
});
