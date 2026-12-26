// 한 화면에 다 들어오는지(오늘·통계·설정), 시계를 누르거나 끌면 그 기록이 나오는지, 두 번 눌러도 확대되지 않는지
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { chromium } from './pw.mjs';
import { startServer } from './server.mjs';
import { openPhone, setupFamily, seedBabies, addRecs } from './helpers.mjs';

const K = (s) => Date.parse(s + ':00+09:00'), H = 3600e3, NOW = K('2026-12-20T21:00');
let browser, srv, fam, ids;
before(async () => {
  browser = await chromium.launch(); srv = await startServer(); srv.google.setNow(NOW);
  fam = await setupFamily(srv, { id: 1001, nickname: '엄마' });
  ids = (await seedBabies(srv, fam.k, [{ name: '하준', birth: K('2026-11-02T09:00') }, { name: '서아', birth: K('2026-11-02T09:00') }])).map((b) => b.id);
  const recs = [{ babyId: ids[0], item: '수면', start: K('2026-12-20T08:00'), end: K('2026-12-20T11:00') }, { babyId: ids[0], item: '분유', start: K('2026-12-20T15:00'), end: K('2026-12-20T15:20'), ml: 120 }, { babyId: ids[1], item: '수면', start: K('2026-12-19T22:00'), end: K('2026-12-20T03:00') }, { babyId: ids[1], item: '수면', start: K('2026-12-20T19:30'), end: null }];
  for (let d = 0; d < 8; d++) for (const b of ids) for (let i = 0; i < 4; i++) recs.push({ babyId: b, item: ['소변', '대변', '체온', '특이사항'][i], start: NOW - d * 24 * H - (i + 1) * H, ...(i === 2 ? { value: 36.8 } : i === 3 ? { memo: '잘 먹음' } : {}) });
  await addRecs(srv, fam.k, recs);
});
after(async () => { await browser?.close(); await srv?.close(); });
const tab = (page, t) => page.locator('.tabbar button', { hasText: t }).click();

for (const [name, width, height] of [['휴대폰', 390, 844], ['작은 갤럭시', 360, 740], ['작은 아이폰', 375, 667], ['세로 태블릿', 820, 1180], ['작은 세로 태블릿', 768, 1024], ['가로 태블릿', 1180, 820], ['낮은 가로 태블릿', 1024, 700]]) {
  test(`${name} ${width}×${height}: 오늘·통계 항목마다·설정이 한 화면에(목록만 그 안에서 넘김)`, async () => {
    const { page, ctx, errors } = await openPhone(browser, srv, { k: fam.k, clock: NOW, width, height });
    const fits = async (what) => {
      const o = await page.evaluate(() => [document.documentElement.scrollHeight - innerHeight, document.documentElement.scrollWidth - innerWidth, ...[...document.querySelectorAll('.view>.pg,.sbody')].map((e) => e.scrollHeight - e.clientHeight)]);
      assert.ok(o.every((x) => x <= 0), `${what} 넘침 ${o}`);
    };
    await tab(page, '오늘'); await page.waitForSelector('#dial'); await fits('오늘 그래프');
    const d = await page.locator('#dial').boundingBox();
    assert.ok(Math.min(d.width, d.height) >= (width < 768 ? 180 : 290), `시계 크기 ${Math.round(d.width)}×${Math.round(d.height)}`);
    if (width < 768) { await page.locator('.segrow button', { hasText: '목록' }).click(); await fits('오늘 목록'); }
    assert.ok(await page.locator('.tl').evaluate((e) => getComputedStyle(e).overflowY === 'auto'));
    await tab(page, '통계');
    for (const c of ['feed', 'sleep', 'diaper', 'temp', 'weight']) {
      await page.locator(`[data-cat=${c}]`).click(); await fits('통계 ' + c);
    }
    await tab(page, '설정'); await page.waitForSelector('.mecard');
    await page.addStyleTag({ content: '.xtra,[data-row=code]{display:none!important}' }); // 6자리 코드 줄은 구글 로그인이 없는 시험용 빌드에만 있음
    await fits('설정');
    assert.deepEqual(errors, []);
    await ctx.close();
  });
}

