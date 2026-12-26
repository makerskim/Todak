// 전체 점검(Task 15): 모든 탭과 창을 폭 320·375, 밝은·어두운에서 열어 글자·대비·누르는 곳·넘침·잘림·외톨이 줄·문구를 검사하고,
// 두 휴대폰 동시 수면 · 비행기 모드 5개 기록을 끝에서 끝까지 확인한다. 시계는 12월 20일 21:40(한국)에서 흐름.
import test, { before, after } from 'node:test';
import assert from 'node:assert/strict';
import { chromium } from './pw.mjs';
import { startServer } from './server.mjs';
import { api, setupFamily, joinAs, seedBabies, addRecs, serverRecs, openPhone, waitSaved, shot } from './helpers.mjs';
import { seedDays } from './seed.mjs';
import { auditView, settle, fmt } from './audit-lib.mjs';

const MIN = 60e3;
const K = (s) => Date.parse(s + '+09:00');
const NOW = K('2026-12-20T21:40');
const BIRTH = Date.UTC(2026, 10, 1, 15);

let browser;
before(async () => { browser = await chromium.launch(); });
after(async () => { await browser?.close(); });

// ── 도우미
const sheets = (page) => page.locator('.sheet:not(.closing)');
const top = (page) => sheets(page).last();
const btn = (loc, name) => loc.getByRole('button', { name, exact: true });
const card = (page, name) => page.locator('.baby', { has: page.locator('.bn', { hasText: new RegExp(`^${name}$`) }) });

/** 열린 창·알림이 모두 사라질 때까지 닫음 */
async function closeAll(page) {
  for (let i = 0; i < 6 && (await sheets(page).count()) > 0; i++) {
    await page.keyboard.press('Escape');
    await page.waitForFunction(() => document.querySelectorAll('.sheet:not(.closing)').length === 0, null, { timeout: 2000 }).catch(() => {});
  }
  await page.waitForFunction(() => document.querySelectorAll('.scrim').length === 0);
}
/** 제목이 맞는 창이 맨 위에 뜰 때까지 */
async function waitSheet(page, title) {
  await page.waitForFunction((t) => {
    const s = [...document.querySelectorAll('.sheet:not(.closing)')].pop();
    return !!s && [...s.querySelectorAll('h4')].some((h) => h.textContent.trim() === t) && document.querySelectorAll('.sheet.closing').length === 0;
  }, title);
}
const goTab = async (page, tab, ready) => { await page.locator(`#tabbar [data-tab="${tab}"]`).click(); await page.waitForSelector(ready); };

/** 한 화면 검사하고 실패를 모음 */
const SHOT_VIEWS = new Set(['홈', '홈 특이사항 모아보기', '오늘 그래프', '오늘 목록', '오늘 수정 창', '통계 그래프 1개월', '통계 목록 1개월', '설정', '로그인', '아기 수정']);
function makeAuditor(tag = '') {
  const fails = [];
  const seen = new Set();
  const views = [];
  return {
    fails, views,
    async check(page, view) {
      views.push(view);
      if (tag && SHOT_VIEWS.has(view)) await shot(page, `task15-${view.replace(/ /g, '-')}-${tag}.png`);
      for (const f of await auditView(page, view)) { const key = `${f.kind}|${f.sel}|${f.detail}|${f.view}`; if (!seen.has(key)) { seen.add(key); fails.push(f); } }
    },
  };
}

