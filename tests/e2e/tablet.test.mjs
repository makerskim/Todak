// 태블릿 배치(설계 8.1): 폭 768 이상. 아이패드 세로 820×1180, 가로 1180×820, 작은 태블릿 768×1024. 밝은·어두운.
// 홈(9판)은 아기 수·방향에 따라 칸 배치가 바뀜(한 화면, 정사각 타일 8개), 오늘 가로는 시계·목록 나란히, 통계는 2칸 이상, 설정·로그인은 가운데 640px, 창·알림은 560px.
import test, { before, after } from 'node:test';
import assert from 'node:assert/strict';
import { chromium } from './pw.mjs';
import { startServer } from './server.mjs';
import { setupFamily, joinAs, seedBabies, addRecs, openPhone, noHScroll, shot } from './helpers.mjs';
import { seedDays } from './seed.mjs';
import { auditView, settle } from './audit-lib.mjs';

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
async function boot(n, { days = 0, busy = false } = {}) {
  const srv = await startServer();
  const fam = await setupFamily(srv);
  const babies = await seedBabies(srv, fam.k, NAMES.slice(0, n).map((name, i) => ({ name, sex: i % 2 ? '여아' : '남아', birth: BIRTH, color: i % 2 ? '#E86A32' : '#3366E6' })));
  if (days) await seedDays(srv, fam.k, babies, { days, now: NOW });
  const recs = [];
  babies.forEach((b, i) => {
    if (i === 0) recs.push({ babyId: b.id, item: '수면', start: NOW - 35 * MIN });
    if (i === 1) recs.push({ babyId: b.id, item: '분유', start: NOW - 75 * MIN }); // 아직 진행 중? 질문
    if (i >= 2) recs.push({ babyId: b.id, item: '분유', start: NOW - 3 * 60 * MIN, end: NOW - 160 * MIN, ml: 120 });
    recs.push({ babyId: b.id, item: '체온', start: K('2026-12-20T19:30'), value: Number((37.2 + i / 10).toFixed(1)) });
    recs.push({ babyId: b.id, item: '특이사항', start: K('2026-12-19T21:40'), memo: '밤에 기침 3번, 열 37.5도' });
  });
  // busy: 아기마다 수면·분유가 함께 진행 중(진행 칸 둘)
  if (busy) babies.forEach((b, i) => { if (i !== 0) recs.push({ babyId: b.id, item: '수면', start: NOW - 35 * MIN }); if (i !== 1) recs.push({ babyId: b.id, item: '분유', start: NOW - 75 * MIN }); });
  await addRecs(srv, fam.k, recs);
  return { srv, fam, babies };
}

async function tablet(srv, fam, w, h, scheme = 'light') {
  return openPhone(browser, srv, { k: fam.k, width: w, height: h, scheme, clock: NOW });
}
const fails = async (page, view) => (await auditView(page, view)).map((f) => `${f.kind} ${f.sel} ${f.detail}`);

/** 홈 배치 재기: 카드 상자, 타일(정사각 여부·카드 안 위치), 문서 크기 */
const homeBox = (page) => page.evaluate(() => ({
  cards: [...document.querySelectorAll('.tcard')].map((e) => {
    const r = e.getBoundingClientRect();
    return { l: r.left, r: r.right, t: r.top, b: r.bottom, shape: e.closest('.tpg').dataset.shape,
      tiles: [...e.querySelectorAll('.tl8')].map((x) => { const q = x.getBoundingClientRect(); return { w: q.width, h: q.height, dt: q.top - r.top, dl: q.left - r.left }; }) };
  }),
  sh: document.documentElement.scrollHeight, ih: window.innerHeight, sw: document.documentElement.scrollWidth, iw: window.innerWidth,
  tab: document.getElementById('tabbar').getBoundingClientRect().top,
  sums: document.querySelectorAll('.tcard .sm3').length,
}));

