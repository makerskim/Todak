// 태블릿 배치(설계 8.1): 폭 768 이상. 아이패드 세로 820×1180, 가로 1180×820, 작은 태블릿 768×1024. 밝은·어두운.
// 홈은 아기 수만큼 세로 칸으로 나란히(한 화면, 위아래 스크롤 없음), 오늘 가로는 시계·목록 나란히, 통계는 2칸 이상, 설정·로그인은 가운데 640px, 창·알림은 560px.
import test, { before, after } from 'node:test';
import assert from 'node:assert/strict';
import { mkdirSync } from 'node:fs';
import { chromium } from './pw.mjs';
import { startServer } from './server.mjs';
import { setupFamily, seedBabies, addRecs, openPhone, noHScroll } from './helpers.mjs';
import { seedDays } from './seed.mjs';
import { auditView, settle } from './audit-lib.mjs';

const SHOTS = '/tmp/claude-0/s/454356523940/scratchpad/';
mkdirSync(SHOTS, { recursive: true });
const MIN = 60e3;
const K = (s) => Date.parse(s + '+09:00');
const NOW = K('2026-12-20T21:40');
const BIRTH = Date.UTC(2026, 10, 1, 15);
const NAMES = ['하준', '서아', '지안', '지우', '하윤', '유나'];
const SIZES = [['세로', 820, 1180], ['가로', 1180, 820], ['작은 세로', 768, 1024]];

let browser;
before(async () => { browser = await chromium.launch(); });
after(async () => { await browser?.close(); });

/** 아기 n명이 있는 가족: 아기마다 진행 중·최근 기록·체온·특이사항을 다르게 */
async function boot(n, { days = 0 } = {}) {
  const srv = await startServer();
  const fam = await setupFamily(srv);
  const babies = await seedBabies(srv, fam.k, NAMES.slice(0, n).map((name, i) => ({ name, sex: i % 2 ? '여아' : '남아', birth: BIRTH })));
  if (days) await seedDays(srv, fam.k, babies, { days, now: NOW });
  const recs = [];
  babies.forEach((b, i) => {
    if (i === 0) recs.push({ babyId: b.id, item: '수면', start: NOW - 35 * MIN });
    if (i === 1) recs.push({ babyId: b.id, item: '분유', start: NOW - 75 * MIN }); // 아직 진행 중? 질문
    if (i >= 2) recs.push({ babyId: b.id, item: '분유', start: NOW - 3 * 60 * MIN, end: NOW - 160 * MIN, ml: 120 });
    recs.push({ babyId: b.id, item: '체온', start: K('2026-12-20T19:30'), value: Number((37.2 + i / 10).toFixed(1)) });
    recs.push({ babyId: b.id, item: '특이사항', start: K('2026-12-19T21:40'), memo: '밤에 기침 3번, 열 37.5도' });
  });
  await addRecs(srv, fam.k, recs);
  return { srv, fam, babies };
}

async function tablet(srv, fam, w, h, scheme = 'light') {
  return openPhone(browser, srv, { k: fam.k, width: w, height: h, scheme, clock: NOW });
}
const fails = async (page, view) => (await auditView(page, view)).map((f) => `${f.kind} ${f.sel} ${f.detail}`);

/** 홈 배치 재기: 카드 상자, 문서 높이 */
const homeBox = (page) => page.evaluate(() => ({
  cards: [...document.querySelectorAll('.baby')].map((e) => { const r = e.getBoundingClientRect(); return { l: r.left, r: r.right, t: r.top, b: r.bottom }; }),
  sh: document.documentElement.scrollHeight, ih: window.innerHeight, sw: document.documentElement.scrollWidth, iw: window.innerWidth,
  tab: document.getElementById('tabbar').getBoundingClientRect().top,
}));