async function bootFamily() {
  const srv = await startServer();
  const fam = await setupFamily(srv);
  const babies = await seedBabies(srv, fam.k, [{ name: '하준', birth: BIRTH }, { name: '서아', sex: '여아', birth: BIRTH }]);
  await seedDays(srv, fam.k, babies, { days: 60, now: NOW });
  const [a, b] = babies.map((x) => x.id);
  await addRecs(srv, fam.k, [
    { babyId: a, item: '수면', start: NOW - 35 * MIN },                    // 진행 중 수면
    { babyId: b, item: '분유', start: NOW - 75 * MIN },                    // 진행 중 + 아직 진행 중? 질문
    { babyId: a, item: '특이사항', start: K('2026-12-19T21:40'), memo: '열 37.8도. 1시간 뒤 37.2도로 내려감. 밤새 두 번 깸' },
    { babyId: a, item: '특이사항', start: K('2026-12-18T14:05'), memo: '분유 먹고 조금 게움' },
    { babyId: b, item: '특이사항', start: K('2026-12-17T10:20'), memo: '양 볼에 붉은 점' },
    { babyId: a, item: '메모', start: K('2026-12-20T20:00'), memo: '아주 긴 메모 글이 한 줄에 다 들어가지 않을 때 줄임표로 보이는 모습 확인용' },
    { babyId: b, item: '체온', start: K('2026-12-20T19:30'), value: 37.2 },
  ]);
  const dad = await joinAs(srv, fam.k, '기록', { id: 1002, nickname: '아빠' });
  const gma = await joinAs(srv, fam.k, '보기', { id: 1003, nickname: '할머니' });
  return { srv, fam, babies, dad, gma };
}

// ── 화면 모음
async function homeViews(page, A, label = '') {
  const L = (s) => `${label}${s}`;
  await A.check(page, L('홈'));
  // 진행 중 칸의 [종료]: 분유 → 양 창
  await card(page, '서아').locator('.now[data-item="분유"]').getByRole('button', { name: '종료', exact: true }).click();
  await waitSheet(page, '서아 분유');
  await A.check(page, L('홈 분유 ml'));
  await closeAll(page);
  await page.locator('.baby').first().waitFor();
  // 특이사항: 글 쓰기(글을 쓴 모습), 모아보기
  await card(page, '하준').locator('.acts8').getByRole('button', { name: '특이사항', exact: true }).click();
  await waitSheet(page, '하준 특이사항');
  await A.check(page, L('홈 특이사항 쓰기'));
  await top(page).locator('textarea').fill('밤에 기침 3번, 열 37.5도');
  await A.check(page, L('홈 특이사항 쓴 뒤'));
  await btn(top(page), '모아보기').click();
  await waitSheet(page, '하준 특이사항 모아보기');
  await A.check(page, L('홈 특이사항 모아보기'));
  await closeAll(page);
  // 대변: 저장 후 창, 알림
  await card(page, '서아').locator('.acts8').getByRole('button', { name: '대변', exact: true }).click();
  await waitSheet(page, '서아 대변');
  await A.check(page, L('홈 대변'));
  await btn(top(page), '저장').click();
  await page.locator('.toast:not(.hide) .t', { hasText: '서아 대변·소변 저장' }).waitFor();
  await A.check(page, L('홈 알림'));
  await closeAll(page);
}

