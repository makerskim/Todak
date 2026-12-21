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

// 그림 저장은 SHOTS_DIR 환경 변수가 있을 때만
const SHOTS_DIR = process.env.SHOTS_DIR;
if (SHOTS_DIR) mkdirSync(SHOTS_DIR, { recursive: true });
const shot = (page, name) => (SHOTS_DIR ? page.screenshot({ path: `${SHOTS_DIR.replace(/\/?$/, '/')}${name}` }) : null);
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
  // Task 18(9판 태블릿 홈)에서 새로 씀: 아래 시험은 9판 이전 홈 배치 기준
  test.skip(`홈 아기 ${n}명: 세 크기·밝은/어두운 모두 한 줄 세로 칸, 한 화면, 40px·12px`, async () => {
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
            if (n === 1) assert.ok(s.cards[0].r - s.cards[0].l <= 721, '한 명은 너무 넓지 않게');
            if (n > 1) { assert.ok(Math.abs(s.cards[0].l - 24) < 2 && Math.abs(s.iw - s.cards[n - 1].r - 24) < 2, `${name}: 칸이 가로를 꽉 채움 ${JSON.stringify(s.cards)}`); const dl = await page.evaluate(() => { const d = document.querySelector('.date'); const r = document.createRange(); r.selectNodeContents(d); return r.getBoundingClientRect().left; }); assert.ok(Math.abs(dl - s.cards[0].l) < 2, `날짜가 칸 왼쪽과 맞음 ${dl}`); }
            assert.deepEqual(await fails(page, `홈 ${n}명 ${name} ${scheme}`), []);
            // 칸 안 순서: 머리 → 진행 중 줄 → 버튼 5개(가로 한 줄, 아주 좁으면 3+2) → 체온·특이사항 버튼. 폰의 줄은 숨김
            const order = await page.evaluate(() => {
              const c = document.querySelector('.baby');
              const y = (sel) => c.querySelector(sel).getBoundingClientRect().top;
              const btns = [...c.querySelectorAll('.acts5 .a')].map((e) => e.getBoundingClientRect());
              const cw = parseFloat(getComputedStyle(c).width) - 24;
              const two = [...c.querySelectorAll('.acts2 .tb2')].map((e) => e.getBoundingClientRect());
              return { head: y('.bh'), now: y('.now'), acts: y('.acts5'), two: y('.acts2'), nb: btns.length, tops: [...new Set(btns.map((r) => Math.round(r.top)))].length, minW: Math.min(...btns.map((r) => r.width)),
                cw, tbtn: two.length, sameTop: two.length === 2 && Math.abs(two[0].top - two[1].top) < 1, rowsHidden: [...c.querySelectorAll('.memo')].every((e) => getComputedStyle(e).display === 'none') };
            });
            assert.ok(order.head < order.now && order.now < order.acts && order.acts < order.two, JSON.stringify(order));
            assert.equal(order.nb, 5);
            assert.equal(order.tops, order.cw < 227 ? 2 : 1, '버튼 5개는 가로 한 줄(아주 좁으면 3+2): ' + JSON.stringify(order));
            assert.ok(order.minW >= 40, '버튼 폭 40px 이상 ' + order.minW);
            assert.equal(order.tbtn, 2);
            assert.ok(order.sameTop && order.rowsHidden, '체온·특이사항 버튼이 한 줄, 폰 줄은 숨김');
            // 칸이 화면에 딱 맞음: 카드 맨 아래가 탭 막대 위 24px 안
            assert.ok(s.tab - Math.max(...s.cards.map((c) => c.b)) <= 24.5, `카드 아래 빈 띠 ${s.tab - Math.max(...s.cards.map((c) => c.b))}`);
            assert.deepEqual(errors, []);
            if (n === 1 && scheme === 'light' && name === '세로') await shot(page, 'tab-home-1-portrait.png');
            if (n === 2 && scheme === 'light' && name === '세로') await shot(page, 'tab-home-2-portrait.png');
            if (n === 2 && scheme === 'light' && name === '가로') await shot(page, 'tab-home-2-landscape.png');
            if (n === 4 && scheme === 'light' && name === '가로') await shot(page, 'tab-home-4-landscape.png');
            if (n === 2 && scheme === 'dark' && name === '세로') await shot(page, 'tab-home-2-dark.png');
          } finally { await ctx.close(); }
        }
      }
    } finally { await srv.close(); }
  });
}