// 9판 태블릿 홈: 칸 배치는 아기 수·방향으로 정해짐(design/9판.html). 오늘 합계 줄이 있는 칸: 가로 1·2·3명, 세로 1·3명
const SUMS = { 1180: { 1: 0, 2: 0, 3: 0, 4: 0 }, 820: { 1: 0, 2: 0, 3: 0, 4: 0 } }; // 오늘 합계 줄은 뺌(오늘 탭에 있음)
for (const busy of [false, true]) for (const n of [1, 2, 3, 4]) {
  test(`홈 아기 ${n}명${busy ? '(진행 중 둘씩)' : ''}: 세 크기·밝은/어두운 모두 한 화면, 정사각 타일, 칸끼리 줄 맞음, 40px·12px`, async () => {
    const { srv, fam } = await boot(n, { busy });
    try {
      for (const scheme of ['light', 'dark']) {
        for (const [name, w, h] of SIZES) {
          const { ctx, page, errors } = await tablet(srv, fam, w, h, scheme);
          try {
            await page.waitForFunction((c) => document.querySelectorAll('.tcard').length === c, n);
            await settle(page);
            const s = await homeBox(page);
            const tag = `${name} ${scheme} ${n}명${busy ? ' 바쁨' : ''}`;
            assert.equal(s.cards.length, n);
            assert.ok(s.sh <= s.ih, `${tag}: 위아래 스크롤 없음 ${s.sh} > ${s.ih}`);
            assert.ok(s.sw <= s.iw, `${tag}: 좌우 스크롤 없음`);
            assert.ok(s.cards.every((c) => c.b <= s.tab + 0.5 && c.t >= 0), `${tag}: 카드가 탭 막대 위`);
            assert.ok(s.tab - Math.max(...s.cards.map((c) => c.b)) <= 24.5, `${tag}: 카드 아래 빈 띠 ${s.tab - Math.max(...s.cards.map((c) => c.b))}`);
            // 타일 8개, 정사각(±2px), 칸마다 같은 자리(칸 안 위치가 모든 칸에서 같음 = 줄 맞음)
            for (const c of s.cards) {
              assert.equal(c.tiles.length, 8);
              for (const t of c.tiles) assert.ok(t.h >= t.w - 2 && t.h <= t.w * (n === 2 ? 1.36 : 1) + 2 && t.w >= 40, `${tag}: 타일 비율 ${t.w}x${t.h}`);
            }
            for (let i = 0; i < 8; i++) for (const c of s.cards) {
              assert.ok(Math.abs(c.tiles[i].dt - s.cards[0].tiles[i].dt) <= 1 && Math.abs(c.tiles[i].dl - s.cards[0].tiles[i].dl) <= 1, `${tag}: 타일 ${i} 칸끼리 줄 맞음 ${c.tiles[i].dt} / ${s.cards[0].tiles[i].dt}`);
            }
            // 같은 줄의 칸은 윗선·아랫선이 같음
            for (const c of s.cards) { const row = s.cards.filter((x) => Math.abs(x.t - c.t) < 1); assert.ok(row.every((x) => Math.abs(x.b - c.b) < 1), `${tag}: 한 줄 칸 높이`); }
            // 칸이 가로를 꽉 채움
            const cols = [...new Set(s.cards.map((c) => Math.round(c.l)))].length;
            assert.ok(Math.abs(Math.min(...s.cards.map((c) => c.l)) - 24) < 2 && Math.abs(s.iw - Math.max(...s.cards.map((c) => c.r)) - 24) < 2, `${tag}: 가로 꽉 참 ${cols}`);
            if (!busy && w !== 768) assert.equal(s.sums, SUMS[w][n] * n, `${tag}: 오늘 합계 줄 ${s.sums}`);
            // 진행 칸: busy면 아기마다 둘(수면·분유), 아니면 시험 자료대로
            const lives = await page.locator('.tcard .lv:not(.done)').count();
            if (busy) assert.equal(lives, 2 * n, `${tag}: 진행 칸 ${lives}`);
            assert.deepEqual(await fails(page, `홈 ${tag}`), []);
            assert.deepEqual(errors, []);
            if (!busy && scheme === 'light' && w !== 768) await shot(page, `tablet-${n}-${w}x${h}.png`);
            if (!busy && n === 2 && scheme === 'dark' && w === 1180) await shot(page, 'tablet-2-1180x820-dark.png');
          } finally { await ctx.close(); }
        }
      }
    } finally { await srv.close(); }
  });
}