async function todayViews(page, A, editable = true, label = '') {
  const L = (s) => `${label}${s}`;
  await goTab(page, 'today', '[data-view="today"] .dayrow');
  await A.check(page, L('오늘 그래프'));
  await page.locator('[data-view="today"] .seg button', { hasText: '목록' }).click();
  await page.waitForSelector('.tl .it');
  await A.check(page, L('오늘 목록'));
  await page.locator('.filt button', { hasText: '서아' }).click();
  await A.check(page, L('오늘 목록 서아'));
  await page.locator('.filt [data-pick]').click();
  await page.locator('.imenu .mi').first().waitFor();
  await settle(page);
  await A.check(page, L('오늘 항목 목록 펼침'));
  await page.locator('.imenu .mi', { hasText: '분유' }).click();
  await page.locator('.imenu').waitFor({ state: 'detached' });
  await page.locator('.gapt').waitFor();
  await A.check(page, L('오늘 분유만'));
  await page.locator('.filt [data-pick]').click();
  await page.locator('.imenu .mi', { hasText: '전체' }).click();
  await page.locator('.imenu').waitFor({ state: 'detached' });
  await page.locator('.filt button:not(.ipick)', { hasText: '전체' }).click();
  await page.locator('[data-view="today"] .dayrow').getByRole('button', { name: '이전 날', exact: true }).click();
  await A.check(page, L('오늘 어제 목록'));
  await page.locator('[data-view="today"] .dayrow').getByRole('button', { name: '다음 날', exact: true }).click();
  await page.locator('[data-view="today"] .seg button', { hasText: '그래프' }).click();
  await A.check(page, L('오늘 그래프 다시'));
  if (!editable) return;
  await page.locator('[data-view="today"] .seg button', { hasText: '목록' }).click();
  await page.waitForSelector('.tl .it');
  // 밀어서 [수정][삭제]
  const row = page.locator('.tl .it', { has: page.locator('.nm', { hasText: '하준' }) }).filter({ has: page.locator('.in', { hasText: '분유' }) }).first();
  const b = await row.locator('.fg').boundingBox();
  const y = b.y + b.height / 2;
  await page.mouse.move(b.x + b.width - 30, y); await page.mouse.down();
  await page.mouse.move(b.x + b.width - 100, y, { steps: 4 }); await page.mouse.move(b.x + 30, y, { steps: 4 }); await page.mouse.up();
  await row.locator('.bk .d').waitFor({ state: 'visible' });
  await A.check(page, L('오늘 밀어서 버튼'));
  await row.locator('.bk .d').click();
  await page.locator('.sheet.dlg:not(.closing) h4', { hasText: /삭제\?$/ }).waitFor();
  await A.check(page, L('오늘 삭제 확인'));
  await btn(top(page), '취소').click();
  await page.waitForFunction(() => document.querySelectorAll('.scrim').length === 0);
  // 줄 눌러 수정: 본 창, 시작 바퀴(겹침), 양, 메모
  await row.locator('.fg').click({ force: true });
  await top(page).locator('.fields').waitFor();
  await A.check(page, L('오늘 수정 창'));
  await top(page).locator('.fields .f', { hasText: '시작' }).click();
  await top(page).locator('.wheel').waitFor();
  await A.check(page, L('오늘 수정 시작 바퀴'));
  await page.mouse.click(5, 5);
  await page.waitForFunction(() => document.querySelectorAll('.sheet:not(.closing) .wheel').length === 0);
  await top(page).locator('.fields .f', { hasText: '양' }).click();
  await top(page).locator('.ruler').waitFor();
  await A.check(page, L('오늘 수정 양'));
  await page.mouse.click(5, 5);
  await page.waitForFunction(() => document.querySelectorAll('.sheet:not(.closing) .ruler').length === 0);
  await top(page).locator('.fields .f', { hasText: '메모' }).click();
  await top(page).locator('textarea').waitFor();
  await A.check(page, L('오늘 수정 메모'));
  await closeAll(page);
  // 지난 기록 추가
  await page.locator('.addp').click();
  await waitSheet(page, '지난 기록 추가');
  await A.check(page, L('오늘 지난 기록 추가'));
  await closeAll(page);
}

async function statsViews(page, A, label = '') {
  await goTab(page, 'stats', '[data-view="stats"] .card');
  const periods = (await page.locator('.six.seg button').allInnerTexts()).map((t) => t.trim()).filter((t) => t !== '기간');
  assert.ok(periods.length >= 4, `기간 ${periods}`);
  for (const mode of ['그래프', '목록']) {
    const pickMode = page.locator('[data-view="stats"] .prow .seg button', { hasText: mode });
    if (await pickMode.isVisible()) await pickMode.click(); else if (mode === '목록') continue; // 태블릿은 그래프와 표를 함께
    for (const c of await page.locator('.cats .cat').all()) { const n = await c.innerText(); await c.click(); await settle(page); await A.check(page, `${label}통계 ${mode} ${n}`); }
    await page.locator('.cats .cat').first().click();
    for (const p of periods) {
      await page.locator('.six.seg button', { hasText: new RegExp(`^${p}$`) }).click();
      await settle(page);
      await A.check(page, `${label}통계 ${mode} ${p}`);
    }
  }
  await page.locator('.six.seg button').last().click();
  await page.waitForSelector('.rangesheet .cal');
  await A.check(page, `${label}통계 기간 선택 창`);
  await page.keyboard.press('Escape');
  await page.waitForSelector('.sheet', { state: 'detached' });
  await page.locator('.filt.bb button').nth(1).click();
  await A.check(page, `${label}통계 목록 한 아기`);
  await page.locator('[data-view="stats"] .seg button', { hasText: '그래프' }).click();
  await A.check(page, `${label}통계 그래프 한 아기`);
}

