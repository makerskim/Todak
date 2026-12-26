// 실기기 흉내: 아이폰 크기(13 · SE · 15 Pro Max · 폭 320 · 홈 화면 앱 높이)와 태블릿(820×1180 · 1180×820)에서
// 사용자처럼 처음부터 끝까지 눌러 보며 화면마다 검사한다: 글자 넘침·잘림, 글자 겹침, 탭 줄 뒤에 가려짐, 좌우 스크롤(layoutView)
// + 전체 점검의 글자 크기·대비·누르는 곳·문구(auditView). 크롬만 있어 사파리 대신 아이폰 크기·터치·배율을 흉내 낸다.
import test, { before, after } from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { chromium } from './pw.mjs';
import { startServer } from './server.mjs';
import { api, addRecs, shot, setupFamily, seedBabies } from './helpers.mjs';
import { seedDays } from './seed.mjs';
import { mockGoogle, happy } from './google-mock.mjs';
import { auditView, layoutView, settle, fmt } from './audit-lib.mjs';

// 기기 목록(playwright devices)은 chromium과 같은 곳에서 가져옴
const pwRoot = [process.env.PLAYWRIGHT_NODE_ROOT, '/opt/node-tools'].filter(Boolean);
function loadDevices() {
  try { return createRequire(import.meta.url)('playwright').devices; } catch { /* 전역 */ }
  for (const r of pwRoot) { try { return createRequire(r.replace(/\/?$/, '/') + 'x.js')('playwright').devices; } catch { /* 다음 */ } }
  throw new Error('playwright devices 없음');
}
const devices = loadDevices();

const K = (s) => Date.parse(s + '+09:00');
const NOW = K('2026-12-20T21:40');
const MIN = 60e3;

const SIZES = [
  { name: '아이폰13', dev: 'iPhone 13', schemes: ['light', 'dark'] },
  { name: '아이폰SE', dev: 'iPhone SE', schemes: ['light', 'dark'], manual: true },
  { name: '아이폰15프로맥스', dev: 'iPhone 15 Pro Max', schemes: ['light'] },
  { name: '폭320', dev: 'iPhone SE', viewport: { width: 320, height: 640 }, schemes: ['light'] },
  { name: '홈화면앱', dev: 'iPhone 13', viewport: { width: 390, height: 844 }, standalone: true, schemes: ['dark'] }, // 사파리 주소 줄 없는 높이
  { name: '태블릿세로', viewport: { width: 820, height: 1180 }, touch: true, schemes: ['light'] },
  { name: '태블릿가로', viewport: { width: 1180, height: 820 }, touch: true, schemes: ['light'] },
];

let browser;
before(async () => { browser = await chromium.launch(); });
after(async () => { await browser?.close(); });

const sheets = (page) => page.locator('.sheet:not(.closing)');
const top = (page) => sheets(page).last();
const btn = (loc, name) => loc.getByRole('button', { name, exact: true });
async function closeAll(page) {
  for (let i = 0; i < 6 && (await sheets(page).count()) > 0; i++) {
    await page.keyboard.press('Escape');
    await page.waitForFunction(() => document.querySelectorAll('.sheet:not(.closing)').length === 0, null, { timeout: 2000 }).catch(() => {});
  }
  await page.waitForFunction(() => document.querySelectorAll('.scrim').length === 0);
}
const goTab = async (page, tab, ready) => { await page.locator(`#tabbar [data-tab="${tab}"]`).click(); await page.waitForSelector(ready); };

function ctxOpts(size, scheme) {
  const base = size.dev ? { ...devices[size.dev] } : { viewport: size.viewport, isMobile: false, hasTouch: !!size.touch };
  if (size.viewport) base.viewport = size.viewport;
  delete base.defaultBrowserType;
  return { ...base, deviceScaleFactor: 2, colorScheme: scheme, serviceWorkers: 'block' };
}

function auditor(tag) {
  const fails = [], seen = new Set(), views = [];
  return {
    fails, views,
    async check(page, view) {
      views.push(view);
      await settle(page);
      await shot(page, `devices/${tag}/${String(views.length).padStart(2, '0')}-${view.replace(/ /g, '-')}.png`);
      for (const f of [...await layoutView(page, view), ...await auditView(page, view)]) {
        const key = `${f.kind}|${f.sel}|${f.view}`;
        if (!seen.has(key)) { seen.add(key); fails.push(f); }
      }
    },
  };
}