test('홈 아기 5명 이상: 칸 높이는 줄이지 않고 위아래 스크롤만, 좌우 스크롤 없음, 타일은 그대로 정사각', async () => {
  const { srv, fam } = await boot(6);
  try {
    for (const [name, w, h] of SIZES) {
      const { ctx, page } = await tablet(srv, fam, w, h);
      try {
        await page.waitForFunction(() => document.querySelectorAll('.tcard').length === 6);
        await settle(page);
        const s = await homeBox(page);
        assert.ok(s.sh > s.ih, `${name}: 한 화면을 넘으면 위아래 스크롤 ${s.sh} > ${s.ih}`);
        assert.ok(s.sw <= s.iw, '좌우 스크롤 없음');
        const rows = [...new Set(s.cards.map((c) => Math.round(c.t)))].length;
        assert.equal(rows, w > h ? 3 : 6, `${name}: 줄 수 ${rows}`);
        for (const c of s.cards) for (const t of c.tiles) assert.ok(Math.abs(t.w - t.h) <= 2 && t.w >= 40, `${name}: 정사각 ${t.w}x${t.h}`);
        assert.deepEqual(await fails(page, `홈 6명 ${name}`), []);
        // 맨 아래까지 내리면 마지막 줄이 탭 막대 위에 온다
        await page.evaluate(() => window.scrollTo(0, document.documentElement.scrollHeight));
        const b = await homeBox(page);
        assert.ok(b.cards.every((c) => c.b <= b.tab + 0.5), '맨 아래에서 카드가 탭 막대에 안 가림');
      } finally { await ctx.close(); }
    }
  } finally { await srv.close(); }
});

test('홈: 돌리면 다시 맞춤(세로 ↔ 가로, 칸 모양이 바뀜), 자료가 바뀌면 타일 글도 바뀜', async () => {
  const { srv, fam } = await boot(2);
  try {
    const { ctx, page } = await tablet(srv, fam, 820, 1180);
    try {
      await page.waitForFunction(() => document.querySelectorAll('.tcard').length === 2);
      assert.equal(await page.locator('.tpg').getAttribute('data-shape'), 'strip');
      await page.setViewportSize({ width: 1180, height: 820 });
      await page.waitForFunction(() => document.querySelector('.tpg')?.dataset.shape === 'stack');
      await settle(page);
      let s = await homeBox(page);
      assert.ok(s.sh <= s.ih && s.sw <= s.iw, '가로: 한 화면');
      await page.setViewportSize({ width: 768, height: 1024 });
      await page.waitForFunction(() => document.querySelector('.tpg')?.dataset.shape === 'strip' && innerWidth === 768);
      await settle(page);
      s = await homeBox(page);
      assert.ok(s.sh <= s.ih && s.sw <= s.iw, '작은 세로: 한 화면');
      // 휴대폰 폭으로 줄이면 휴대폰 카드, 다시 키우면 태블릿
      await page.setViewportSize({ width: 375, height: 760 });
      await page.waitForFunction(() => document.querySelectorAll('.baby .acts8').length === 2 && !document.querySelector('.tcard'));
      await page.setViewportSize({ width: 1180, height: 820 });
      await page.waitForFunction(() => document.querySelectorAll('.tcard').length === 2);
      // 소변 타일을 누르면 그 타일 글이 바로 바뀜
      const tile = page.locator('.tcard', { has: page.locator('.bn', { hasText: /^서아$/ }) }).locator('.tl8[data-item="소변"]');
      assert.match(await tile.innerText(), /기록 없음/);
      await tile.click();
      await page.locator('.sheet [data-size="소"]').click(); // 양 고르기 창
      await page.locator('.toast:not(.hide) .t', { hasText: '서아 소변 저장' }).waitFor();
      await page.waitForFunction(() => /양 · 소방금/.test(document.querySelector('.tcard:nth-child(2) .tl8[data-item="소변"]').textContent));
      const t = await page.locator('.toast:not(.hide)').boundingBox();
      assert.ok(t.width <= 560.5 && Math.abs((t.x + t.width / 2) - 590) < 2, `알림 가운데 ${JSON.stringify(t)}`);
    } finally { await ctx.close(); }
  } finally { await srv.close(); }
});