async function settingsViews(page, A) {
  await goTab(page, 'settings', '[data-view="settings"] .tgrid');
  await A.check(page, '설정');
  await page.locator('[data-baby-row]', { hasText: '하준' }).click();
  await page.waitForSelector('[data-view="baby-edit"]');
  await A.check(page, '아기 수정');
  await page.getByRole('button', { name: '뒤로' }).click();
  await page.waitForSelector('[data-view="settings"] .tgrid');
  await btn(page.locator('[data-view=settings]'), '아기 추가').click();
  await page.waitForSelector('[data-view="baby-edit"]');
  await A.check(page, '아기 추가');
  await page.getByLabel('이름', { exact: true }).fill('아주아주긴아기이름열두자이상');
  await A.check(page, '아기 추가 긴 이름');
  await page.getByRole('button', { name: '뒤로' }).click();
  await page.waitForSelector('[data-view="settings"] .tgrid');
  // 가족 권한 창 + 내보내기 확인
  await page.locator('[data-row=family]').click();
  await page.waitForSelector('[data-view="family"] .gcard');
  await btn(page, '그룹 추가').click();
  await waitSheet(page, '그룹 추가');
  await A.check(page, '그룹 추가 창');
  await top(page).getByLabel('그룹 이름').fill('할머니할아버지네가족');
  await btn(top(page), '아빠').click();
  await btn(top(page), '저장').click();
  await page.waitForFunction(() => !document.querySelector('.sheet'));
  await A.check(page, '가족 그룹');
  await page.locator('[data-member]', { hasText: '아빠' }).click();
  await waitSheet(page, '아빠');
  await A.check(page, '가족 권한 창');
  await btn(top(page), '내보내기').click();
  await waitSheet(page, '아빠 내보내기');
  await A.check(page, '내보내기 확인');
  await closeAll(page);
  await page.getByRole('button', { name: '뒤로' }).click();
  await page.locator('[data-row=reminders]').click();
  await A.check(page, '할 일 알림 없음');
  await btn(page, '알림 추가').click();
  await waitSheet(page, '알림 추가');
  await A.check(page, '알림 추가 창');
  await top(page).getByLabel('내용').fill('유산균, 비타민D 두 방울, 목욕');
  await btn(top(page), '저장').click();
  await page.waitForFunction(() => !document.querySelector('.sheet'));
  await A.check(page, '할 일 알림');
  await page.getByRole('button', { name: '뒤로' }).click();
  await page.waitForSelector('[data-view="settings"] .tgrid');
  // 초대: 권한 고르기 → 링크
  await page.locator('[data-row=invite]').click();
  await waitSheet(page, '초대');
  await A.check(page, '초대 권한');
  await btn(top(page), '링크 만들기').click();
  await top(page).locator('[data-invite-link]').waitFor();
  await A.check(page, '초대 링크');
  await closeAll(page);
  await page.locator('[data-row=night]').click();
  await top(page).locator('.wheel').waitFor();
  await A.check(page, '밤잠');
  await closeAll(page);
  await page.locator('[data-row=name]').click();
  await waitSheet(page, '내 이름');
  await A.check(page, '내 이름');
  await closeAll(page);
  // 시리: 주소 만들기 전 · 후 · 새 주소 확인
  await page.locator('[data-row=siri]').click();
  await page.waitForSelector('[data-view="siri"]');
  await A.check(page, '시리');
  await btn(page, '주소 만들기').click();
  await page.locator('[data-key-row]').first().waitFor();
  await A.check(page, '시리 주소');
  await btn(page, '새 주소 만들기').click();
  await waitSheet(page, '새 주소?');
  await A.check(page, '시리 새 주소 확인');
  await closeAll(page);
  await page.getByRole('button', { name: '뒤로' }).click();
  await page.waitForSelector('[data-view="settings"] .tgrid');
}