/** 생일 줄 → 바퀴 창으로 날짜·시각 고르기 */
async function pickBirth(page, A, { m, d, hh, mm }) {
  await page.locator('[data-birth=date]').click();
  await top(page).locator('.wheel .col.d').waitFor();
  if (A) await A.check(page, '생일 날짜 창');
  await top(page).locator('.col.mo').evaluate((c, i) => { c.scrollTop = i * 40; }, m - 1);
  await page.waitForTimeout(150);
  await top(page).locator('.col.d').evaluate((c, i) => { c.scrollTop = i * 40; }, d - 1);
  await page.waitForFunction((t) => document.querySelector('.sheet:not(.closing) [data-pick-value]')?.textContent.includes(t), `${m}월 ${d}일`);
  await btn(top(page), '확인').click();
  await page.waitForFunction(() => !document.querySelector('.sheet'));
  await page.locator('[data-birth=time]').click();
  await top(page).locator('.wheel .col.h').waitFor();
  await top(page).locator('.col.h').evaluate((c, i) => { c.scrollTop = i * 40; }, hh);
  await top(page).locator('.col.m').evaluate((c, i) => { c.scrollTop = i * 40; }, mm);
  await page.waitForFunction((t) => document.querySelector('.sheet:not(.closing) [data-pick-value]')?.textContent === t, `${hh < 12 ? '오전' : '오후'} ${hh % 12 || 12}:${String(mm).padStart(2, '0')}`);
  if (A) await A.check(page, '태어난 시각 창');
  await btn(top(page), '확인').click();
  await page.waitForFunction(() => !document.querySelector('.sheet'));
}

/** 구글로 시트 만들기(흉내) → 구글로 시작 → 아기 둘 */
async function newRecordGoogle(ctx, page, srv, A) {
  const execUrl = srv.macroUrl('dep-t');
  srv.setNeedAllow(true);
  await mockGoogle(ctx, { replies: happy(execUrl) });
  await page.goto(srv.url + '/');
  // 처음 화면: 구글로 시작 하나(카카오는 초대 링크에서만)
  await page.waitForSelector('[data-view="login"] [data-login=google]');
  assert.equal(await page.locator('[data-view="login"] [data-login=kakao]').count(), 0);
  await A.check(page, '로그인');
  await page.evaluate(() => import('./js/shell.js').then((m) => m.showView('setup')));
  await btn(page, '구글로 시트 만들기').waitFor();
  await A.check(page, '새 기록 구글');
  await btn(page, '구글로 시트 만들기').click();
  await btn(page, '허용').waitFor();
  await A.check(page, '새 기록 허용');
  const [popup] = await Promise.all([ctx.waitForEvent('page'), btn(page, '허용').click()]);
  await popup.waitForLoadState(); await popup.close();
  await page.locator('.gsteps li[aria-current=step]', { hasText: '구글로 시작' }).waitFor({ timeout: 10000 });
  await A.check(page, '새 기록 구글로 시작');
  await page.locator('.gsetup [data-login=google]').click();
  await page.waitForSelector('[data-view="baby-edit"]');
  // 로그인 직후 가운데 이름 창: 아기가 아직 없으니 관계만
  await top(page).locator('[data-rel]').first().waitFor();
  await A.check(page, '로그인 직후 이름 창');
  await top(page).locator('[data-rel="아빠"]').click();
  assert.equal(await top(page).getByLabel('내 이름').inputValue(), '아빠');
  await btn(top(page), '저장').click();
  await page.waitForFunction(() => !document.querySelector('.sheet'));
  await A.check(page, '아기 추가 처음');
  await page.getByLabel('이름', { exact: true }).fill('하준');
  await pickBirth(page, A, { m: 11, d: 2, hh: 7, mm: 22 });
  assert.equal(await page.locator('[data-birth=time] .bv').innerText(), '오전 7:22');
  await A.check(page, '아기 추가 고른 뒤');
  await btn(page, '저장').click();
  await page.waitForSelector('[data-view="home"] :is(.baby,.tcard)');
  await goTab(page, 'settings', '[data-view="settings"] .tgrid');
  await btn(page.locator('[data-view=settings]'), '아기 추가').click();
  await page.waitForSelector('[data-view="baby-edit"]');
  await page.getByLabel('이름', { exact: true }).fill('서아');
  await page.locator('.sex button', { hasText: '여아' }).click();
  await pickBirth(page, null, { m: 11, d: 2, hh: 7, mm: 25 });
  await btn(page, '저장').click();
  await page.waitForSelector('[data-view="settings"] .tgrid');
  // 관계로 고른 이름은 아기 이름을 따라감
  await page.locator('[data-row=name] .v', { hasText: '아빠' }).waitFor();
  return execUrl;
}