for (const n of [1, 2, 3, 4]) {
  test(`홈 아기 ${n}명: 세 크기·밝은/어두운 모두 한 줄 세로 칸, 한 화면, 40px·12px`, async () => {
    const { srv, fam } = await boot(n);
    try {
      for (const scheme of ['light', 'dark']) {
        for (const [name, w, h] of SIZES) {
          const { ctx, page, errors } = await tablet(srv, fam, w, h, scheme);
          try {
            await page.waitForFunction((c) => document.querySelectorAll('.baby').length === c, n);
            await settle(page);
            const s = await homeBox(page);
            assert.equal(s.cards.length, n);
            for (const c of s.cards) assert.ok(Math.abs(c.t - s.cards[0].t) < 1, `${name} ${scheme}: 같은 줄 ${JSON.stringify(s.cards)}`);
            for (let i = 1; i < n; i++) assert.ok(s.cards[i].l >= s.cards[i - 1].r - 0.5, `${name}: 나란히`);
            assert.ok(s.sh <= s.ih, `${name} ${scheme} ${n}명: 위아래 스크롤 없음 ${s.sh} > ${s.ih}`);
            assert.ok(s.cards.every((c) => c.b <= s.tab + 0.5), `${name}: 카드가 탭 막대 위`);
            assert.ok(s.sw <= s.iw, '좌우 스크롤 없음');
            if (n === 1) assert.ok(s.cards[0].r - s.cards[0].l <= 441, '한 명은 너무 넓지 않게');
            assert.deepEqual(await fails(page, `홈 ${n}명 ${name} ${scheme}`), []);
            // 칸 안 순서: 머리 → 진행 중 줄 → 버튼 5개(세로) → 체온 → 특이사항
            const order = await page.evaluate(() => {
              const c = document.querySelector('.baby');
              const y = (sel) => c.querySelector(sel).getBoundingClientRect().top;
              const btns = [...c.querySelectorAll('.acts5 .a')].map((e) => e.getBoundingClientRect());
              return { head: y('.bh'), now: y('.now'), acts: y('.acts5'), temp: y('[data-temp]'), memo: y('[data-memo]'), nb: btns.length, stacked: btns.every((r, i) => !i || r.top >= btns[i - 1].bottom - 0.5) };
            });
            assert.ok(order.head < order.now && order.now < order.acts && order.acts < order.temp && order.temp < order.memo, JSON.stringify(order));
            assert.equal(order.nb, 5);
            assert.ok(order.stacked, '버튼은 세로로 쌓임');
            assert.deepEqual(errors, []);
            if (n === 2 && scheme === 'light' && name === '세로') await page.screenshot({ path: SHOTS + 'tab-home-2-portrait.png' });
            if (n === 2 && scheme === 'light' && name === '가로') await page.screenshot({ path: SHOTS + 'tab-home-2-landscape.png' });
            if (n === 4 && scheme === 'light' && name === '가로') await page.screenshot({ path: SHOTS + 'tab-home-4-landscape.png' });
            if (n === 2 && scheme === 'dark' && name === '세로') await page.screenshot({ path: SHOTS + 'tab-home-2-dark.png' });
          } finally { await ctx.close(); }
        }
      }
    } finally { await srv.close(); }
  });
}

test('홈 아기 5명 이상: 두 줄로 쌓고 그때만 위아래 스크롤, 좌우 스크롤 없음', async () => {
  const { srv, fam } = await boot(6);
  try {
    for (const [name, w, h] of SIZES) {
      const { ctx, page } = await tablet(srv, fam, w, h);
      try {
        await page.waitForFunction(() => document.querySelectorAll('.baby').length === 6);
        await settle(page);
        const s = await homeBox(page);
        const tops = [...new Set(s.cards.map((c) => Math.round(c.t)))];
        assert.equal(tops.length, 2, `${name}: 두 줄 ${tops}`);
        assert.ok(s.sw <= s.iw, '좌우 스크롤 없음');
        assert.deepEqual(await fails(page, `홈 6명 ${name}`), []);
        // 맨 아래까지 내리면 마지막 줄이 탭 막대 위에 온다
        await page.evaluate(() => window.scrollTo(0, document.documentElement.scrollHeight));
        const b = await homeBox(page);
        assert.ok(b.cards.every((c) => c.b <= b.tab + 0.5), '맨 아래에서 카드가 탭 막대에 안 가림');
      } finally { await ctx.close(); }
    }
  } finally { await srv.close(); }
});

test('홈: 돌려도 다시 맞춤(세로 → 가로), 칸 안 버튼이 눌림', async () => {
  const { srv, fam } = await boot(3);
  try {
    const { ctx, page } = await tablet(srv, fam, 820, 1180);
    try {
      await page.waitForFunction(() => document.querySelectorAll('.baby').length === 3);
      await page.setViewportSize({ width: 1180, height: 820 });
      await page.waitForFunction(() => document.documentElement.scrollHeight <= window.innerHeight && innerWidth === 1180);
      const s = await homeBox(page);
      assert.ok(s.sh <= s.ih && s.sw <= s.iw);
      const card = page.locator('.baby', { has: page.locator('.bn', { hasText: /^지안$/ }) });
      await card.locator('.acts5').getByRole('button', { name: '소변', exact: true }).click();
      await page.locator('.toast:not(.hide) .t', { hasText: '지안 소변 저장' }).waitFor();
      const t = await page.locator('.toast:not(.hide)').boundingBox();
      assert.ok(t.width <= 560.5 && Math.abs((t.x + t.width / 2) - 590) < 2, `알림 가운데 ${JSON.stringify(t)}`);
    } finally { await ctx.close(); }
  } finally { await srv.close(); }
});