async function loginViews(ctxOpts, srv, fam, A) {
  const { width, scheme } = ctxOpts;
  const ctx = await browser.newContext({ viewport: { width, height: 760 }, deviceScaleFactor: 1, colorScheme: scheme, serviceWorkers: 'block' });
  try {
    const page = await ctx.newPage();
    const errors = [];
    page.on('pageerror', (e) => errors.push(String(e)));
    await page.goto(srv.url + '/');
    await page.waitForSelector('[data-view="login"] .kakao');
    await A.check(page, '로그인');
    await page.getByRole('button', { name: '연결 코드 입력', exact: true }).click();
    await waitSheet(page, '연결 코드');
    await page.getByLabel('연결 코드').fill('12');
    await btn(top(page), '연결').click();
    await top(page).locator('.msg').waitFor();
    await A.check(page, '로그인 연결 코드 창');
    await closeAll(page);
    await page.evaluate(() => import('./js/shell.js').then((m) => m.showView('setup')));
    await page.getByLabel('시트 주소').waitFor();
    await A.check(page, '처음 시작 주소');
    // 가족이 아닌 사람 → 안내 글
    srv.setKakaoUser({ id: 2000, nickname: '낯선이' });
    await page.goto('about:blank');
    await page.goto(`${srv.url}/#s=${encodeURIComponent(srv.execUrl)}`);
    await page.waitForSelector('[data-view="login"] .kakao');
    await btn(page, '카카오로 시작').click();
    await page.locator('.msg').waitFor();
    await A.check(page, '로그인 안내 글');
    // 초대 링크 → 참여 확인
    const inv = await api(srv, 'invite.create', { k: fam.k, role: '보기' });
    srv.setKakaoUser({ id: 2001, nickname: '이모' });
    await page.goto('about:blank');
    await page.goto(`${srv.url}/#s=${encodeURIComponent(srv.execUrl)}&i=${inv.code}`);
    await page.waitForSelector('[data-view="login"] .kakao');
    await btn(page, '카카오로 시작').click();
    await page.locator('.login h3', { hasText: '기록에 참여' }).waitFor();
    await A.check(page, '초대 참여 확인');
    assert.deepEqual(errors, []);
  } finally { await ctx.close(); }
}

// ── 점검: 폭 × 밝기
for (const width of [320, 375]) {
  for (const scheme of ['light', 'dark']) {
    test(`점검 폭 ${width} ${scheme === 'light' ? '밝은' : '어두운'}: 모든 탭과 창`, async () => {
      const { srv, fam, dad, gma } = await bootFamily();
      const A = makeAuditor(`${width}-${scheme}`);
      const opened = [];
      try {
        const mom = await openPhone(browser, srv, { k: fam.k, width, scheme, clock: NOW });
        opened.push(mom.ctx);
        mom.page.setDefaultTimeout(10000);
        await homeViews(mom.page, A);
        await todayViews(mom.page, A);
        await statsViews(mom.page, A);
        await settingsViews(mom.page, A);
        assert.deepEqual(mom.errors, []);
        // 기록 권한(아빠)·보기 권한(할머니)
        const g = await openPhone(browser, srv, { k: gma.k, width, scheme, clock: NOW });
        opened.push(g.ctx);
        g.page.setDefaultTimeout(10000);
        await A.check(g.page, '보기 홈');
        await todayViews(g.page, A, false, '보기 ');
        await goTab(g.page, 'settings', '[data-view="settings"] .tgrid');
        await A.check(g.page, '보기 설정');
        assert.deepEqual(g.errors, []);
        await loginViews({ width, scheme }, srv, fam, A);
      } finally { for (const c of opened) await c.close().catch(() => {}); await srv.close(); }
      assert.ok(A.views.length >= 50, `검사한 화면 ${A.views.length}`);
      assert.deepEqual(fmt(A.fails), [], `${A.views.length}개 화면 검사`);
    });
  }
}