async function homeViews(page, A) {
  await goTab(page, 'home', '[data-view="home"] :is(.baby,.tcard)');
  await A.check(page, '홈');
  const card = page.locator('[data-view="home"] :is(.baby,.tcard)').first();
  const names = (await card.locator('.a8, .tl8').evaluateAll((es) => es.map((e) => e.dataset.item || e.getAttribute('aria-label') || e.textContent.trim())));
  for (let i = 0; i < names.length; i++) {
    await card.locator('.a8, .tl8').nth(i).click();
    await page.waitForTimeout(450);
    if (await sheets(page).count()) {
      await A.check(page, `홈 ${names[i]} 창`);
      // 메모·특이사항은 글을 써 봄(16px 미만 글 칸이면 아이폰이 화면을 키움 → 검사)
      const ta = top(page).locator('textarea');
      if (await ta.count()) { await ta.fill('밤에 기침 3번, 열 37.5도'); await A.check(page, `홈 ${names[i]} 쓴 뒤`); }
      await closeAll(page);
    } else await A.check(page, `홈 ${names[i]} 누른 뒤`);
  }
  // 진행 중 칸의 종료
  const end = card.getByRole('button', { name: '종료', exact: true }).first();
  if (await end.count()) { await end.click(); await page.waitForTimeout(450); await A.check(page, '홈 종료 누른 뒤'); await closeAll(page); }
}

async function todayViews(page, A) {
  await goTab(page, 'today', '[data-view="today"] .dayrow');
  await A.check(page, '오늘 그래프');
  const segBtn = page.locator('[data-view="today"] .seg button', { hasText: '목록' });
  if (await segBtn.isVisible()) await segBtn.click(); // 가로 태블릿은 그래프와 목록이 나란히
  await page.waitForSelector('.tl .it');
  await A.check(page, '오늘 목록');
  const row = page.locator('.tl .it').filter({ has: page.locator('.in', { hasText: /^분유$/ }) }).nth(1);
  await row.evaluate((e) => e.scrollIntoView({ block: 'center' }));
  const b = await row.locator('.fg').boundingBox();
  const y = b.y + b.height / 2;
  await page.mouse.move(b.x + b.width - 30, y); await page.mouse.down();
  await page.mouse.move(b.x + b.width - 100, y, { steps: 4 }); await page.mouse.move(b.x + 30, y, { steps: 4 }); await page.mouse.up();
  await row.locator('.bk .d').waitFor({ state: 'visible' });
  await A.check(page, '오늘 밀어서 버튼');
  await row.locator('.bk .d').click();
  await page.locator('.sheet.dlg:not(.closing) h4').waitFor();
  await A.check(page, '오늘 삭제 확인');
  await btn(top(page), '취소').click();
  await page.waitForFunction(() => document.querySelectorAll('.scrim').length === 0);
  await row.locator('.fg').click({ force: true });
  await top(page).locator('.fields').waitFor();
  await A.check(page, '오늘 수정 창');
  await top(page).locator('.fields .f', { hasText: '시작' }).click();
  await top(page).locator('.wheel').waitFor();
  await A.check(page, '오늘 수정 시작 바퀴');
  await closeAll(page);
  await page.locator('.addp').click();
  await top(page).locator('.fields').waitFor();
  await A.check(page, '오늘 지난 기록 추가');
  await closeAll(page);
}

async function statsViews(page, A) {
  await goTab(page, 'stats', '[data-view="stats"] .card');
  const periods = (await page.locator('.six.seg button').allInnerTexts()).map((t) => t.trim()).filter((t) => t !== '기간');
  for (const mode of ['그래프', '목록']) {
    const pickMode = page.locator('[data-view="stats"] .prow .seg button', { hasText: mode });
    if (await pickMode.isVisible()) await pickMode.click(); else if (mode === '목록') continue; // 태블릿은 그래프와 표를 함께
    for (const c of await page.locator('.cats .cat').all()) { const n = await c.innerText(); await c.click(); await settle(page); await A.check(page, `통계 ${mode} ${n}`); }
    await page.locator('.cats .cat').first().click();
    for (const p of periods) {
      await page.locator('.six.seg button', { hasText: new RegExp(`^${p}$`) }).click();
      await settle(page);
      await A.check(page, `통계 ${mode} ${p}`);
    }
  }
  await page.locator('.six.seg button').last().click();
  await page.waitForSelector('.rangesheet .cal');
  await A.check(page, '통계 기간 선택 창');
  await closeAll(page);
}