test('타일 체온: 반올림해 38.0으로 보이면 경고 색도 같이(37.96)', async () => {
  const { srv, fam, babies } = await boot(1);
  await addRecs(srv, fam.k, [{ babyId: babies[0].id, item: '체온', start: K('2026-12-20T21:00'), value: 37.96 }]);
  try {
    const { ctx, page } = await tablet(srv, fam, 1180, 820);
    try {
      const v = page.locator('.tl8[data-item="체온"] .v');
      await page.waitForFunction(() => /38\.0도/.test(document.querySelector('.tl8[data-item="체온"] .v')?.textContent || ''));
      assert.equal(await v.evaluate((e) => e.classList.contains('hot')), true);
    } finally { await ctx.close(); }
  } finally { await srv.close(); }
});

test('창(아래에서 올라옴)은 폭 560px 이하로 가운데', async () => {
  const { srv, fam } = await boot(2);
  try {
    for (const [, w, h] of SIZES) {
      const { ctx, page } = await tablet(srv, fam, w, h);
      try {
        await page.locator('.tcard').first().locator('.tl8[data-item="대변"]').click();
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

test('오늘: 가로는 시계·합계 왼쪽 + 목록 오른쪽, 세로는 시계·합계 나란히 + 목록 아래; 돌리면 다시 맞춤', async () => {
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
        // 세로로 돌리면 시계와 합계가 나란히, 목록은 아래(여전히 함께)
        await page.setViewportSize({ width: 820, height: 1180 });
        await page.waitForTimeout(500);
        await settle(page);
        const p = await page.evaluate(() => { const b = document.querySelector('[data-view="today"] .pg').getBoundingClientRect(); return { l: b.left, r: b.right, w: innerWidth }; });
        assert.ok(Math.abs(p.l - (p.w - p.r)) < 2, '세로는 가운데');
        const v = await page.evaluate(() => { const r = (s) => document.querySelector(s).getBoundingClientRect(); return { dial: r('.dialcard'), sum: r('.sum'), list: r('.lcard') }; });
        assert.ok(v.dial.right < v.sum.left && Math.abs(v.dial.top - v.sum.top) < 1.5 && Math.abs(v.dial.bottom - v.sum.bottom) < 1.5, '나란히, 위아래 같은 선');
        assert.ok(v.list.top >= v.sum.bottom && Math.abs(v.list.left - v.dial.left) < 1.5 && Math.abs(v.list.right - v.sum.right) < 1.5, '목록은 아래 전체 폭');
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
          if (w >= 1100) assert.ok(cols >= 3); // 윗줄 3칸, 아랫줄 넓은 2칸
          // 빈칸 없음: 줄마다 카드가 오른쪽 끝까지
          const holes = await page.evaluate(() => { const c = [...document.querySelectorAll('.sbody>.card[data-card]')].map((e) => e.getBoundingClientRect()); const R = Math.max(...c.map((r) => r.right)), rows = {}; for (const r of c) (rows[Math.round(r.top)] ||= []).push(r.right); return Object.values(rows).filter((x) => Math.abs(Math.max(...x) - R) > 2).length; });
          assert.equal(holes, 0, `통계 빈칸 ${name}`);
          await noHScroll(page);
          assert.deepEqual(await fails(page, `통계 ${name} ${scheme}`), []);
          await page.locator('[data-view="stats"] .seg button', { hasText: '목록' }).click();
          await page.waitForSelector('.sbody>.card.lst');
          await noHScroll(page);
          assert.deepEqual(await fails(page, `통계 목록 ${name} ${scheme}`), []);
          if (scheme === 'light' && name === '세로') { await page.locator('[data-view="stats"] .seg button', { hasText: '그래프' }).click(); await page.waitForSelector('.sbody>.card[data-card]'); await settle(page); await shot(page, 'tab-stats-portrait.png'); }
        } finally { await ctx.close(); }
      }
    }
  } finally { await srv.close(); }
});

test('설정·아기 수정·시리: 가운데, 넓으면 설정은 두 칸(1040px 이하)·나머지 640px 이하, 탭 막대 가운데', async () => {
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
            const b = document.querySelector('[data-view="settings"] .mecard').getBoundingClientRect();
            const tb = [...document.querySelectorAll('#tabbar button')].map((e) => e.getBoundingClientRect());
            return { l: b.left, r: b.right, w: innerWidth, tl: tb[0].left, tr: tb[tb.length - 1].right };
          });
          assert.ok(g.r - g.l <= (w >= 900 ? 1040 : 640), `폭 ${g.r - g.l}`);
          if (w >= 900) { // 두 칸: 나란한 칸은 위아래가 같은 선
            const m = await page.evaluate(() => Object.fromEntries([...document.querySelectorAll('[data-group] .list')].map((e) => { const r = e.getBoundingClientRect(); return [e.closest('[data-group]').dataset.group, [Math.round(r.top), Math.round(r.bottom)]]; })));
            for (const [a, b] of [['아기', '가족'], ['알림 · 수면', '연결'], ['화면', '계정']]) assert.deepEqual(m[a], m[b], `${a}|${b}`);
          }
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
          await page.evaluate(() => import('./js/shell.js').then((m) => m.showView('setup')));
          await page.waitForSelector('[data-view="setup"] .login');
          const s = await page.evaluate(() => { const b = document.querySelector('[data-view="setup"] .login').getBoundingClientRect(); return { l: b.left, r: b.right, w: innerWidth }; });
          assert.ok(s.r - s.l <= 640 && Math.abs(s.l - (s.w - s.r)) < 2, `${name} ${JSON.stringify(s)}`);
          await noHScroll(page);
        } finally { await ctx.close(); }
      }
    }
  } finally { await srv.close(); }
});

