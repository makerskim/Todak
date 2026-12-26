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
  assert.match(await page.locator('[data-row=family] .v').innerText(), /^3명 참여$/);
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
  // 태블릿은 한 줄에 두 사람. 어디서나 사람마다 따로 떨어진 칸
  const t = await phone(fam.k, { width: 1180, height: 820 });
  await tab(t.page, '설정'); await t.page.locator('[data-row=family]').click();
  const boxes = (q) => q.locator('[data-fgroup="조부모"] .mcard').evaluateAll((es) => es.map((e) => e.getBoundingClientRect()).map((r) => [Math.round(r.top), Math.round(r.height), Math.round(r.left), Math.round(r.right)]));
  await t.page.locator('.mcard').nth(1).waitFor();
  const [a, b] = await boxes(t.page);
  assert.deepEqual(a.slice(0, 2), b.slice(0, 2), '두 칸 위·아래가 같은 선');
  assert.ok(b[2] - a[3] >= 8, '사이가 떨어짐');
  const [c, d] = await boxes(page);
  assert.ok(d[0] - (c[0] + c[1]) >= 8, '휴대폰은 위아래로 떨어진 칸');
  assert.deepEqual([...errors, ...g.errors, ...t.errors], []);
});

const pop = (p) => p.locator('.sheet.remind:not(.closing)');
const live = async (page, ms) => { await page.clock.runFor(ms); }; // 켜 둔 채로 시간이 흐름

test('할 일 알림: 아기별로 추가 → 시간이 되면 아기마다 할 일을 알려 줌 → [확인]뿐, 다시 안 뜸', async () => {
  const { page, errors } = await phone();
  await tab(page, '설정');
  assert.match(await page.locator('[data-row=reminders] .v').innerText(), /^꺼짐$/);
  await page.locator('[data-row=reminders]').click();
  const add = async (text, off) => {
    await btn(page, '알림 추가').click();
    await sheet(page).getByLabel('내용').fill(text);
    if (off) await btn(sheet(page), off).click(); // 이 아기는 뺌
    await btn(sheet(page), '저장').click(); // 시간은 다음 정각(10:00)
    await gone(page);
  };
  await btn(page, '알림 추가').click();
  await btn(sheet(page), '저장').click();
  assert.equal(await sheet(page).locator('.msgline').innerText(), '내용 입력');
  await page.keyboard.press('Escape'); await gone(page);
  await add('유산균, 비타민D', '서아');
  await add('목욕', '하준');
  assert.deepEqual(await page.locator('[data-reminder] .tm').allInnerTexts(), ['10:00', '10:00']);
  assert.equal(await pop(page).count(), 0, '시간 전에는 없음');
  await live(page, 2 * MIN + 6000);
  await pop(page).waitFor();
  assert.equal(await pop(page).locator('h4').innerText(), '오전 10:00');
  assert.deepEqual(await pop(page).locator('.rrow').evaluateAll((es) => es.map((e) => [...e.children].map((c) => c.textContent))), [['하준', '유산균, 비타민D'], ['서아', '목욕']]);
  assert.deepEqual(await pop(page).locator('button').allInnerTexts(), ['확인'], '버튼은 하나');
  await btn(pop(page), '확인').click();
  await page.clock.runFor(1000); await gone(page);
  await live(page, 15 * MIN);
  assert.equal(await pop(page).count(), 0, '다시 안 뜸');
  assert.deepEqual(errors, []);
});

test('할 일 알림: 꺼져 있거나 화면이 꺼진 동안 지난 것은 안 뜸, 끈 알림도 안 뜸, 글 쓰는 창이 닫히면 뜸, 수정·삭제·되돌리기', async () => {
  srv.google.setNow(NOW - 60 * MIN);
  for (const r of [{ id: 'r1', text: '철분제', time: '09:57', on: true }, { id: 'r2', text: '목욕', time: '10:01', on: false }, { id: 'r3', text: '비타민D', time: '10:05', on: true }, { id: 'r4', text: '유산균', time: '10:30', on: true }]) await api(srv, 'settings.save', { k: fam.k, settings: { reminder: { ...r, babies: babies.map((b) => b.id) } } });
  srv.google.setNow(NOW);
  const { page, errors } = await phone(); // 09:58에 켬
  await live(page, 4 * MIN);
  assert.equal(await pop(page).count(), 0, '켜기 전 09:57과 꺼 둔 10:01은 안 뜸');
  await at(page, NOW + 20 * MIN); // 휴대폰 화면이 꺼져 10:05를 지나 10:18에 다시 켬
  assert.equal(await pop(page).count(), 0, '꺼진 동안 지난 10:05는 안 뜸');
  await tab(page, '설정'); await page.locator('[data-row=reminders]').click();
  await page.locator('[data-reminder=r1] .rmo').click();
  await sheet(page).getByLabel('내용').fill('철분제, 유산균');
  await live(page, 13 * MIN); // 창을 연 채로 10:30
  assert.equal(await pop(page).count(), 0, '글 쓰는 창이 떠 있으면 기다림');
  await btn(sheet(page), '저장').click();
  await page.waitForFunction(() => !document.querySelector('.sheet:not(.remind)'));
  await page.clock.runFor(6000);
  await pop(page).waitFor();
  assert.match(await pop(page).innerText(), /오전 10:30/);
  await btn(pop(page), '확인').click(); await page.clock.runFor(1000); await gone(page);
  assert.equal(await page.locator('[data-reminder=r1] .nmw b').innerText(), '철분제, 유산균');
  await page.locator('[data-reminder=r2] .rmo').click();
  await btn(sheet(page), '삭제').click(); await gone(page);
  await page.waitForFunction(() => document.querySelectorAll('[data-reminder]').length === 3);
  await page.locator('.toast').getByRole('button', { name: '되돌리기' }).click();
  await page.locator('[data-reminder=r2].off').waitFor();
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
  assert.match(await cell('기저귀'), /^2회\s+소변 2 · 대변 1\s+평균 간격 3시간$/);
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