async function settingsViews(page, A) {
  await goTab(page, 'settings', '[data-view="settings"] .tgrid');
  await A.check(page, '설정'); // 배치 검사가 맨 아래까지 내려 탭 줄 뒤 가림도 봄
  await page.locator('[data-row=open]').click();
  await top(page).locator('[data-qr] svg').waitFor();
  await A.check(page, '다른 기기에서 열기');
  await closeAll(page);
  await page.locator('[data-row=invite]').click();
  await btn(top(page), '링크 만들기').click();
  await top(page).locator('[data-invite-link]').waitFor();
  await A.check(page, '초대 링크');
  await closeAll(page);
  await page.locator('[data-row=night]').click();
  await top(page).locator('.wheel').waitFor();
  await A.check(page, '밤잠');
  await closeAll(page);
  await page.locator('[data-row=buttons]').click();
  await page.waitForSelector('[data-view="buttons"]');
  await A.check(page, '버튼');
  await page.getByRole('button', { name: '뒤로' }).click();
  await page.waitForSelector('[data-view="settings"] .tgrid');
  await page.locator('[data-row=siri]').click();
  await page.waitForSelector('[data-view="siri"]');
  await A.check(page, '시리');
  await page.getByRole('button', { name: '뒤로' }).click();
  await page.waitForSelector('[data-view="settings"] .tgrid');
  await page.locator('[data-baby-row]').first().click();
  await page.waitForSelector('[data-view="baby-edit"]');
  await A.check(page, '아기 수정');
  await page.getByRole('button', { name: '뒤로' }).click();
  await page.waitForSelector('[data-view="settings"] .tgrid');
}

for (const size of SIZES) {
  for (const scheme of size.schemes) {
    test(`실기기 흉내 ${size.name} ${scheme === 'light' ? '밝은' : '어두운'}: 새 기록부터 설정 맨 아래까지`, { timeout: 240000 }, async () => {
      const srv = await startServer();
      const A = auditor(`${size.name}-${scheme}`);
      const ctx = await browser.newContext(ctxOpts(size, scheme));
      // 홈 화면 앱: 아이폰 navigator.standalone 과 display-mode: standalone 흉내
      if (size.standalone) await ctx.addInitScript(() => {
        Object.defineProperty(navigator, 'standalone', { value: true, configurable: true });
        const mm = window.matchMedia.bind(window);
        window.matchMedia = (q) => (/display-mode:\s*standalone/.test(q) ? { matches: true, media: q, addEventListener() {}, removeEventListener() {}, addListener() {}, removeListener() {} } : mm(q));
      });
      const errors = [];
      try {
        let page = await ctx.newPage();
        page.setDefaultTimeout(10000);
        page.on('pageerror', (e) => errors.push(String(e)));
        await newRecordGoogle(ctx, page, srv, A);
        // 기록을 넉넉히 넣고 시계를 고정해 다시 엶
        const k = await page.evaluate(() => localStorage.getItem('bl.key'));
        const babies = (await api(srv, 'pull', { k, since: 0 })).babies;
        await seedDays(srv, k, babies, { days: 14, now: NOW });
        await addRecs(srv, k, [
          { babyId: babies[1].id, item: '분유', start: NOW - 40 * MIN },
          { babyId: babies[0].id, item: '메모', start: NOW - 90 * MIN, memo: '아주 긴 메모 글이 한 줄에 다 들어가지 않을 때 보이는 모습 확인용' },
          { babyId: babies[1].id, item: '체온', start: NOW - 120 * MIN, value: 37.2 },
        ]);
        await page.close();
        page = await ctx.newPage();
        page.setDefaultTimeout(10000);
        page.on('pageerror', (e) => errors.push(String(e)));
        await page.clock.install({ time: NOW });
        await page.goto(srv.url + '/');
        await page.waitForSelector('[data-view="home"] :is(.baby,.tcard)');
        await homeViews(page, A);
        await todayViews(page, A);
        await statsViews(page, A);
        await settingsViews(page, A);
        // 새 기록에는 고른 이름이 기록한 사람으로
        await goTab(page, 'home', '[data-view="home"] :is(.baby,.tcard)');
        await page.locator('[data-view="home"] :is(.baby,.tcard)').first().locator('.a8[data-item="소변"], .tl8[data-item="소변"], .a8:has-text("소변")').first().click();
        await page.locator('.sheet [data-size="중"]').click(); // 양 고르기 창
        await goTab(page, 'today', '[data-view="today"] .dayrow');
        const lb = page.locator('[data-view="today"] .seg button', { hasText: '목록' });
        if (await lb.isVisible()) await lb.click();
        await page.locator('.tl .it').filter({ has: page.locator('.in', { hasText: /^소변$/ }) }).filter({ hasText: /21:4\d/ }).first().locator('.fg').click({ force: true });
        await top(page).locator('.fields .f', { hasText: '아빠' }).waitFor();
        await closeAll(page);
        if (size.manual) {
          // 시트 주소 직접 입력으로 새 기록(새 기기)
          const fresh = await startServer();
          const c2 = await browser.newContext(ctxOpts(size, scheme));
          try {
            await mockGoogle(c2, {});
            const p2 = await c2.newPage();
            p2.on('pageerror', (e) => errors.push(String(e)));
            await p2.goto(fresh.url + '/');
            await p2.evaluate(() => import('./js/shell.js').then((m) => m.showView('setup')));
            await btn(p2, '시트 주소 직접 입력').click();
            await p2.getByLabel('시트 주소').fill(fresh.execUrl);
            await A.check(p2, '새 기록 주소 입력');
            await p2.locator('.login.setup .kakao').click();
            await p2.waitForSelector('[data-view="baby-edit"]');
            await A.check(p2, '주소 입력 뒤 아기 추가');
          } finally { await c2.close(); await fresh.close(); }
        }
      } finally { await ctx.close(); await srv.close(); }
      assert.deepEqual(errors, []);
      assert.ok(A.views.length >= 30, `검사한 화면 ${A.views.length}`);
      assert.deepEqual(fmt(A.fails), [], `${A.views.length}개 화면 검사`);
    });
  }
}