test('시계: 누르면 그 기록이 가운데에, 끌면 따라 바뀜, 다시 누르면 풀림. 태블릿 목록에는 고른 기록만', async () => {
  for (const [width, height] of [[390, 844], [1180, 820]]) {
    const { page, ctx, errors } = await openPhone(browser, srv, { k: fam.k, clock: NOW, width, height });
    await tab(page, '오늘'); await page.waitForSelector('#dial .dr');
    const at = (hour, r) => page.locator('#dial').evaluate((e, [t, q]) => { const m = e.getScreenCTM(), a = t / 24 * 2 * Math.PI; return [(150 + q * Math.sin(a)) * m.a + m.e, (150 - q * Math.cos(a)) * m.d + m.f]; }, [hour, r]);
    const mid = () => page.locator('#dial .ctr text').allTextContents();
    assert.deepEqual(await mid(), ['21:00', '지금']);
    await page.mouse.click(...await at(9.5, 116));
    assert.deepEqual(await mid(), ['하준 · 수면', '08:00–11:00', '3시간']);
    if (width > 768) { assert.equal(await page.locator('.tl .it').count(), 1, '고른 것만'); assert.match(await page.locator('.tl .it').innerText(), /08:00[\s\S]*11:00/); }
    await page.mouse.move(...await at(9.5, 116)); await page.mouse.down();
    await page.mouse.move(...await at(13, 116), { steps: 4 });
    assert.deepEqual(await mid(), ['하준', (await mid())[1], '기록 없음']);
    await page.mouse.move(...await at(15.1, 116), { steps: 4 });
    assert.deepEqual(await mid(), ['하준 · 분유', '15:00–15:20', '120ml']);
    await page.mouse.move(...await at(1, 92), { steps: 4 });
    assert.deepEqual(await mid(), ['서아 · 수면', '22:00–03:00', '5시간']);
    await page.mouse.up();
    assert.deepEqual((await mid())[0], '서아 · 수면', '손을 떼도 그대로');
    await page.mouse.click(...await at(20.5, 92));
    assert.deepEqual(await mid(), ['서아 · 수면', '19:30', '1시간 30분째']);
    await page.mouse.click(...await at(20.5, 92));
    assert.deepEqual(await mid(), ['21:00', '지금'], '다시 누르면 풀림');
    if (width > 768) {
      assert.ok(await page.locator('.tl .it').count() > 1, '풀면 목록 전체');
      await page.mouse.click(...await at(9.5, 116));
      assert.equal(await page.locator('.tl .it').count(), 1);
      await page.locator('.allb').click();
      assert.ok(await page.locator('.tl .it').count() > 1, '전체 보기');
      assert.deepEqual(await mid(), ['21:00', '지금']);
    }
    assert.deepEqual(errors, []);
    await ctx.close();
  }
});

test('시계에서 고른 뒤 흰 바탕을 누르면 풀리고 전체로: 고리 옆 · 카드 여백 · 카드 밖, 끄는 중에 벗어나는 것은 그대로 따라감', async () => {
  for (const [width, height] of [[390, 844], [820, 1180], [1180, 820]]) {
    const { page, ctx, errors } = await openPhone(browser, srv, { k: fam.k, clock: NOW, width, height });
    await tab(page, '오늘'); await page.waitForSelector('#dial .dr');
    const at = (hour, r) => page.locator('#dial').evaluate((e, [t, q]) => { const m = e.getScreenCTM(), a = t / 24 * 2 * Math.PI; return [(150 + q * Math.sin(a)) * m.a + m.e, (150 - q * Math.cos(a)) * m.d + m.f]; }, [hour, r]);
    const mid = () => page.locator('#dial .ctr text').allTextContents();
    const list = () => page.locator('.tl .it').count();
    const c = await page.locator('.dialcard').boundingBox(), all = await list(), wide = width > 767;
    const blanks = { '고리 옆 구석': [c.x + 14, c.y + 14], '카드 아래 여백': [c.x + 6, c.y + c.height - 5], '카드 밖': [c.x - 6, c.y + 40] };
    for (const [what, p] of Object.entries(blanks)) {
      await page.mouse.click(...await at(9.5, 116));
      assert.equal((await mid())[0], '하준 · 수면', what);
      if (wide) assert.equal(await list(), 1, what);
      await page.mouse.click(...p);
      assert.deepEqual(await mid(), ['21:00', '지금'], `${width} ${what}`);
      if (wide) assert.equal(await list(), all, `${width} ${what} 목록 전체`);
    }
    // 합계 줄에서 고른 항목도 시계 옆 흰 바탕을 누르면 전체로(목록 안 빈 곳은 그대로)
    if (wide) {
      await page.locator('[data-sum="수유"]').click();
      const some = await list();
      assert.ok(some < all);
      await page.mouse.click(...blanks['고리 옆 구석']);
      assert.equal(await list(), all, '합계에서 고른 것도 풀림');
    }
    await page.mouse.move(...await at(8.5, 116)); await page.mouse.down();
    await page.mouse.move(...await at(9.5, 146), { steps: 4 });
    assert.equal((await mid())[0], '하준 · 수면', '끄는 중에는 벗어나도 따라감');
    await page.mouse.up();
    assert.equal((await mid())[0], '하준 · 수면', '손을 떼도 그대로');
    assert.deepEqual(errors, []);
    await ctx.close();
  }
});

