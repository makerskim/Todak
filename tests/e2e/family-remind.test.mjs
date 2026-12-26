// 가족 그룹 · 할 일 알림 · 오늘 합계 표로 거르기: 사용자처럼 누르기(휴대폰과 태블릿).
import test, { before, after, beforeEach, afterEach } from 'node:test';
import assert from 'node:assert/strict';
import { chromium } from './pw.mjs';
import { startServer } from './server.mjs';
import { api, setupFamily, joinAs, seedBabies, addRecs, openPhone, noHScroll } from './helpers.mjs';

const K = (s) => Date.parse(s + ':00+09:00');
const NOW = K('2026-12-26T09:58'), MIN = 60e3;
let browser, srv, fam, babies;
const open = [];
before(async () => { browser = await chromium.launch(); });
after(async () => { await browser?.close(); });
beforeEach(async () => {
  srv = await startServer(); srv.google.setNow(NOW);
  fam = await setupFamily(srv);
  babies = await seedBabies(srv, fam.k, [{ name: '하준', birth: K('2026-11-21T10:00') }, { name: '서아', birth: K('2026-11-21T10:00') }]);
});
afterEach(async () => { while (open.length) await open.pop().close().catch(() => {}); await srv?.close(); srv = null; });

const phone = async (k = fam.k, o = {}) => { const p = await openPhone(browser, srv, { k, clock: NOW, ...o }); open.push(p.ctx); return p; };
const sheet = (page) => page.locator('.sheet:not(.closing)');
const gone = (page) => page.waitForFunction(() => !document.querySelector('.sheet'));
const btn = (loc, name) => loc.getByRole('button', { name, exact: true });
const tab = (page, t) => page.locator('.tabbar button', { hasText: t }).click();
const settings = async () => (await api(srv, 'pull', { k: fam.k, since: 0 })).settings;
const until = async (fn, msg) => { for (let i = 0; i < 80; i++) { if (await fn()) return; await new Promise((r) => setTimeout(r, 100)); } assert.fail(msg || '기다림 끝'); };
const at = async (page, ms) => { srv.google.setNow(ms); await page.clock.setSystemTime(ms); await page.clock.runFor(6000); };

test('가족: 그룹 만들기 → 사람 옮기기 → 이름 수정 → 삭제·되돌리기, 새 사람은 그룹 없음', async () => {
  const gma = await joinAs(srv, fam.k, '기록', { id: 1003, nickname: '할머니' });
  await joinAs(srv, fam.k, '보기', { id: 1004, nickname: '이모' });
  const { page, errors } = await phone();
  await tab(page, '설정');
  assert.match(await page.locator('[data-row=family] .v').innerText(), /3명$/);
  await page.locator('[data-row=family]').click();
  const cards = () => page.locator('.gcard').evaluateAll((es) => es.map((e) => [e.dataset.fgroup, [...e.querySelectorAll('[data-member] .nm')].map((x) => x.textContent)]));
  assert.deepEqual(await cards(), [['가족', ['엄마', '할머니', '이모']]]);
  await btn(page, '그룹 추가').click();
  await btn(sheet(page), '저장').click();
  assert.equal(await sheet(page).locator('.msgline').innerText(), '이름 입력');
  await sheet(page).getByLabel('그룹 이름').fill('조부모');
  await btn(sheet(page), '할머니').click();
  await btn(sheet(page), '저장').click();
  await gone(page);
  assert.deepEqual(await cards(), [['조부모', ['할머니']], ['그룹 없음', ['엄마', '이모']]]);
  await btn(page, '그룹 추가').click();
  await sheet(page).getByLabel('그룹 이름').fill('조부모');
  await btn(sheet(page), '저장').click();
  assert.equal(await sheet(page).locator('.msgline').innerText(), '이미 있는 이름');
  await sheet(page).getByLabel('그룹 이름').fill('부모');
  await btn(sheet(page), '엄마').click();
  await btn(sheet(page), '저장').click();
  await gone(page);
  // 사람 창에서 그룹과 권한을 함께
  await page.locator('[data-member]', { hasText: '이모' }).click();
  await btn(sheet(page), '조부모').click();
  await btn(sheet(page), '기록').click();
  await btn(sheet(page), '확인').click();
  await gone(page);
  assert.deepEqual(await cards(), [['조부모', ['할머니', '이모']], ['부모', ['엄마']]]);
  assert.equal(await page.locator('[data-member]', { hasText: '이모' }).locator('.v').innerText(), '기록');
  // 내 줄: 그룹만(권한·내보내기 없음)
  await page.locator('[data-member]', { hasText: '엄마' }).click();
  assert.equal(await sheet(page).locator('.seg').count(), 0);
  assert.equal(await btn(sheet(page), '내보내기').count(), 0);
  await page.keyboard.press('Escape'); await gone(page);
  // 그룹 삭제: 사람은 그대로, 되돌리기
  await btn(page, '조부모 그룹 수정').click();
  await btn(sheet(page), '삭제').click();
  await page.waitForFunction(() => document.querySelectorAll('.gcard').length === 2 && document.querySelector('[data-fgroup="그룹 없음"]'));
  assert.equal((await api(srv, 'pull', { k: fam.k, since: 0 })).family.length, 3);
  await page.locator('.toast').getByRole('button', { name: '되돌리기' }).click();
  await page.locator('[data-fgroup="조부모"] [data-member]').nth(1).waitFor();
  await noHScroll(page);
  // 기록 권한은 보기만
  const g = await phone(gma.k);
  await tab(g.page, '설정'); await g.page.locator('[data-row=family]').click();
  await g.page.locator('[data-fgroup="조부모"]').waitFor();
  assert.equal(await g.page.locator('.gcard button, .fact').count(), 0);
  // 넓은 태블릿은 두 칸
  const t = await phone(fam.k, { width: 1180, height: 820 });
  await tab(t.page, '설정'); await t.page.locator('[data-row=family]').click();
  await t.page.locator('.fcol').nth(1).waitFor();
  const [a, b] = await t.page.locator('.fcol').evaluateAll((es) => es.map((e) => e.getBoundingClientRect()).map((r) => [Math.round(r.top), Math.round(r.bottom), Math.round(r.width)]));
  assert.deepEqual(a, b, '두 칸 위·아래가 같은 선');
  assert.deepEqual([...errors, ...g.errors, ...t.errors], []);
});