// 아기 수에 따른 배치(전체 점검에서 찾음): 셋이면 아이폰 SE 통계 목록의 항목 이름이 값과 겹치고 오늘 합계가 말줄임,
// 세로 태블릿 진행 칸의 "2시간 20분"이 [수정] 뒤로 넘침. 한 명이면 오늘 목록에 거를 칩·이름 칸이 없음.
async function seededPage(size, scheme, n, o = {}) {
  const srv = await startServer();
  const { k } = await setupFamily(srv);
  const names = o.name ? [o.name] : n > 1 && size.viewport && size.viewport.width >= 1024 ? ['김시영', '김서아', '김지안'] : ['하준', '서아', '지안'];
  const babies = await seedBabies(srv, k, [
    { name: names[0], birth: K('2026-11-01T07:22') }, { name: names[1], sex: '여아', birth: K('2026-11-01T07:25') }, { name: names[2], birth: K('2026-11-01T07:31') },
  ].slice(0, n));
  await seedDays(srv, k, babies, { days: 14, now: NOW });
  // 넓은 화면은 진행 중 없이 끝난 기록(체온)이 맨 위 칸에: 실제로 본 화면
  if (size.viewport && size.viewport.width >= 1024) await addRecs(srv, k, [{ babyId: babies[0].id, item: '체온', start: NOW - 5 * MIN, value: 36.8 }]);
  else await addRecs(srv, k, [{ babyId: babies[0].id, item: '수면', start: NOW - 50 * MIN }]);
  const ctx = await browser.newContext(ctxOpts(size, scheme));
  await ctx.addInitScript(([key, exec]) => { localStorage.setItem('bl.key', key); localStorage.setItem('bl.endpoint', exec); }, [k, srv.execUrl]);
  const page = await ctx.newPage();
  page.setDefaultTimeout(10000);
  const errors = [];
  page.on('pageerror', (e) => errors.push(String(e)));
  await page.clock.install({ time: NOW });
  await page.goto(srv.url + '/');
  await page.waitForSelector('[data-view="home"] :is(.baby,.tcard)');
  await closeAll(page);
  return { srv, ctx, page, errors };
}