test('두 번 눌러 확대 안 됨, 항목 목록 글자는 고른 뒤에도 한 줄, 고른 합계 줄은 검지 않음', async () => {
  const { page, ctx } = await openPhone(browser, srv, { k: fam.k, clock: NOW, width: 360, height: 740 });
  assert.deepEqual(await page.evaluate(() => [...new Set([...document.querySelectorAll('body,body *')].map((e) => getComputedStyle(e).touchAction))].filter((t) => t === 'auto')), []);
  await tab(page, '오늘'); await page.locator('.segrow button', { hasText: '목록' }).click();
  for (const n of ['기저귀', '특이사항']) {
    await page.locator('[data-pick]').click();
    await page.locator('.imenu .mi', { hasText: n }).click();
    await page.waitForSelector('.imenu', { state: 'detached' });
    await page.locator('[data-pick]').click();
    const tall = await page.locator('.imenu b,.imenu .mi span').evaluateAll((es) => es.filter((e) => e.getClientRects().length && (e.offsetHeight > 24 || e.scrollWidth > e.clientWidth)).map((e) => e.textContent));
    assert.deepEqual(tall, [], n);
    await page.keyboard.press('Escape'); await page.waitForSelector('.imenu', { state: 'detached' });
  }
  await ctx.close();
  const t = await openPhone(browser, srv, { k: fam.k, clock: NOW, width: 1180, height: 820 });
  await tab(t.page, '오늘'); await t.page.locator('[data-sum="수유"]').click();
  await t.page.waitForFunction(() => document.getAnimations().every((a) => a.playState !== 'running' || a.effect.getComputedTiming().iterations === Infinity));
  const on = await t.page.locator('[data-sum="수유"].on').evaluate((e) => [getComputedStyle(e).backgroundColor, Math.round(getComputedStyle(e).opacity * 10) / 10]);
  assert.deepEqual(on, ['rgba(0, 0, 0, 0)', 1], '검게 칠하지 않음');
  assert.equal(await t.page.locator('[data-sum="수면"]').evaluate((e) => getComputedStyle(e.firstElementChild).opacity), '0.4', '나머지가 옅어짐');
  await t.ctx.close();
});

test('빠르게 두 번·세 번 눌러도 확대 동작은 막히고 누르기는 횟수대로 한 번씩, 밀기와 글 칸은 그대로', async () => {
  const ctx = await browser.newContext({ viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true });
  const page = await ctx.newPage();
  await page.goto(srv.url + '/js/nozoom.js'); // 같은 주소의 빈 쪽
  await page.setContent('<meta name="viewport" content="width=device-width"><button id="b" style="width:120px;height:60px">단추</button><button id="x" disabled style="width:120px;height:60px">꺼짐</button><input id="i" style="display:block;height:60px"><div id="s" style="height:200px;overflow:auto"><div style="height:900px"></div></div>');
  await page.evaluate(async () => {
    await import('/js/nozoom.js');
    globalThis.n = { b: 0, x: 0, i: 0 }; globalThis.stop = [];
    for (const k of ['b', 'x', 'i']) document.getElementById(k).addEventListener('click', () => { globalThis.n[k]++; });
    document.addEventListener('touchend', (e) => globalThis.stop.push(e.defaultPrevented));
  });
  const cdp = await ctx.newCDPSession(page);
  const tap = async (id, times, gap = 80) => {
    const b = await page.locator('#' + id).boundingBox(), touchPoints = [{ x: b.x + 30, y: b.y + 30 }];
    for (let k = 0; k < times; k++) { await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints }); await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] }); await page.waitForTimeout(gap); }
    await page.waitForTimeout(500);
  };
  const took = () => page.evaluate(() => { const r = { n: { ...globalThis.n }, stop: globalThis.stop }; globalThis.stop = []; return r; });
  await tap('b', 3); let r = await took();
  assert.equal(r.n.b, 3); assert.deepEqual(r.stop, [false, true, true]);
  await tap('b', 2, 600); r = await took(); // 천천히 두 번은 보통 누르기
  assert.equal(r.n.b, 5); assert.deepEqual(r.stop, [false, false]);
  await tap('x', 2); r = await took(); assert.equal(r.n.x, 0);
  await tap('i', 2); r = await took(); assert.equal(r.n.i, 2); assert.deepEqual(r.stop, [false, false]);
  await ctx.close();
});