test('할 일 알림: 추가 → 시간이 되면 팝업 → 아기마다 체크 → 10분 뒤 → 모두 완료, 다른 휴대폰도 함께', async () => {
  const a = await phone(), b = await phone(fam.k, { width: 1180, height: 820 });
  const { page } = a;
  await tab(page, '설정');
  assert.match(await page.locator('[data-row=reminders] .v').innerText(), /없음/);
  await page.locator('[data-row=reminders]').click();
  await btn(page, '알림 추가').click();
  await btn(sheet(page), '저장').click();
  assert.equal(await sheet(page).locator('.msgline').innerText(), '내용 입력');
  await sheet(page).getByLabel('내용').fill('유산균, 비타민D');
  await btn(sheet(page), '저장').click(); // 시간은 다음 정각(10:00)
  await gone(page);
  const row = page.locator('[data-reminder]');
  assert.equal(await row.locator('.tm').innerText(), '10:00');
  assert.equal(await row.locator('b').innerText(), '유산균, 비타민D');
  const id = await row.getAttribute('data-reminder');
  const pop = (p) => p.locator('.sheet.remind:not(.closing)');
  assert.equal(await pop(page).count(), 0, '시간 전에는 없음');
  await b.page.evaluate(async () => { await (await import('/js/sync.js')).pull(); });
  await at(page, NOW + 2 * MIN); await at(b.page, NOW + 2 * MIN);
  await pop(page).waitFor(); await pop(b.page).waitFor();
  assert.equal(await pop(page).locator('h4').innerText(), '오전 10:00');
  assert.equal(await pop(page).locator('.rck').count(), 4);
  await pop(page).getByRole('checkbox', { name: '하준 유산균' }).click();
  assert.equal(await pop(page).getByRole('checkbox', { name: '하준 유산균' }).getAttribute('aria-checked'), 'true');
  await until(async () => (await settings()).reminderDone['2026-12-26']?.[id]?.length === 1, '서버에 체크');
  // 다른 기기에도 그 체크가 보임
  await b.page.evaluate(async () => { await (await import('/js/sync.js')).pull(); });
  await b.page.waitForFunction(() => document.querySelectorAll('.rck.on').length === 1);
  // 10분 뒤: 닫히고, 9분에는 없고, 10분에 다시
  await btn(pop(page), '10분 뒤').click(); await gone(page);
  await at(page, NOW + 10 * MIN);
  assert.equal(await pop(page).count(), 0);
  await at(page, NOW + 13 * MIN);
  await pop(page).waitFor();
  assert.equal(await pop(page).locator('.rck.on').count(), 1, '체크는 그대로');
  await btn(pop(page), '모두 완료').click(); await gone(page);
  await until(async () => (await settings()).reminderDone['2026-12-26'][id].length === 4, '모두 완료');
  // 다른 기기의 팝업은 저절로 닫힘
  await b.page.evaluate(async () => { await (await import('/js/sync.js')).pull(); });
  await gone(b.page);
  await at(page, NOW + 60 * MIN);
  assert.equal(await pop(page).count(), 0, '다 한 뒤에는 안 뜸');
  await at(page, NOW + 24 * 60 * MIN + 3 * MIN);
  await pop(page).waitFor();
  assert.equal(await pop(page).locator('.rck.on').count(), 0, '다음 날은 새로');
  assert.deepEqual([...a.errors, ...b.errors], []);
});