test('오늘 목록: 체온 줄은 온도계 그림(특이사항 그림 아님), 세로도 가운데', async () => {
  const { srv, fam } = await boot(2, { days: 1 });
  try {
    const { ctx, page } = await tablet(srv, fam, 820, 1180);
    try {
      await page.locator('#tabbar [data-tab="today"]').click();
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
      assert.ok(Math.abs(p.l - p.r) < 2, JSON.stringify(p));
    } finally { await ctx.close(); }
  } finally { await srv.close(); }
});

test('보기 권한 태블릿: 타일은 눌리지 않지만 마지막 기록 글자는 흐리지 않음(아이콘·이름만 흐림)', async () => {
  const { srv, fam } = await boot(2);
  const viewer = await joinAs(srv, fam.k, '보기', { id: 1005, nickname: '할머니' });
  const { page, errors } = await openPhone(browser, srv, { k: viewer.k, width: 1180, height: 820, clock: NOW });
  await page.locator('.tl8 .w:not(:empty)').first().waitFor();
  assert.equal(await page.locator('.tl8:not([disabled])').count(), 0);
  const seen = await page.locator('.tl8').evaluateAll((els) => els.map((e) => {
    const op = (x) => (x ? getComputedStyle(x).opacity : null);
    return { tile: op(e), ab: op(e.querySelector('.ab')), b: op(e.querySelector('b')), v: op(e.querySelector('.v')), w: op(e.querySelector('.w')), on: e.classList.contains('on') };
  }));
  for (const t of seen) {
    assert.deepEqual([t.tile, t.v, t.w], ['1', '1', '1'], JSON.stringify(t));
    assert.deepEqual([t.ab, t.b], t.on ? ['0.8', '0.8'] : ['0.55', '0.55'], JSON.stringify(t));
  }
  assert.ok(seen.some((t) => t.on) && seen.some((t) => !t.on));
  assert.deepEqual(await fails(page, '보기 태블릿 홈'), []);
  assert.deepEqual(errors, []);
  await page.context().close();
  await srv.close();
});

test('진행 시간이 10시간을 넘어도 잘리지 않음', async () => {
  const { srv, fam, babies } = await boot(3);
  await addRecs(srv, fam.k, [
    { babyId: babies[1].id, item: '분유', start: NOW - (11 * 60 + 23) * MIN, end: null },
    { babyId: babies[2].id, item: '수면', start: NOW - (13 * 60 + 51) * MIN, end: null },
    { babyId: babies[2].id, item: '소변', start: NOW - 2 * 60 * MIN },
  ]);
  try {
    for (const [w, h] of [[1024, 768], [768, 1024], [800, 1280], [1180, 820]]) {
      const { ctx, page } = await tablet(srv, fam, w, h);
      await page.waitForFunction(() => document.querySelectorAll('.tcard .lv:not(.done) .tm').length >= 3);
      const cut = await page.locator('.lv:not(.done) .tm').evaluateAll((els) => els.filter((e) => e.scrollWidth > e.clientWidth + 1).map((e) => e.textContent));
      assert.deepEqual(cut, [], `${w}x${h}`);
      // 항목 이름과 진행 시간은 같은 글자 크기(아주 좁은 칸은 두 줄로 나뉘어 시간만 조금 작을 수 있음)
      if (w >= 1024) assert.equal(await page.locator('.lv:not(.done) .lh').evaluateAll((els) => els.every((e) => getComputedStyle(e.querySelector('.it')).fontSize === getComputedStyle(e.querySelector('.tm')).fontSize)), true, `${w}x${h} 같은 크기`);
      await ctx.close();
    }
  } finally { await srv.close(); }
});