test('창(아래에서 올라옴)은 폭 560px 이하로 가운데', async () => {
  const { srv, fam } = await boot(2);
  try {
    for (const [, w, h] of SIZES) {
      const { ctx, page } = await tablet(srv, fam, w, h);
      try {
        await page.locator('.baby').first().locator('.acts5').getByRole('button', { name: '대변', exact: true }).click();
        const sh = page.locator('.sheet:not(.closing)').last();
        await sh.waitFor();
        await settle(page);
        const b = await sh.boundingBox();
        assert.ok(b.width <= 560.5 && b.width > 400, `창 폭 ${b.width}`);
        assert.ok(Math.abs(b.x + b.width / 2 - w / 2) < 2, '가운데');
        assert.deepEqual(await fails(page, `창 ${w}`), []);
      } finally { await ctx.close(); }
    }
  } finally { await srv.close(); }
});

test('오늘: 가로는 시계·합계 왼쪽 + 목록 오른쪽(함께), 세로는 휴대폰처럼 가운데 한 칸; 돌리면 다시 맞춤', async () => {
  const { srv, fam } = await boot(2, { days: 3 });
  try {
    for (const scheme of ['light', 'dark']) {
      const { ctx, page, errors } = await tablet(srv, fam, 1180, 820, scheme);
      try {
        await page.locator('#tabbar [data-tab="today"]').click();
        await page.waitForSelector('[data-view="today"] .tl .it');
        await settle(page);
        const g = await page.evaluate(() => {
          const r = (s) => { const b = document.querySelector(s).getBoundingClientRect(); return { l: b.left, r: b.right, t: b.top }; };
          return { dial: r('#dial'), sum: r('.sum'), list: r('.tl'), seg: !!document.querySelector('[data-view="today"] .seg button') && getComputedStyle(document.querySelector('[data-view="today"] .seg')).display !== 'none' };
        });
        assert.ok(g.dial.r <= g.list.l, `시계가 왼쪽 ${JSON.stringify(g)}`);
        assert.ok(g.sum.r <= g.list.l);
        assert.equal(g.seg, false, '둘 다 보이니 그래프/목록 고르기 칸은 숨김');
        await noHScroll(page);
        assert.deepEqual(await fails(page, `오늘 가로 ${scheme}`), []);
        if (scheme === 'light') await page.screenshot({ path: SHOTS + 'tab-today-landscape.png' });
        // 세로로 돌리면 한 칸(시계 또는 목록)
        await page.setViewportSize({ width: 820, height: 1180 });
        await page.waitForFunction(() => document.querySelectorAll('.tl').length === 0 && document.querySelector('#dial'));
        const p = await page.evaluate(() => { const b = document.querySelector('[data-view="today"] .pg').getBoundingClientRect(); return { l: b.left, r: b.right, w: innerWidth }; });
        assert.ok(Math.abs(p.l - (p.w - p.r)) < 2, '세로는 가운데');
        await page.locator('[data-view="today"] .seg button', { hasText: '목록' }).click();
        await page.waitForSelector('.tl .it');
        assert.equal(await page.locator('#dial').count(), 0);
        assert.deepEqual(await fails(page, `오늘 세로 목록 ${scheme}`), []);
        assert.deepEqual(errors, []);
      } finally { await ctx.close(); }
    }
  } finally { await srv.close(); }
});