// ── 끝에서 끝까지: 엄마·아빠가 1초 차이로 같은 아기 수면
test('엄마·아빠가 같은 아기 수면을 1초 차이로 시작 → 서버에도 두 화면에도 진행 중 1개', async () => {
  const srv = await startServer();
  const fam = await setupFamily(srv);
  const babies = await seedBabies(srv, fam.k, [{ name: '하준', birth: BIRTH }, { name: '서아', sex: '여아', birth: BIRTH }]);
  const dad = await joinAs(srv, fam.k, '기록', { id: 1002, nickname: '아빠' });
  const mom = await openPhone(browser, srv, { k: fam.k });
  const pa = await openPhone(browser, srv, { k: dad.k });
  try {
    const sleepBtn = (p) => card(p.page, '하준').locator('.acts8').getByRole('button', { name: '수면', exact: true });
    const live = (p) => p.page.locator('.baby', { has: p.page.locator('.bn', { hasText: /^하준$/ }) }).locator('.now[data-item="수면"]');
    const open = async () => (await serverRecs(srv, fam.k)).filter((r) => r.item === '수면' && r.end === null);
    // 아빠 휴대폰의 '받아오기'를 붙잡아 둔다 (진짜 15초 주기가 끼어들지 못하게)
    let release;
    const gate = new Promise((r) => { release = r; });
    await pa.page.route(srv.execUrl, async (route) => {
      let a = '';
      try { a = JSON.parse(route.request().postData() || '{}').a; } catch {}
      if (a === 'pull') await gate;
      await route.continue();
    });
    await sleepBtn(mom).click();
    await live(mom).waitFor();
    await mom.page.waitForFunction(() => JSON.parse(localStorage.getItem('bl.outbox') || '[]').length === 0); // 엄마 기록이 서버에 먼저 도착
    assert.equal((await open()).length, 1, '서버에 엄마 수면');
    assert.equal(await live(pa).count(), 0, '아빠 화면은 아직 모름');
    await sleepBtn(pa).click();
    await live(pa).waitFor();
    // 서버: 진행 중 수면은 1개
    await mom.page.waitForFunction(() => JSON.parse(localStorage.getItem('bl.outbox') || '[]').length === 0);
    await pa.page.waitForFunction(() => JSON.parse(localStorage.getItem('bl.outbox') || '[]').length === 0);
    release();
    const recs = await open();
    assert.equal(recs.length, 1, JSON.stringify(recs));
    // 두 화면: 받아오기를 재촉한 뒤 하나씩만
    for (const p of [mom, pa]) await p.page.evaluate(() => document.dispatchEvent(new Event('visibilitychange')));
    for (const p of [mom, pa]) {
      await waitSaved(p.page, (rs) => rs.filter((r) => r.item === '수면' && !r.end && !r.deleted).length === 1 && rs.some((r) => r.id === recs[0].id));
      assert.equal(await live(p).count(), 1);
    }
    assert.deepEqual(mom.errors, []);
    assert.deepEqual(pa.errors, []);
  } finally { await mom.ctx.close(); await pa.ctx.close(); await srv.close(); }
});