test('타일 안 글: 마지막 기록 한 줄, 38.0도 이상은 경고 색, 진행 중·기록 없음, 누르면 같은 창', async () => {
  const { srv, fam, babies } = await boot(2);
  await addRecs(srv, fam.k, [
    { babyId: babies[1].id, item: '체온', start: K('2026-12-20T20:30'), value: 38.4 },
    { babyId: babies[0].id, item: '체중', start: K('2026-12-18T10:00'), value: 5.24 },
    { babyId: babies[0].id, item: '분유', start: NOW - 3 * 60 * MIN, end: NOW - 160 * MIN, ml: 120 },
    { babyId: babies[0].id, item: '대변', start: NOW - 5 * 60 * MIN, poo: '소/노랑/보통' },
    { babyId: babies[0].id, item: '소변', start: NOW - 40 * MIN, poo: '중' },
    { babyId: babies[0].id, item: '소변', start: NOW - 100 * MIN },
  ]);
  try {
    const { ctx, page } = await tablet(srv, fam, 1180, 820);
    try {
      await page.waitForFunction(() => document.querySelectorAll('.tl8').length === 16);
      const card = (name) => page.locator('.tcard', { has: page.locator('.bn', { hasText: new RegExp(`^${name}$`) }) });
      const tile = (name, item) => card(name).locator(`.tl8[data-item="${item}"]`);
      const lines = async (name, item) => (await tile(name, item).innerText()).split('\n').map((x) => x.trim()).filter(Boolean);
      assert.deepEqual(await lines('하준', '분유'), ['분유', '120ml', '2시간 40분 전']);
      assert.deepEqual(await lines('하준', '수면'), ['수면', '진행 중', '21:05 시작']);
      assert.deepEqual(await lines('하준', '소변'), ['소변', '양 · 중', '40분 전']);
      assert.deepEqual(await lines('하준', '대변'), ['대변', '소 · 노랑 · 보통', '5시간 전']);
      assert.deepEqual(await lines('하준', '체온'), ['체온', '37.2도', '2시간 10분 전']);
      assert.deepEqual(await lines('하준', '체중'), ['체중', '5.24kg', '12월 18일']);
      assert.deepEqual(await lines('하준', '특이사항'), ['특이사항', '밤에 기침 3번, 열 37.5도', '어제']);
      assert.deepEqual(await lines('서아', '체중'), ['체중', '기록 없음']);
      assert.equal(await tile('하준', '수면').evaluate((e) => e.classList.contains('on')), true);
      assert.equal(await tile('하준', '분유').evaluate((e) => e.classList.contains('on')), false);
      const hot = (name) => tile(name, '체온').locator('.v').evaluate((e) => ({ cls: e.classList.contains('hot'), c: getComputedStyle(e).color }));
      const cool = await hot('하준'), warm = await hot('서아');
      assert.equal(cool.cls, false);
      assert.equal(warm.cls, true);
      assert.notEqual(warm.c, cool.c, '38.0도 이상은 다른(경고) 색');
      // 휴대폰처럼 같은 창이 열림
      await tile('하준', '체온').click();
      await page.locator('.sheet:not(.closing) h4', { hasText: '하준 체온' }).waitFor();
      await page.keyboard.press('Escape');
      await page.waitForFunction(() => document.querySelectorAll('.sheet:not(.closing)').length === 0);
      await tile('서아', '특이사항').click();
      await page.locator('.sheet:not(.closing) h4', { hasText: '서아 특이사항' }).waitFor();
    } finally { await ctx.close(); }
  } finally { await srv.close(); }
});