test('통계: 카드가 2칸 이상 격자(가로 3칸), 좌우 스크롤 없음', async () => {
  const { srv, fam } = await boot(2, { days: 40 });
  try {
    for (const scheme of ['light', 'dark']) {
      for (const [name, w, h] of SIZES) {
        const { ctx, page } = await tablet(srv, fam, w, h, scheme);
        try {
          await page.locator('#tabbar [data-tab="stats"]').click();
          await page.waitForSelector('[data-view="stats"] .card[data-card]');
          await settle(page);
          const cols = await page.evaluate(() => [...new Set([...document.querySelectorAll('.sbody>.card[data-card]')].map((e) => Math.round(e.getBoundingClientRect().left)))].length);
          assert.ok(cols >= 2, `${name} ${scheme}: ${cols}칸`);
          if (w >= 1100) assert.equal(cols, 3);
          await noHScroll(page);
          assert.deepEqual(await fails(page, `통계 ${name} ${scheme}`), []);
          await page.locator('[data-view="stats"] .seg button', { hasText: '목록' }).click();
          await page.waitForSelector('.tcard');
          await noHScroll(page);
          assert.deepEqual(await fails(page, `통계 목록 ${name} ${scheme}`), []);
          if (scheme === 'light' && name === '세로') { await page.locator('[data-view="stats"] .seg button', { hasText: '그래프' }).click(); await page.waitForSelector('.sbody>.card[data-card]'); await settle(page); await page.screenshot({ path: SHOTS + 'tab-stats-portrait.png' }); }
        } finally { await ctx.close(); }
      }
    }
  } finally { await srv.close(); }
});

test('설정·아기 수정·시리: 내용 폭 640px 이하로 가운데, 탭 막대 가운데', async () => {
  const { srv, fam } = await boot(2);
  try {
    for (const scheme of ['light', 'dark']) {
      for (const [name, w, h] of SIZES) {
        const { ctx, page } = await tablet(srv, fam, w, h, scheme);
        try {
          await page.locator('#tabbar [data-tab="settings"]').click();
          await page.waitForSelector('[data-view="settings"] .list');
          await settle(page);
          const g = await page.evaluate(() => {
            const b = document.querySelector('[data-view="settings"] .list').getBoundingClientRect();
            const tb = [...document.querySelectorAll('#tabbar button')].map((e) => e.getBoundingClientRect());
            return { l: b.left, r: b.right, w: innerWidth, tl: tb[0].left, tr: tb[tb.length - 1].right };
          });
          assert.ok(g.r - g.l <= 640, `폭 ${g.r - g.l}`);
          assert.ok(Math.abs(g.l - (g.w - g.r)) < 2, '가운데');
          assert.ok(Math.abs(g.tl - (g.w - g.tr)) < 2, '탭 막대 가운데');
          await noHScroll(page);
          assert.deepEqual(await fails(page, `설정 ${name} ${scheme}`), []);
          await page.locator('[data-view="settings"] [data-group="아기"] .row').first().click();
          await page.waitForSelector('[data-view="baby-edit"]');
          await settle(page);
          const e = await page.evaluate(() => { const b = document.querySelector('[data-view="baby-edit"]>.pg').getBoundingClientRect(); return { l: b.left, r: b.right, w: innerWidth }; });
          assert.ok(e.r - e.l <= 640 && Math.abs(e.l - (e.w - e.r)) < 2, JSON.stringify(e));
          assert.deepEqual(await fails(page, `아기 수정 ${name} ${scheme}`), []);
        } finally { await ctx.close(); }
      }
    }
  } finally { await srv.close(); }
});

test('로그인·처음 만들기: 내용 폭 640px 이하로 가운데', async () => {
  const srv = await startServer();
  try {
    for (const scheme of ['light', 'dark']) {
      for (const [name, w, h] of SIZES) {
        const ctx = await browser.newContext({ viewport: { width: w, height: h }, colorScheme: scheme, serviceWorkers: 'block' });
        const page = await ctx.newPage();
        try {
          await page.goto(`${srv.url}/#s=${encodeURIComponent(srv.execUrl)}`);
          await page.waitForSelector('[data-view="login"] .login');
          await settle(page);
          const g = await page.evaluate(() => { const b = document.querySelector('[data-view="login"] .login').getBoundingClientRect(); return { l: b.left, r: b.right, w: innerWidth }; });
          assert.ok(g.r - g.l <= 640 && Math.abs(g.l - (g.w - g.r)) < 2, `${name} ${JSON.stringify(g)}`);
          await noHScroll(page);
          assert.deepEqual(await fails(page, `로그인 ${name} ${scheme}`), []);
          await page.getByRole('button', { name: '새 기록', exact: true }).click();
          await page.waitForSelector('[data-view="setup"] .login');
          const s = await page.evaluate(() => { const b = document.querySelector('[data-view="setup"] .login').getBoundingClientRect(); return { l: b.left, r: b.right, w: innerWidth }; });
          assert.ok(s.r - s.l <= 640 && Math.abs(s.l - (s.w - s.r)) < 2, `${name} ${JSON.stringify(s)}`);
          await noHScroll(page);
        } finally { await ctx.close(); }
      }
    }
  } finally { await srv.close(); }
});