test('아기 셋: 아이폰 SE 통계 목록·오늘 합계, 세로 태블릿 진행 칸에 겹침·넘침 없음', { timeout: 120000 }, async () => {
  const A = auditor('아기셋');
  const se = await seededPage({ dev: 'iPhone SE' }, 'light', 3);
  try {
    await goTab(se.page, 'today', '[data-view="today"] .sum');
    assert.equal(await se.page.locator('.sum.many').count(), 1);
    await A.check(se.page, '오늘 그래프 셋');
    await goTab(se.page, 'stats', '[data-view="stats"] .card');
    await se.page.locator('[data-view="stats"] .seg button', { hasText: '목록' }).click();
    await se.page.waitForSelector('.tbl.many');
    await A.check(se.page, '통계 목록 셋');
    assert.deepEqual(se.errors, []);
  } finally { await se.ctx.close(); await se.srv.close(); }
  const tab = await seededPage({ viewport: { width: 820, height: 1180 }, touch: true }, 'dark', 3);
  try {
    await A.check(tab.page, '세로 태블릿 홈 셋');
    assert.deepEqual(tab.errors, []);
  } finally { await tab.ctx.close(); await tab.srv.close(); }
  assert.deepEqual(fmt(A.fails), []);
});

test('아기 한 명: 오늘 목록은 거를 칩·이름 칸 없이 기록 수와 [+]만', { timeout: 60000 }, async () => {
  const A = auditor('아기하나');
  const { srv, ctx, page, errors } = await seededPage({ dev: 'iPhone 13' }, 'light', 1);
  try {
    await goTab(page, 'today', '[data-view="today"] .dayrow');
    await page.locator('[data-view="today"] .seg button', { hasText: '목록' }).click();
    await page.waitForSelector('.tl .it');
    assert.equal(await page.locator('.filt button:not(.addp):not(.ipick)').count(), 0);
    assert.match(await page.locator('.filt .fcnt').innerText(), /^기록 \d+개$/);
    assert.equal(await page.locator('.tl .it .nm').first().isVisible(), false);
    assert.equal(await page.locator('.lh5 span').first().isVisible(), false);
    await A.check(page, '오늘 목록 하나');
    assert.deepEqual(errors, []);
  } finally { await ctx.close(); await srv.close(); }
  assert.deepEqual(fmt(A.fails), []);
});

// 넓은 컴퓨터 화면(크롬 창 안쪽 크기, 1024~2048): 아기 1~3명. 실제로 본 일 — 2000×1030, 1명: 타일이 390px로 늘어나
// 진행 칸이 42px로 눌려 "체온 18:23"이 잘리고 [수정]이 "36.8도" 위에, 이름 아래 "D+31"이 "오늘 수유" 위에 겹침. 오늘 목록 "김..."
const WIDE = [[1024, 700], [1280, 680], [1440, 780], [1680, 950], [1920, 940], [2000, 1030], [2048, 1100]];
for (const n of [1, 2, 3]) {
  test(`넓은 화면 아기 ${n}명: 홈·오늘·통계·설정에 겹침·잘림·늘어남 없음(폭 1024~2048)`, { timeout: 240000 }, async () => {
    const A = auditor(`넓은화면-${n}`);
    for (const [width, height] of WIDE) {
      const scheme = width === 2000 ? 'dark' : 'light';
      const s = await seededPage({ viewport: { width, height } }, scheme, n, { name: n === 1 ? '김시영' : undefined });
      try {
        const tag = `${width}x${height}`;
        await A.check(s.page, `홈 ${tag}`);
        await goTab(s.page, 'today', '[data-view="today"] .dayrow');
        const lb = s.page.locator('[data-view="today"] .seg button', { hasText: '목록' });
        if (await lb.isVisible()) { await A.check(s.page, `오늘 그래프 ${tag}`); await lb.click(); }
        await s.page.waitForSelector('.tl .it');
        await A.check(s.page, `오늘 ${tag}`);
        await goTab(s.page, 'stats', '[data-view="stats"] .card');
        await A.check(s.page, `통계 ${tag}`);
        await goTab(s.page, 'settings', '[data-view="settings"] .tgrid');
        await A.check(s.page, `설정 ${tag}`);
        assert.deepEqual(s.errors, []);
      } finally { await s.ctx.close(); await s.srv.close(); }
    }
    assert.deepEqual(fmt(A.fails), []);
  });
}