// Task 18(9판 태블릿 홈)에서 새로 씀: 아래 시험은 9판 이전 홈 배치 기준
test.skip('홈 아기 5명 이상: 두 줄로 쌓고 그때만 위아래 스크롤, 좌우 스크롤 없음', async () => {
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

// Task 18(9판 태블릿 홈)에서 새로 씀: 아래 시험은 9판 이전 홈 배치 기준
test.skip('홈: 돌려도 다시 맞춤(세로 → 가로), 칸 안 버튼이 눌림', async () => {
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
        await page.locator('.baby').first().locator('.acts8').getByRole('button', { name: '대변', exact: true }).click();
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
        if (scheme === 'light') await shot(page, 'tab-today-landscape.png');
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
          if (scheme === 'light' && name === '세로') { await page.locator('[data-view="stats"] .seg button', { hasText: '그래프' }).click(); await page.waitForSelector('.sbody>.card[data-card]'); await settle(page); await shot(page, 'tab-stats-portrait.png'); }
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

// Task 18(9판 태블릿 홈)에서 새로 씀: 아래 시험은 9판 이전 홈 배치 기준
test.skip('홈 아기 4명, 칸마다 진행 중 둘 + 아직 진행 중? 질문: 가로·세로에서도 한 화면, 40px·12px', async () => {
  const srv = await startServer();
  const fam = await setupFamily(srv);
  const babies = await seedBabies(srv, fam.k, NAMES.slice(0, 4).map((name, i) => ({ name, birth: BIRTH, color: i % 2 ? '#E86A32' : '#3366E6' }))); // 초록 아기 색의 흰 글자 대비(3.45)는 폰에서도 같은 기존 색 문제라 뺌
  await addRecs(srv, fam.k, babies.flatMap((b) => [
    { babyId: b.id, item: '수면', start: NOW - 35 * MIN },
    { babyId: b.id, item: '분유', start: NOW - 75 * MIN },
    { babyId: b.id, item: '체온', start: K('2026-12-20T19:30'), value: 37.5 },
  ]));
  try {
    for (const scheme of ['light', 'dark']) {
      for (const [name, w, h] of [SIZES[1], SIZES[2], SIZES[0]]) {
        const { ctx, page } = await tablet(srv, fam, w, h, scheme);
        try {
          await page.waitForFunction(() => document.querySelectorAll('.baby .now').length === 8 && document.querySelectorAll('.baby .ask').length >= 4);
          await settle(page);
          const s = await homeBox(page);
          assert.ok(s.sh <= s.ih, `${name} ${scheme}: 위아래 스크롤 없음 ${s.sh} > ${s.ih}`);
          assert.ok(s.cards.every((c) => c.b <= s.tab + 0.5));
          assert.deepEqual(await fails(page, `홈 바쁜 4명 ${name} ${scheme}`), []);
          if (scheme === 'light' && name === '가로') await shot(page, 'tab-home-4-busy-landscape.png');
        } finally { await ctx.close(); }
      }
    }
  } finally { await srv.close(); }
});

test('오늘 목록: 체온 줄은 온도계 그림(특이사항 그림 아님), 세로는 640px 이하 가운데', async () => {
  const { srv, fam } = await boot(2, { days: 1 });
  try {
    const { ctx, page } = await tablet(srv, fam, 820, 1180);
    try {
      await page.locator('#tabbar [data-tab="today"]').click();
      await page.locator('[data-view="today"] .seg button', { hasText: '목록' }).click();
      await page.waitForSelector('.tl .it');
      const r = await page.evaluate(async () => {
        const { icon } = await import('/js/ui/icons.js');
        const norm = (name) => { const d = document.createElement('div'); d.innerHTML = icon(name); return d.innerHTML; };
        const row = [...document.querySelectorAll('.tl .it')].find((x) => x.textContent.includes('체온'));
        return { row: row?.querySelector('.ic').innerHTML, temp: norm('temp'), note: norm('note') };
      });
      assert.equal(r.row, r.temp);
      assert.notEqual(r.row, r.note);
      const p = await page.evaluate(() => { const b = document.querySelector('[data-view="today"] .pg').getBoundingClientRect(); return { w: b.width, l: b.left, r: innerWidth - b.right }; });
      assert.ok(p.w <= 640.5 && Math.abs(p.l - p.r) < 2, JSON.stringify(p));
    } finally { await ctx.close(); }
  } finally { await srv.close(); }
});

// Task 18(9판 태블릿 홈)에서 새로 씀: 아래 시험은 9판 이전 홈 배치 기준
test.skip('체온·특이사항 버튼: 태블릿에서 같은 창이 열리고, 값이 작게 보이고, 38.0도 이상은 경고 색', async () => {
  const { srv, fam, babies } = await boot(2);
  await addRecs(srv, fam.k, [{ babyId: babies[1].id, item: '체온', start: K('2026-12-20T20:30'), value: 38.4 }]);
  try {
    const { ctx, page } = await tablet(srv, fam, 1180, 820);
    try {
      await page.waitForFunction(() => document.querySelectorAll('.acts2 .tb2').length === 4);
      const card = (name) => page.locator('.baby', { has: page.locator('.bn', { hasText: new RegExp(`^${name}$`) }) });
      assert.match(await card('하준').locator('[data-tbtn="temp"] .tv').innerText(), /오늘 19:30 · 37\.2도/);
      assert.match(await card('하준').locator('[data-tbtn="memo"] .tv').innerText(), /어제 21:40 · 밤에 기침/);
      await page.waitForFunction(() => /38\.4도/.test(document.querySelectorAll('[data-tbtn="temp"] .tv')[1].textContent));
      const hot = (n) => page.evaluate((i) => document.querySelectorAll('[data-tbtn="temp"] .tv')[i].classList.contains('hot'), n);
      assert.equal(await hot(0), false);
      assert.equal(await hot(1), true);
      await card('하준').locator('[data-tbtn="temp"]').click();
      await page.locator('.sheet:not(.closing) h4', { hasText: '하준 체온' }).waitFor();
      await page.keyboard.press('Escape');
      await page.waitForFunction(() => document.querySelectorAll('.sheet:not(.closing)').length === 0);
      await card('서아').locator('[data-tbtn="memo"]').click();
      await page.locator('.sheet:not(.closing) h4', { hasText: '서아 특이사항' }).waitFor();
    } finally { await ctx.close(); }
  } finally { await srv.close(); }
});

// Task 18(9판 태블릿 홈)에서 새로 씀: 아래 시험은 9판 이전 홈 배치 기준
test.skip('칸 정렬: 한 칸에 질문 줄이 있어도 버튼 줄이 모든 칸에서 같은 높이; 세로 화면에서 버튼이 가늘지 않음', async () => {
  const { srv, fam } = await boot(2);
  try {
    for (const [name, w, h] of SIZES) {
      const { ctx, page } = await tablet(srv, fam, w, h);
      try {
        await page.waitForFunction(() => document.querySelectorAll('.baby .ask').length === 1);
        await settle(page);
        const g = await page.evaluate(() => [...document.querySelectorAll('.baby')].map((c) => ({
          a5: c.querySelector('.acts5').getBoundingClientRect().top, a2: c.querySelector('.acts2').getBoundingClientRect().top,
          tile: (() => { const r = c.querySelector('.acts5 .a').getBoundingClientRect(); return { w: r.width, h: r.height }; })() })));
        assert.ok(Math.abs(g[0].a5 - g[1].a5) < 1.01 && Math.abs(g[0].a2 - g[1].a2) < 1.01, `${name}: ${JSON.stringify(g)}`);
        if (h > w) assert.ok(g[0].tile.h <= g[0].tile.w * 1.6 + 30, `${name}: 가는 막대 ${JSON.stringify(g[0].tile)}`);
      } finally { await ctx.close(); }
    }
  } finally { await srv.close(); }
});