// ── 끝에서 끝까지: 비행기 모드로 기록 5개 → 다시 연결 → 시트 5줄
test('비행기 모드에서 기록 5개 → 다시 연결하면 시트에 정확히 5줄, 오늘 목록에도 5줄', async () => {
  const srv = await startServer();
  const fam = await setupFamily(srv);
  await seedBabies(srv, fam.k, [{ name: '하준', birth: BIRTH }, { name: '서아', sex: '여아', birth: BIRTH }]);
  const p = await openPhone(browser, srv, { k: fam.k, clock: NOW });
  try {
    const { page } = p;
    const outbox = () => page.evaluate(() => JSON.parse(localStorage.getItem('bl.outbox') || '[]').length);
    await p.ctx.setOffline(true);
    const act = (name, item) => card(page, name).locator('.acts8').getByRole('button', { name: item, exact: true });
    await act('하준', '소변').click();
    await top(page).locator('[data-size="소"]').click();
    await page.clock.fastForward(MIN);
    await act('서아', '소변').click();
    await top(page).locator('[data-size="소"]').click();
    await page.clock.fastForward(MIN);
    await act('하준', '소변').click();
    await top(page).locator('[data-size="소"]').click();
    await page.clock.fastForward(MIN);
    await act('하준', '대변').click();
    await waitSheet(page, '하준 대변');
    await btn(top(page), '저장').click();
    await page.waitForFunction(() => document.querySelectorAll('.sheet:not(.closing)').length === 0);
    await page.clock.fastForward(MIN);
    await card(page, '서아').locator('.acts8').getByRole('button', { name: '특이사항', exact: true }).click();
    await waitSheet(page, '서아 특이사항');
    await top(page).locator('textarea').fill('밤에 기침');
    await btn(top(page), '저장').click();
    await page.waitForFunction(() => JSON.parse(localStorage.getItem('bl.outbox') || '[]').length >= 5);
    assert.equal((await serverRecs(srv, fam.k)).length, 0, '끊긴 동안 서버에는 없음');
    await p.ctx.setOffline(false);
    await page.evaluate(() => document.dispatchEvent(new Event('visibilitychange')));
    await page.waitForFunction(() => JSON.parse(localStorage.getItem('bl.outbox') || '[]').length === 0);
    const recs = await serverRecs(srv, fam.k);
    assert.equal(recs.length, 5, JSON.stringify(recs.map((r) => [r.item, r.babyId])));
    assert.deepEqual(recs.map((r) => r.item).sort(), ['대변', '소변', '소변', '소변', '특이사항']);
    assert.equal(new Set(recs.map((r) => r.id)).size, 5);
    // 시트(서버 사본)를 처음부터 다시 받아도 5줄, 화면 목록도 5줄
    assert.equal((await api(srv, 'pull', { k: fam.k, since: 0 })).records.filter((r) => !r.deleted).length, 5);
    await goTab(page, 'today', '[data-view="today"] .dayrow');
    await page.locator('[data-view="today"] .seg button', { hasText: '목록' }).click();
    await page.waitForSelector('.tl .it');
    assert.equal(await page.locator('.tl .it').count(), 5);
    assert.deepEqual(p.errors, []);
  } finally { await p.ctx.close(); await srv.close(); }
});

