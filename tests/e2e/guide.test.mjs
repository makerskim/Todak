// 시리 안내 페이지(app/guide/siri.html): 폭 320·375, 밝게·어둡게에서 좌우 스크롤 없음·글자 12px 이상·글꼴, 시리 화면의 링크로 열림.
import test, { before, after } from 'node:test';
import assert from 'node:assert/strict';
import { mkdirSync } from 'node:fs';
import { chromium } from './pw.mjs';
import { startServer } from './server.mjs';
import { setupFamily } from './helpers.mjs';

const SHOTS = '/tmp/claude-0/s/454356523940/scratchpad/16/';
mkdirSync(SHOTS, { recursive: true });

let srv, browser;
before(async () => { srv = await startServer(); browser = await chromium.launch(); });
after(async () => { await browser?.close(); await srv?.close(); });

const BG = { light: 'rgb(244, 245, 247)', dark: 'rgb(17, 18, 21)' };

for (const width of [320, 375]) {
  for (const scheme of ['light', 'dark']) {
    test(`안내 페이지 ${width}px ${scheme}`, async () => {
      const ctx = await browser.newContext({ viewport: { width, height: 812 }, deviceScaleFactor: 2, colorScheme: scheme });
      const page = await ctx.newPage();
      const errors = [];
      page.on('pageerror', (e) => errors.push(String(e)));
      try {
        const res = await page.goto(srv.url + '/guide/siri.html');
        assert.equal(res.status(), 200);
        assert.equal(await page.locator('h1').innerText(), '시리로 기록하기');
        const s = await page.evaluate(() => ({ sw: document.documentElement.scrollWidth, iw: window.innerWidth, bw: document.body.scrollWidth }));
        assert.ok(s.sw <= s.iw && s.bw <= s.iw, JSON.stringify(s));
        assert.equal(await page.evaluate(() => getComputedStyle(document.body).backgroundColor), BG[scheme]);
        assert.match(await page.evaluate(() => getComputedStyle(document.body).fontFamily), /Pretendard/);
        // 눈에 보이는 모든 글자는 12px 이상, 누르는 링크는 높이 40px 이상
        const small = await page.evaluate(() => [...document.querySelectorAll('body *')].filter((e) => e.childNodes.length && [...e.childNodes].some((n) => n.nodeType === 3 && n.textContent.trim()) && parseFloat(getComputedStyle(e).fontSize) < 12).map((e) => e.tagName));
        assert.deepEqual(small, []);
        const short = await page.evaluate(() => [...document.querySelectorAll('a')].filter((a) => a.getBoundingClientRect().height < 40).map((a) => a.textContent));
        assert.deepEqual(short, []);
        // 글을 담은 상자가 화면 밖으로 나가지 않음
        const out = await page.evaluate(() => [...document.querySelectorAll('section,pre,.tbl,.note,.tip')].filter((e) => e.getBoundingClientRect().right > window.innerWidth + 0.5).map((e) => e.className || e.tagName));
        assert.deepEqual(out, []);
        if (width === 375) {
          await page.screenshot({ path: `${SHOTS}siri-guide-375-${scheme}-top.png` });
          await page.screenshot({ path: `${SHOTS}siri-guide-375-${scheme}-full.png`, fullPage: true });
        }
        assert.deepEqual(errors, []);
      } finally { await ctx.close(); }
    });
  }
}

test('설정 → 시리 → 안내 보기가 안내 페이지를 연다(앱 껍데기가 아님)', async () => {
  const fam = await setupFamily(srv);
  const ctx = await browser.newContext({ viewport: { width: 375, height: 812 } });
  await ctx.addInitScript(([k, e]) => { try { localStorage.setItem('bl.key', k); localStorage.setItem('bl.endpoint', e); } catch {} }, [fam.k, srv.execUrl]);
  const page = await ctx.newPage();
  try {
    await page.goto(srv.url + '/#s=' + encodeURIComponent(srv.execUrl));
    await page.waitForSelector('.tabbar button:visible');
    await page.getByRole('button', { name: '설정' }).first().click();
    await page.locator('[data-row=siri]').click();
    const [popup] = await Promise.all([ctx.waitForEvent('page'), page.getByRole('link', { name: '안내 보기' }).click()]);
    await popup.waitForLoadState();
    assert.match(popup.url(), /\/guide\/siri\.html$/);
    assert.equal(await popup.locator('h1').innerText(), '시리로 기록하기');
    await popup.getByRole('link', { name: '토닥으로 돌아가기' }).click();
    await popup.waitForURL(/\/index\.html$|\/$/);
  } finally { await ctx.close(); }
});