test('할 일 알림: 끄면 안 뜸, 수정, 삭제·되돌리기, 인터넷 없이 체크해도 나중에 보냄', async () => {
  srv.google.setNow(NOW - 60 * MIN);
  for (const r of [{ id: 'r1', text: '철분제', time: '10:00', babies: [babies[0].id], on: true }, { id: 'r2', text: '목욕', time: '10:01', babies: babies.map((b) => b.id), on: true }]) await api(srv, 'settings.save', { k: fam.k, settings: { reminder: r } });
  srv.google.setNow(NOW);
  const { page, ctx, errors } = await phone();
  await tab(page, '설정'); await page.locator('[data-row=reminders]').click();
  await page.locator('[data-reminder=r2] .sw2').click();
  await page.locator('[data-reminder=r2].off').waitFor();
  await page.locator('[data-reminder=r1] .rmo').click();
  await sheet(page).getByLabel('내용').fill('철분제, 유산균');
  await btn(sheet(page), '저장').click(); await gone(page);
  assert.equal(await page.locator('[data-reminder=r1] b').innerText(), '철분제, 유산균');
  await page.locator('[data-reminder=r2] .rmo').click();
  await btn(sheet(page), '삭제').click(); await gone(page);
  await page.waitForFunction(() => document.querySelectorAll('[data-reminder]').length === 1);
  await page.locator('.toast').getByRole('button', { name: '되돌리기' }).click();
  await page.locator('[data-reminder=r2].off').waitFor();
  await ctx.setOffline(true);
  await at(page, NOW + 4 * MIN);
  const pop = page.locator('.sheet.remind:not(.closing)');
  await pop.waitFor();
  assert.equal(await pop.locator('.rck').count(), 2, '철분제·유산균 × 하준');
  await btn(pop, '모두 완료').click(); await gone(page);
  await page.clock.runFor(12000);
  assert.equal(await pop.count(), 0, '꺼 둔 목욕은 안 뜸');
  assert.equal((await settings()).reminderDone['2026-12-26'], undefined);
  await ctx.setOffline(false);
  await page.clock.runFor(65000);
  await until(async () => (await settings()).reminderDone['2026-12-26']?.r1?.length === 2, '연결되면 보냄');
  assert.deepEqual(errors, []);
});

test('오늘 합계 표: 아기마다 전체와 1회 평균, 누르면 목록이 그 항목만(태블릿은 옆에, 휴대폰은 목록으로), 다시 누르면 전체', async () => {
  const [a, b] = babies, r = (x, item, s, e, more = {}) => ({ babyId: x.id, item, start: K('2026-12-26T' + s), end: e ? K('2026-12-26T' + e) : null, ...more });
  await addRecs(srv, fam.k, [r(a, '분유', '02:00', '02:20', { ml: 80 }), r(a, '유축수유', '05:00', '05:20', { ml: 60 }), r(b, '분유', '03:00', '03:20', { ml: 50 }),
    r(a, '수면', '02:30', '04:30'), r(a, '수면', '05:30', '06:30'), r(a, '소변', '04:40'), r(a, '대변', '04:45'), r(a, '소변', '07:40'), r(b, '체온', '08:00', null, { value: 36.7 })]);
  const t = await phone(fam.k, { width: 1180, height: 820 }), p = t.page;
  await tab(p, '오늘');
  const cell = (name) => p.locator(`[data-sum="${name}"] .cell`).first().innerText();
  assert.match(await cell('수유'), /^140ml\s+1회 평균 70ml$/);
  assert.match(await cell('수면'), /^3시간\s+1회 평균 1시간 30분$/);
  assert.match(await cell('기저귀'), /^2회\s+평균 간격 3시간\s+소변 2 · 대변 1$/);
  const items = (pg) => pg.locator('.tl .it .in').allInnerTexts();
  assert.equal((await items(p)).length, 9);
  await p.locator('[data-sum="수유"]').click();
  assert.deepEqual((await items(p)).sort(), ['분유', '분유', '유축수유']);
  assert.equal(await p.locator('[data-sum="수유"]').getAttribute('aria-pressed'), 'true');
  await p.locator('[data-sum="기저귀"]').click();
  assert.deepEqual((await items(p)).sort(), ['대변', '소변', '소변']);
  assert.equal((await p.locator('.gapt .gr').nth(1).innerText()).split(/\s+/)[1], '2회', '함께 간 소변·대변은 한 번');
  await p.locator('[data-sum="기저귀"]').click();
  assert.equal((await items(p)).length, 9);
  // 흰 칸의 가장자리: 시계와 목록의 위, 합계와 목록의 아래가 같은 선
  const edge = await p.evaluate(() => { const q = (s) => document.querySelector(s).getBoundingClientRect(); return [q('.dialcard').top - q('.lcard').top, q('.sum').bottom - q('.lcard').bottom, q('.dialcard').left - q('.sum').left, q('.dialcard').right - q('.sum').right].map(Math.round); });
  assert.deepEqual(edge, [0, 0, 0, 0]);
  const m = await phone();
  await tab(m.page, '오늘');
  await m.page.locator('[data-sum="수면"]').click();
  assert.equal(await m.page.locator('.seg .sel').innerText(), '목록');
  assert.deepEqual(await items(m.page), ['수면', '수면']);
  assert.deepEqual([...t.errors, ...m.errors], []);
});