// ── 보이는 흠: 오늘 목록 카드 모서리에 밀어서 보이는 버튼의 붉은 기운이 비치지 않음
test('오늘 목록 카드 모서리에 붉은 기운 없음(밝은·어두운), 줄을 밀면 그때만 버튼이 보임', async () => {
  const srv = await startServer();
  const fam = await setupFamily(srv);
  const babies = await seedBabies(srv, fam.k, [{ name: '하준', birth: BIRTH }, { name: '서아', sex: '여아', birth: BIRTH }]);
  await seedDays(srv, fam.k, babies, { days: 2, now: NOW });
  const ctxs = [];
  try {
    for (const scheme of ['light', 'dark']) {
      // 가장자리가 기기 화소 사이에 걸리는 안드로이드 배율(2.625)에서 나타나던 흠이라 그 배율로 찍음
      const p = await openPhone(browser, srv, { k: fam.k, width: 412, scheme, clock: NOW, dsf: 2.625 });
      ctxs.push(p.ctx);
      const { page } = p;
      await goTab(page, 'today', '[data-view="today"] .dayrow');
      await page.locator('[data-view="today"] .seg button', { hasText: '목록' }).click();
      await page.waitForSelector('.tl .it');
      await settle(page);
      // 오른쪽 모서리 30x30 두 곳을 찍어 붉은 점을 셈
      const redAt = async () => {
        const r = await page.locator('.tl').evaluate((e) => { const b = e.getBoundingClientRect(); return { x: b.left + scrollX, y: b.top + scrollY, w: b.width, h: b.height }; });
        const spots = [[r.x + r.w - 30, r.y], [r.x + r.w - 30, r.y + r.h - 30]]; // 버튼은 오른쪽에 있음(왼쪽 모서리는 아기 색 줄이 있어 제외)
        let red = 0;
        for (const [x, y] of spots) {
          const png = await page.screenshot({ fullPage: true, clip: { x: Math.round(x), y: Math.round(y), width: 30, height: 30 }, scale: 'device' });
          red += await page.evaluate(async (b64) => {
            const img = new Image(); img.src = 'data:image/png;base64,' + b64; await img.decode();
            const c = document.createElement('canvas'); c.width = img.width; c.height = img.height;
            const g = c.getContext('2d'); g.drawImage(img, 0, 0);
            const d = g.getImageData(0, 0, img.width, img.height).data; let n = 0;
            for (let i = 0; i < d.length; i += 4) if (d[i] - Math.max(d[i + 1], d[i + 2]) > 4) n++;
            return n;
          }, png.toString('base64'));
        }
        return red;
      };
      assert.equal(await page.locator('.tl .bk').first().evaluate((e) => getComputedStyle(e).visibility), 'hidden', '밀지 않은 줄의 버튼은 숨김');
      assert.equal(await redAt(), 0, `${scheme} 모서리 붉은 점`);
      // 시험 도구가 진짜 붉은 점을 찾는지: 버튼을 억지로 보이게 하면 찾아야 함
      const st = await page.addStyleTag({ content: '.it .bk{visibility:visible!important;transition:none!important}' });
      if (scheme === 'dark') assert.ok(await redAt() > 0, '도구 확인: 어두운 화면에서 억지로 보이면 붉은 점이 잡혀야 함');
      await st.evaluate((e) => e.remove());
      await page.waitForFunction(() => getComputedStyle(document.querySelector('.tl .bk')).visibility === 'hidden'); // 닫히는 움직임이 끝난 뒤
      assert.equal(await redAt(), 0);
      // 밀면 버튼이 보이고(밀리는 중에도), 놓아 닫히면 다시 숨음
      const fg = page.locator('.tl .it .fg').nth(1);
      const bk = page.locator('.tl .it').nth(1).locator('.bk');
      const b = await fg.boundingBox(), y = b.y + b.height / 2;
      await page.mouse.move(b.x + b.width - 30, y); await page.mouse.down();
      await page.mouse.move(b.x + b.width - 60, y, { steps: 3 });
      assert.equal(await bk.evaluate((e) => getComputedStyle(e).visibility), 'visible', '밀리는 중');
      await page.mouse.move(b.x + 30, y, { steps: 4 }); await page.mouse.up();
      await bk.locator('.d').waitFor({ state: 'visible' });
      const w = await bk.locator('button').evaluateAll((es) => es.map((e) => Math.round(e.getBoundingClientRect().width)));
      assert.deepEqual(w, [72, 72], '버튼 폭');
      await shot(page.locator('.tl').first(), `task15-today-list-corner-${scheme}.png`, { clip: undefined }).catch(() => {});
    }
  } finally { for (const c of ctxs) await c.close().catch(() => {}); await srv.close(); }
});
