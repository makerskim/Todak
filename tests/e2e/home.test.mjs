// 홈: 사용자처럼 누르기 (폭 375, 320 확인). 시계는 page.clock으로 12월 20일 03:12(한국)부터 흐름.
import test, { before, after, beforeEach, afterEach } from 'node:test';
import assert from 'node:assert/strict';
import { mkdirSync } from 'node:fs';
import { chromium } from './pw.mjs';
import { startServer } from './server.mjs';
import { setupFamily, joinAs, seedBabies, addRecs, serverRecs, openPhone, noHScroll } from './helpers.mjs';
import { settle } from './audit-lib.mjs';

const SHOTS = '/tmp/claude-0/s/454356523940/scratchpad/';
mkdirSync(SHOTS, { recursive: true });
const MIN = 60e3, H = 60 * MIN;
const T0 = Date.UTC(2026, 11, 19, 18, 12); // 2026-12-20 03:12 한국
const K = (s) => Date.parse(s + '+09:00');
const BIRTH = Date.UTC(2026, 10, 1, 15); // 11월 2일 0시 한국

let browser, srv, fam, babies;
const open = [];
before(async () => { browser = await chromium.launch(); });
after(async () => { await browser?.close(); });
beforeEach(async () => {
  srv = await startServer();
  fam = await setupFamily(srv);
  babies = await seedBabies(srv, fam.k, [{ name: '하준', birth: BIRTH }, { name: '서아', sex: '여아', birth: BIRTH }]);
});
afterEach(async () => { while (open.length) await open.pop().close().catch(() => {}); await srv?.close(); });

async function phone(opts = {}) {
  const p = await openPhone(browser, srv, { k: fam.k, clock: T0, ...opts });
  open.push(p.ctx);
  return p;
}
const card = (page, name) => page.locator('.baby', { has: page.locator('.bn', { hasText: new RegExp(`^${name}$`) }) });
const act = (page, name, item) => card(page, name).locator('.acts5').getByRole('button', { name: item, exact: true });
const live = (page, name, item) => card(page, name).locator(`.now[data-item="${item}"]`);
const sheet = (page) => page.locator('.sheet:not(.closing)');
const toast = (page) => page.locator('.toast:not(.hide)');
const pill = (loc, name) => loc.getByRole('button', { name, exact: true });
async function toastIs(page, title, sub) {
  await toast(page).locator('.t').filter({ hasText: title }).waitFor();
  const t = await toast(page).locator('.t').evaluate((e) => ({ title: e.firstChild.textContent, sub: e.querySelector('small')?.textContent ?? null }));
  assert.equal(t.title, title);
  if (sub !== undefined) (sub instanceof RegExp ? assert.match(t.sub, sub) : assert.equal(t.sub, sub));
}
async function until(fn, ms = 8000) {
  const t = Date.now();
  let last;
  while (Date.now() - t < ms) { last = await fn(); if (last) return last; await new Promise((r) => setTimeout(r, 150)); }
  assert.fail('기다려도 안 됨: ' + JSON.stringify(last));
}
const recsOf = async (item, babyId) => (await serverRecs(srv, fam.k)).filter((r) => r.item === item && (!babyId || r.babyId === babyId));
const RANGE = /^\d\d:\d\d – \d\d:\d\d · (\d+시간( \d+분)?|\d+분)$/;
// 바퀴를 by칸 돌리고, 스크롤 이벤트가 처리되어 그 칸이 골라진 상태가 될 때까지 기다림(잠 자기 없이 상태로)
async function wheelMove(page, col, by) {
  await settle(page); // 창이 올라오는 움직임이 끝난 뒤(도는 중에는 버튼이 화면 밖에 있음)
  const c = sheet(page).locator(`.wheel .col.${col}`);
  const to = await c.evaluate((el, n) => {
    const i = Math.max(0, Math.min(el.querySelectorAll('.w8').length - 1, Math.round(el.scrollTop / 40) + n));
    el.scrollTop = i * 40;
    return i;
  }, by);
  await page.waitForFunction(([cls, i]) => {
    const s = [...document.querySelectorAll('.sheet:not(.closing)')].pop();
    const el = s && s.querySelector(`.wheel .col.${cls}`);
    return !!el && Math.round(el.scrollTop / 40) === i && el.querySelectorAll('.w8')[i].classList.contains('on');
  }, [col, to]);
}

test('수면: 누르면 0.1초 안에 아기 색과 진행 중 칸, 다시 누르면 저장, [취소]는 누르기 전으로', async () => {
  const { page, errors } = await phone();
  const fast = await page.evaluate(() => new Promise((res) => {
    const b = [...document.querySelectorAll('.baby')][0];
    [...b.querySelectorAll('.acts5 .a')].find((x) => x.textContent.trim() === '수면').click();
    setTimeout(() => {
      const c = [...document.querySelectorAll('.baby')][0];
      const a = [...c.querySelectorAll('.acts5 .a')].find((x) => x.textContent.trim() === '수면');
      res({ on: a.classList.contains('on'), row: !!c.querySelector('.now[data-item="수면"]'), bg: getComputedStyle(a.querySelector('.ab')).backgroundColor });
    }, 100);
  }));
  assert.deepEqual(fast, { on: true, row: true, bg: 'rgb(51, 102, 230)' });
  await toastIs(page, '하준 수면 시작', '03:12');
  assert.equal(await live(page, '하준', '수면').locator('.since').innerText(), '03:12 시작');
  assert.equal(await card(page, '하준').evaluate((e) => e.classList.contains('live')), true);
  // 시작 알림의 [취소] → 기록이 사라짐(서버 delete)
  await until(async () => (await recsOf('수면')).length === 1);
  await pill(toast(page), '취소').click();
  await toastIs(page, '하준 수면 취소');
  assert.equal(await live(page, '하준', '수면').count(), 0);
  await until(async () => (await recsOf('수면')).length === 0);
  // 다시 시작 → 다시 누름 → 저장 알림 [수정][취소]
  await act(page, '하준', '수면').click();
  await page.clock.fastForward(5 * MIN);
  await act(page, '하준', '수면').click();
  await toastIs(page, '하준 수면 저장', '03:12 – 03:17 · 5분');
  assert.deepEqual(await toast(page).locator('.tb button').allInnerTexts(), ['수정', '취소']);
  assert.equal(await card(page, '하준').locator('.now.idle .val').innerText(), '수면03:12 – 03:17 · 5분');
  await until(async () => (await recsOf('수면')).some((r) => r.end !== null));
  // 저장 알림의 [취소] → 다시 진행 중(누르기 전 상태)
  await pill(toast(page), '취소').click();
  await live(page, '하준', '수면').waitFor();
  await until(async () => { const r = await recsOf('수면'); return r.length === 1 && r[0].end === null; });
  assert.deepEqual(errors, []);
});

test('분유: 바로 시작, [종료] → 양 창(처음 120, 3칸 내리면 90) → 저장, 서아도 90ml, 배경 눌러 닫으면 다시 진행 중', async () => {
  const { page, errors } = await phone();
  await act(page, '하준', '분유').click();
  await toastIs(page, '하준 분유 시작');
  await page.clock.fastForward(15 * MIN);
  await pill(live(page, '하준', '분유'), '종료').click();
  const sh = sheet(page);
  assert.equal(await sh.locator('.shh h4').innerText(), '하준 분유');
  assert.equal(await sh.locator('.shh small').innerText(), '03:12 – 03:27 · 15분');
  await until(async () => (await sh.locator('.mv').innerText()) === '120');
  await sh.locator('.ruler .rs').evaluate((e) => { e.scrollTop += 36; });
  await until(async () => (await sh.locator('.mv').innerText()) === '90');
  await pill(sh, '저장').click();
  await toastIs(page, '하준 분유 90ml 저장', '03:12 – 03:27 · 15분');
  assert.deepEqual(await toast(page).locator('.tb button').allInnerTexts(), ['서아도 90ml', '취소']);
  await pill(toast(page), '서아도 90ml').click();
  await toastIs(page, '서아 분유 90ml 저장', '03:12 – 03:27 · 15분');
  const feeds = await until(async () => { const r = await recsOf('분유'); return r.length === 2 && r.every((x) => x.end) && r; });
  const [a, b] = [feeds.find((r) => r.babyId === babies[0].id), feeds.find((r) => r.babyId === babies[1].id)];
  assert.deepEqual([a.start, a.end, a.ml], [b.start, b.end, b.ml]);
  assert.equal(a.ml, 90);
  assert.equal(await card(page, '서아').locator('.now.idle .val').innerText(), '분유 90ml03:12 – 03:27 · 15분');
  // 다음 분유: 처음 값은 지난번 양, 배경을 눌러 닫으면 저장 없이 다시 진행 중
  await act(page, '하준', '분유').click();
  await page.clock.fastForward(2 * MIN);
  await act(page, '하준', '분유').click();
  await until(async () => (await sheet(page).locator('.mv').innerText()) === '90');
  assert.equal(await live(page, '하준', '분유').count(), 0, '창이 떠 있는 동안은 종료된 모습');
  await page.mouse.click(180, 20);
  await live(page, '하준', '분유').waitFor();
  assert.equal(await act(page, '하준', '분유').evaluate((e) => e.classList.contains('on')), true);
  await page.waitForTimeout(400);
  const open2 = (await recsOf('분유', babies[0].id)).filter((r) => r.end === null);
  assert.equal(open2.length, 1);
  assert.deepEqual(errors, []);
});

test('서아 모유 중 수면 → 모유 종료 + 수면 시작, [취소]는 모유를 다시 진행 중으로', async () => {
  await addRecs(srv, fam.k, [{ babyId: babies[1].id, item: '모유', start: T0 - 12 * MIN }]);
  const { page, errors } = await phone();
  await live(page, '서아', '모유').waitFor();
  assert.equal(await live(page, '서아', '모유').locator('.since').innerText(), '03:00 시작');
  await act(page, '서아', '수면').click();
  await toastIs(page, '서아 수면 시작', '03:12 · 모유 종료');
  assert.equal(await live(page, '서아', '모유').count(), 0);
  await live(page, '서아', '수면').waitFor();
  await until(async () => (await recsOf('모유'))[0].end !== null && (await recsOf('수면')).length === 1);
  await pill(toast(page), '취소').click();
  await toastIs(page, '서아 수면 취소');
  await live(page, '서아', '모유').waitFor();
  assert.equal(await live(page, '서아', '수면').count(), 0);
  assert.equal(await act(page, '서아', '모유').evaluate((e) => e.classList.contains('on')), true);
  await until(async () => (await recsOf('모유'))[0].end === null && (await recsOf('수면')).length === 0);
  assert.deepEqual(errors, []);
});

test('소변은 바로 저장, 대변은 저장 후 색·묽기 창([건너뛰기] 가능)', async () => {
  const { page, errors } = await phone();
  await act(page, '하준', '소변').click();
  await toastIs(page, '하준 소변 저장', '03:12');
  assert.equal(await card(page, '하준').locator('.now.idle .val').innerText(), '소변03:12');
  await until(async () => (await recsOf('소변')).length === 1);
  await act(page, '하준', '대변').click();
  const sh = sheet(page);
  assert.equal(await sh.locator('.shh h4').innerText(), '하준 대변');
  assert.deepEqual(await sh.locator('.chips').first().locator('button').allInnerTexts(), ['노랑', '초록', '갈색', '검정', '빨강']);
  assert.deepEqual(await sh.locator('.chips').nth(1).locator('button').allInnerTexts(), ['묽음', '보통', '단단']);
  await until(async () => (await recsOf('대변')).length === 1); // 창이 뜨기 전에 이미 저장
  await sh.getByRole('button', { name: '초록' }).click();
  await sh.getByRole('button', { name: '묽음' }).click();
  await pill(sh, '저장').click();
  await toastIs(page, '하준 대변 저장', '03:12 · 초록 · 묽음');
  await until(async () => (await recsOf('대변'))[0].poo === '초록/묽음');
  assert.equal(await card(page, '하준').locator('.now.idle .val').innerText(), '대변 초록 · 묽음03:12');
  await act(page, '서아', '대변').click();
  await pill(sheet(page), '건너뛰기').click();
  await toastIs(page, '서아 대변 저장', '03:12');
  assert.deepEqual(errors, []);
});

test('더보기: 유축수유·유축·약·키몸무게·메모 저장, 지난 기록 추가는 연결될 때만', async () => {
  const { page, errors } = await phone();
  const more = () => card(page, '하준').getByRole('button', { name: '더보기', exact: true }).click();
  await more();
  let sh = sheet(page);
  assert.equal(await sh.locator('.shh h4').innerText(), '하준 더보기');
  assert.deepEqual(await sh.locator('.fields .f').allInnerTexts(), ['유축수유', '유축', '약', '키몸무게', '메모', '지난 기록 추가']);
  await pill(sh, '유축수유').click();
  sh = sheet(page);
  await until(async () => (await sh.locator('.mv').innerText()) === '120');
  await sh.locator('.ruler .rs').evaluate((e) => { e.scrollTop -= 24; });
  await until(async () => (await sh.locator('.mv').innerText()) === '140');
  await pill(sh, '저장').click();
  await toastIs(page, '하준 유축수유 140ml 저장', '03:12');
  await more(); await pill(sheet(page), '유축').click();
  await until(async () => (await sheet(page).locator('.mv').innerText()) === '120');
  await pill(sheet(page), '저장').click();
  await toastIs(page, '유축 120ml 저장', '03:12');
  await more(); await pill(sheet(page), '약').click();
  await sheet(page).getByLabel('약 이름').fill('해열제');
  await pill(sheet(page), '저장').click();
  await toastIs(page, '하준 약 저장', '03:12 · 해열제');
  await more(); await pill(sheet(page), '키몸무게').click();
  await sheet(page).getByLabel('몸무게').fill('4.2');
  await sheet(page).getByLabel('키').fill('52');
  await pill(sheet(page), '저장').click();
  await toastIs(page, '하준 키몸무게 저장', '03:12 · 4.2kg · 52cm');
  await more(); await pill(sheet(page), '메모').click();
  await sheet(page).locator('textarea').fill('목욕');
  await pill(sheet(page), '저장').click();
  await toastIs(page, '하준 메모 저장', '03:12 · 목욕');
  const all = await until(async () => { const r = await serverRecs(srv, fam.k); return r.length === 5 && r; });
  const by = (item) => all.find((r) => r.item === item);
  assert.equal(by('유축수유').ml, 140);
  assert.equal(by('유축').ml, 120);
  assert.equal(by('약').memo, '해열제');
  assert.deepEqual([Number(by('키몸무게').value), by('키몸무게').memo], [4.2, '키 52cm']);
  assert.equal(by('메모').memo, '목욕');
  assert.ok(all.every((r) => r.babyId === babies[0].id && r.end === null));
  // 지난 기록 추가: Task 12가 setMoreExtras로 연결
  await page.evaluate(async () => {
    const m = await import('./js/screens/home.js');
    m.setMoreExtras((baby) => [{ label: '지난 기록 추가', run: () => { window.__extra = baby.name; } }]);
  });
  await more();
  await pill(sheet(page), '지난 기록 추가').click();
  await until(async () => (await page.evaluate(() => window.__extra)) === '하준');
  assert.deepEqual(errors, []);
});

test('진행 중이 없으면 최근 기록 + 마지막 수유 n 전(1분마다 갱신)', async () => {
  await addRecs(srv, fam.k, [
    { babyId: babies[0].id, item: '분유', start: T0 - 150 * MIN, end: T0 - 130 * MIN, ml: 120 },
    { babyId: babies[0].id, item: '소변', start: T0 - 30 * MIN },
    { babyId: babies[1].id, item: '모유', start: T0 - 40 * MIN, end: T0 - 25 * MIN },
  ]);
  const { page, errors } = await phone();
  const idle = card(page, '하준').locator('.now.idle');
  await idle.locator('.lf').waitFor();
  assert.equal(await idle.locator('.lab').innerText(), '최근 기록');
  assert.equal(await idle.locator('.val').innerText(), '소변02:42');
  assert.equal(await idle.locator('.lf').innerText(), '마지막 수유 2시간 10분 전');
  // 최근 기록이 수유면 따로 적지 않음
  assert.equal(await card(page, '서아').locator('.now.idle .lf').count(), 0);
  assert.equal(await card(page, '서아').locator('.now.idle .val').innerText(), '모유02:32 – 02:47 · 15분');
  await page.clock.runFor(61e3);
  assert.equal(await idle.locator('.lf').innerText(), '마지막 수유 2시간 11분 전');
  assert.deepEqual(errors, []);
});

test('특이사항: 줄에 최근 것, 글 쓰는 창(비면 저장 꺼짐), [취소], 모아보기는 그 아기 것만 날짜별, [공유]', async () => {
  await addRecs(srv, fam.k, [
    { babyId: babies[0].id, item: '특이사항', start: K('2026-12-18T14:05'), memo: '분유 먹고 조금 게움' },
    { babyId: babies[0].id, item: '특이사항', start: K('2026-12-19T21:40'), memo: '열 37.8도. 1시간 뒤 37.2도' },
    { babyId: babies[1].id, item: '특이사항', start: K('2026-12-17T10:20'), memo: '양 볼에 붉은 점' },
  ]);
  const { page, errors } = await phone({ init: () => { navigator.share = async (d) => { window.__shared = d.text; }; } });
  const row = card(page, '하준').locator('[data-memo]');
  await until(async () => (await row.locator('.ml2').innerText()) === '어제 21:40 · 열 37.8도. 1시간 뒤 37.2도');
  assert.equal(await card(page, '서아').locator('[data-memo] .ml2').innerText(), '17일 10:20 · 양 볼에 붉은 점');
  await row.click();
  let sh = sheet(page);
  assert.equal(await sh.locator('.shh h4').innerText(), '하준 특이사항');
  assert.equal(await sh.locator('.shh small').innerText(), '12월 20일 03:12');
  const ta = sh.locator('textarea');
  assert.equal(await ta.getAttribute('rows'), '5');
  assert.equal(await ta.getAttribute('placeholder'), '예: 밤에 기침 3번, 열 37.5도');
  assert.equal(await sh.locator('.chip').count(), 0, '고르는 버튼 없음');
  const save = pill(sh, '저장');
  assert.equal(await save.evaluate((e) => e.classList.contains('off')), true);
  await ta.fill('   ');
  assert.equal(await save.evaluate((e) => e.classList.contains('off')), true);
  await ta.fill('밤에 기침 3번');
  assert.equal(await save.evaluate((e) => e.classList.contains('off')), false);
  await save.click();
  await toastIs(page, '하준 특이사항 저장', '03:12 · 밤에 기침 3번');
  assert.equal(await row.locator('.ml2').innerText(), '오늘 03:12 · 밤에 기침 3번');
  await until(async () => (await recsOf('특이사항')).length === 4);
  await pill(toast(page), '취소').click();
  await toastIs(page, '하준 특이사항 취소');
  assert.equal(await row.locator('.ml2').innerText(), '어제 21:40 · 열 37.8도. 1시간 뒤 37.2도');
  await until(async () => (await recsOf('특이사항')).length === 3);
  // 모아보기
  await row.click();
  await pill(sheet(page), '모아보기').click();
  sh = sheet(page);
  await sh.locator('.nlist').waitFor();
  assert.equal(await sh.locator('.shh h4').innerText(), '하준 특이사항 모아보기');
  assert.equal(await sh.locator('.shh small').innerText(), '2건 · 최근 순');
  assert.deepEqual(await sh.locator('.nd').allInnerTexts(), ['12월 19일', '12월 18일']);
  assert.deepEqual(await sh.locator('.ni p').allInnerTexts(), ['열 37.8도. 1시간 뒤 37.2도', '분유 먹고 조금 게움']);
  await pill(sh, '공유').click();
  assert.equal(await page.evaluate(() => window.__shared), '하준 특이사항\n12월 19일 21:40 열 37.8도. 1시간 뒤 37.2도\n12월 18일 14:05 분유 먹고 조금 게움');
  await toastIs(page, '하준 특이사항 공유', '2건');
  await pill(sh, '추가').click();
  await sheet(page).locator('textarea').waitFor();
  assert.deepEqual(errors, []);
});

test('특이사항 [공유]: share가 없으면 복사', async () => {
  await addRecs(srv, fam.k, [{ babyId: babies[1].id, item: '특이사항', start: K('2026-12-17T10:20'), memo: '양 볼에 붉은 점' }]);
  const { page, ctx } = await phone({ init: () => { delete Navigator.prototype.share; } });
  await ctx.grantPermissions(['clipboard-read', 'clipboard-write'], { origin: srv.url });
  await card(page, '서아').locator('[data-memo]').click();
  await pill(sheet(page), '모아보기').click();
  await pill(sheet(page), '공유').click();
  await toastIs(page, '서아 특이사항 공유', '1건');
  assert.equal(await page.evaluate(() => navigator.clipboard.readText()), '서아 특이사항\n12월 17일 10:20 양 볼에 붉은 점');
});

test('[수정] 시간 바퀴: 10분 앞으로 → 02:22 시작, 지금보다 늦으면 빨간 글씨와 저장 꺼짐, 종료 수정은 시작보다 이르면 꺼짐', async () => {
  await addRecs(srv, fam.k, [{ babyId: babies[0].id, item: '수면', start: K('2026-12-20T02:32') }]);
  const { page, errors } = await phone();
  const row = live(page, '하준', '수면');
  await row.waitFor();
  assert.equal(await row.locator('.since').innerText(), '02:32 시작');
  assert.match(await row.locator('.val').innerText(), /^40:\d\d$/);
  await pill(row, '수정').click();
  let sh = sheet(page);
  assert.equal(await sh.locator('.shh h4').innerText(), '하준 수면 시작');
  await until(async () => (await sh.locator('.tv').innerText()) === '02:32');
  assert.equal(await sh.locator('.dlt').innerText(), '수면 40분');
  // 지금(03:12)보다 늦게: 04:32
  await wheelMove(page, 'h', 2);
  assert.equal(await sh.locator('.tv').innerText(), '04:32');
  assert.equal(await sh.locator('.dv').innerText(), '지금보다 늦음');
  assert.equal(await sh.locator('.dlt').evaluate((e) => e.classList.contains('bad') && getComputedStyle(e).color), 'rgb(217, 48, 54)');
  assert.equal(await pill(sh, '저장').evaluate((e) => e.classList.contains('off')), true);
  await pill(sh, '저장').click({ force: true });
  assert.equal(await sh.count(), 1, '꺼진 저장은 눌리지 않음');
  await wheelMove(page, 'h', -2);
  await wheelMove(page, 'm', -10);
  assert.equal(await sh.locator('.tv').innerText(), '02:22');
  assert.equal(await sh.locator('.dv').innerText(), '50분');
  await pill(sh, '저장').click();
  await toastIs(page, '하준 수면 02:22 시작');
  assert.equal(await row.locator('.since').innerText(), '02:22 시작');
  await until(async () => (await recsOf('수면'))[0].start === K('2026-12-20T02:22'));
  // 종료 → 알림 [수정] → 종료 바퀴. 시작보다 이르면 "시작보다 이름"
  await pill(row, '종료').click();
  await toastIs(page, '하준 수면 저장', '02:22 – 03:12 · 50분');
  await pill(toast(page), '수정').click();
  sh = sheet(page);
  assert.equal(await sh.locator('.shh h4').innerText(), '하준 수면 종료');
  await until(async () => (await sh.locator('.tv').innerText()) === '03:12');
  await wheelMove(page, 'h', -1);
  assert.equal(await sh.locator('.dv').innerText(), '시작보다 이름');
  assert.equal(await pill(sh, '저장').evaluate((e) => e.classList.contains('off')), true);
  await wheelMove(page, 'h', 1);
  await wheelMove(page, 'm', 8);
  assert.equal(await sh.locator('.dv').innerText(), '58분');
  await pill(sh, '저장').click();
  await toastIs(page, '하준 수면 수정', '02:22 – 03:20 · 58분');
  await until(async () => (await recsOf('수면'))[0].end === K('2026-12-20T03:20'));
  assert.deepEqual(errors, []);
});

test('하준 수면 중 분유 → 진행 중 줄 2개, 각 줄 [종료]는 그 기록만', async () => {
  const { page, errors } = await phone();
  await act(page, '하준', '수면').click();
  await page.clock.fastForward(10 * MIN);
  await act(page, '하준', '분유').click();
  await toastIs(page, '하준 분유 시작', '03:22');
  assert.deepEqual(await card(page, '하준').locator('.now[data-item]').evaluateAll((x) => x.map((e) => e.dataset.item)), ['수면', '분유']);
  await pill(live(page, '하준', '수면'), '종료').click();
  await toastIs(page, '하준 수면 저장', '03:12 – 03:22 · 10분');
  assert.equal(await live(page, '하준', '수면').count(), 0);
  await live(page, '하준', '분유').waitFor();
  await until(async () => { const s = await recsOf('수면'); const f = await recsOf('분유'); return s[0]?.end && f[0] && f[0].end === null; });
  assert.deepEqual(errors, []);
});

test('아직 진행 중? → [지금 종료][종료 시간 선택][계속]', async () => {
  await addRecs(srv, fam.k, [
    { babyId: babies[0].id, item: '수면', start: T0 - 481 * MIN },
    { babyId: babies[1].id, item: '모유', start: T0 - 50 * MIN },
  ]);
  const { page, errors } = await phone();
  const s = live(page, '하준', '수면'), m = live(page, '서아', '모유');
  await s.locator('.ask').waitFor();
  assert.equal(await s.locator('.ask b').innerText(), '아직 진행 중?');
  assert.deepEqual(await s.locator('.ask button').allInnerTexts(), ['지금 종료', '종료 시간 선택', '계속']);
  assert.equal(await m.locator('.ask').count(), 0, '모유 50분은 아직');
  await page.clock.fastForward(11 * MIN);
  await m.locator('.ask').waitFor();
  // 종료 시간 선택 → 종료 바퀴, 닫으면 그대로
  await pill(s, '종료 시간 선택').click();
  assert.equal(await sheet(page).locator('.shh h4').innerText(), '하준 수면 종료');
  await page.mouse.click(180, 20);
  await page.waitForTimeout(450);
  // 계속 → 숨김
  await pill(s, '계속').click();
  assert.equal(await s.locator('.ask').count(), 0);
  assert.equal(await pill(s, '종료').count(), 1);
  // 지금 종료
  await pill(m, '지금 종료').click();
  await toastIs(page, '서아 모유 저장', '02:22 – 03:23 · 1시간 1분');
  await until(async () => (await recsOf('모유'))[0].end !== null);
  assert.deepEqual(errors, []);
});

test('보기 권한: 버튼 없이 진행 상태만, 사진', async () => {
  const photo = 'data:image/jpeg;base64,' + Buffer.from([0xff, 0xd8, 0xff, 0xe0, 1, 2, 3, 4, 0xff, 0xd9]).toString('base64');
  const r = await (await fetch(srv.execUrl, { method: 'POST', body: JSON.stringify({ a: 'baby.save', k: fam.k, baby: { ...babies[0] }, photo }) })).json();
  assert.equal(r.ok, true, JSON.stringify(r));
  await addRecs(srv, fam.k, [{ babyId: babies[0].id, item: '수면', start: T0 - 40 * MIN }]);
  const viewer = await joinAs(srv, fam.k, '보기', { id: 1005, nickname: '할머니' });
  const { page, errors } = await openPhone(browser, srv, { k: viewer.k, clock: T0 });
  open.push(page.context());
  await live(page, '하준', '수면').waitFor();
  assert.equal(await page.locator('.baby button, .baby [role=button], .baby .acts5').count(), 0);
  assert.equal(await live(page, '하준', '수면').locator('.since').innerText(), '02:32 시작');
  await card(page, '하준').locator('.ava .phimg').waitFor();
  assert.match(await card(page, '하준').locator('.ava .phimg').evaluate((e) => e.style.backgroundImage), /^url\("data:image\/jpeg;base64,/);
  assert.equal(await card(page, '서아').locator('.ava .ph0').count(), 1);
  assert.deepEqual(errors, []);
});

test('인터넷 끊고 수면 → 화면 즉시, 다시 연결하면 서버에 1줄', async () => {
  const { page, ctx, errors } = await phone();
  await ctx.setOffline(true);
  await act(page, '하준', '수면').click();
  await live(page, '하준', '수면').waitFor();
  await page.waitForTimeout(300);
  assert.equal((await recsOf('수면')).length, 0);
  await ctx.setOffline(false);
  await page.evaluate(() => window.dispatchEvent(new Event('online')));
  await until(async () => (await recsOf('수면')).length === 1);
  await page.waitForTimeout(500);
  assert.equal((await recsOf('수면')).length, 1);
  assert.deepEqual(errors, []);
});

test('다른 휴대폰(엄마)에서 시작한 수면이 15초 안에 보이고 내가 [종료]', async () => {
  const dad = await joinAs(srv, fam.k, '기록', { id: 1002, nickname: '아빠' });
  const mom = await phone();
  const { page, errors } = await openPhone(browser, srv, { k: dad.k, clock: T0 });
  open.push(page.context());
  await act(mom.page, '서아', '수면').click();
  await until(async () => (await recsOf('수면')).length === 1);
  assert.equal(await live(page, '서아', '수면').count(), 0);
  await page.clock.runFor(15000);
  await live(page, '서아', '수면').waitFor({ timeout: 3000 });
  await page.clock.fastForward(3 * MIN);
  await pill(live(page, '서아', '수면'), '종료').click();
  await toastIs(page, '서아 수면 저장');
  await until(async () => (await recsOf('수면'))[0].end !== null);
  assert.deepEqual(errors, []);
});

test('화면: 날짜, D+49, 백일까지 51일, 숨긴 아기 없음, 375 밝게·어둡게 사진, 320 좌우 스크롤 없음', async () => {
  await seedBabies(srv, fam.k, [{ name: '지안', birth: BIRTH, hidden: true, order: 2 }]);
  await addRecs(srv, fam.k, [
    { babyId: babies[0].id, item: '수면', start: K('2026-12-20T02:32') },
    { babyId: babies[1].id, item: '모유', start: K('2026-12-20T03:00') },
    { babyId: babies[0].id, item: '특이사항', start: K('2026-12-19T21:40'), memo: '열 37.8도. 1시간 뒤 37.2도' },
    { babyId: babies[1].id, item: '특이사항', start: K('2026-12-19T21:40'), memo: '열 37.8도. 1시간 뒤 37.2도' },
  ]);
  for (const [width, scheme] of [[375, 'light'], [320, 'light'], [375, 'dark']]) {
    const { page, errors } = await phone({ width, scheme });
    await live(page, '서아', '모유').waitFor();
    assert.equal(await page.locator('.baby').count(), 2);
    assert.equal(await page.locator('[data-view="home"] .date').innerText(), '12월 20일 일요일');
    assert.equal(await card(page, '하준').locator('.bsub').textContent(), 'D+49백일까지 51일');
    await noHScroll(page);
    // 누르는 곳 40px 이상, 글자 12px 이상. 등장 움직임(rise)이 도는 중에는 변환 때문에 39.99999처럼 나오므로 끝난 뒤, 소수점은 반올림해 잼
    await settle(page);
    const bad = await page.evaluate(() => {
      const out = [];
      for (const b of document.querySelectorAll('[data-view="home"] button')) { const r = b.getBoundingClientRect(); if (r.width < 39.5 || r.height < 39.5) out.push('tap ' + b.textContent + ' ' + r.width + 'x' + r.height); }
      for (const e of document.querySelectorAll('[data-view="home"] *')) { if (e.childNodes.length && [...e.childNodes].some((n) => n.nodeType === 3 && n.textContent.trim()) && parseFloat(getComputedStyle(e).fontSize) < 12) out.push('font ' + e.textContent); }
      return out;
    });
    assert.deepEqual(bad, []);
    if (width === 375) {
      if (scheme === 'dark') { // 시안 ⑪: 저장 직후 [수정][취소]
        await pill(live(page, '서아', '모유'), '종료').click();
        await toastIs(page, '서아 모유 저장', '03:00 – 03:12 · 12분');
      }
      await page.waitForTimeout(900);
      await page.screenshot({ path: `${SHOTS}task11-home-375-${scheme}.png` });
    }
    assert.deepEqual(errors, []);
    await page.context().close();
  }
});

test('[저장]을 빠르게 두 번 눌러도 한 번만: 특이사항·체온·분유 종료', async () => {
  const { page, errors } = await phone();
  const ops = [];
  page.on('request', (r) => { if (r.method() === 'POST') { try { const b = JSON.parse(r.postData()); if (b.a === 'ops') ops.push(...b.ops); } catch {} } });
  // 화면 안에서 같은 순간 두 번(움직임과 상관없이 막는지) + 사람처럼 두 번 누름
  const twice = (loc) => loc.evaluate((e) => { e.click(); e.click(); });
  await card(page, '하준').locator('[data-memo]').click();
  await sheet(page).locator('textarea').fill('기침');
  await twice(pill(sheet(page), '저장'));
  await toastIs(page, '하준 특이사항 저장');
  await card(page, '하준').locator('[data-temp]').click();
  await until(async () => (await sheet(page).locator('.mv').innerText()) === '36.5');
  await sheet(page).locator('.ruler .rs').evaluate((e) => { e.scrollTop -= 7 * 12; });
  await until(async () => (await sheet(page).locator('.mv').innerText()) === '37.2');
  await pill(sheet(page), '저장').dblclick();
  await toastIs(page, '하준 체온 37.2도 저장');
  await act(page, '하준', '분유').click();
  await page.clock.fastForward(10 * MIN);
  await pill(live(page, '하준', '분유'), '종료').click();
  await until(async () => (await sheet(page).locator('.mv').innerText()) === '120');
  await twice(pill(sheet(page), '저장'));
  await toastIs(page, '하준 분유 120ml 저장');
  await until(async () => (await page.locator('.sheet').count()) === 0, 2000); // 닫히는 창이 빠진 뒤 새 양 창이 없어야 함
  await until(async () => { const r = await serverRecs(srv, fam.k); return r.length === 3 && r.find((x) => x.item === '분유').ml === 120; });
  await page.waitForTimeout(500);
  const all = await serverRecs(srv, fam.k);
  assert.deepEqual(all.map((r) => r.item).sort(), ['분유', '체온', '특이사항']);
  assert.equal(all.find((r) => r.item === '체온').value, '37.2'); // 서버 칸은 글자, 화면 사본은 숫자(R24)
  assert.equal(ops.filter((o) => o.t === 'add').length, 2);
  assert.equal(ops.filter((o) => o.t === 'update').length, 1);
  assert.equal(await page.evaluate(() => JSON.parse(localStorage.getItem('bl.state')).records.find((r) => r.item === '체온').value), 37.2);
  assert.deepEqual(errors, []);
});

// ── 체온 줄
const tempRow = (page, name) => card(page, name).locator('[data-temp]');
const mv = (page) => sheet(page).locator('.mv');
const nudge = (page, tenths) => sheet(page).locator('.ruler .rs').evaluate((e, n) => { e.scrollTop -= n * 12; }, tenths);
const dark = (page) => page.evaluate(() => matchMedia('(prefers-color-scheme: dark)').matches);

test('체온 줄: 특이사항 줄 바로 위, 기록 없으면 "기록 없음", 지난 기록은 며칠 전이어도 보임', async () => {
  await addRecs(srv, fam.k, [{ babyId: babies[1].id, item: '체온', start: K('2026-12-17T10:20'), value: 36.9 }]);
  const { page, errors } = await phone();
  assert.equal(await tempRow(page, '하준').locator('.ml2').innerText(), '기록 없음');
  assert.equal(await tempRow(page, '서아').locator('.ml2').innerText(), '17일 10:20 · 36.9도');
  const order = await card(page, '하준').evaluate((c) => [...c.children].map((e) => (e.matches('[data-temp]') ? '체온' : e.matches('[data-memo]') ? '특이' : '')).filter(Boolean));
  assert.deepEqual(order, ['체온', '특이']);
  assert.deepEqual(errors, []);
});

test('체온 창: 처음 36.5(지난번 있으면 그 값), 0.1씩 34.0~42.0, 끝을 넘지 않음, 눈금 숫자는 정수 도', async () => {
  await addRecs(srv, fam.k, [{ babyId: babies[1].id, item: '체온', start: K('2026-12-17T10:20'), value: 37.4 }]);
  const { page, errors } = await phone();
  await tempRow(page, '하준').click();
  await until(async () => (await mv(page).innerText()) === '36.5');
  assert.equal(await sheet(page).locator('.shh h4').innerText(), '하준 체온');
  assert.deepEqual(await sheet(page).locator('.ruler .tk.m span').allInnerTexts().then((a) => [a[0], a.at(-1), a.length]), ['42', '34', 9]);
  await nudge(page, 1);
  await until(async () => (await mv(page).innerText()) === '36.6');
  await nudge(page, 1);
  await until(async () => (await mv(page).innerText()) === '36.7');
  await sheet(page).locator('.ruler .rs').evaluate((e) => { e.scrollTop = -9999; });
  await until(async () => (await mv(page).innerText()) === '42.0');
  await sheet(page).locator('.ruler .rs').evaluate((e) => { e.scrollTop = 99999; });
  await until(async () => (await mv(page).innerText()) === '34.0');
  await page.keyboard.press('Escape');
  await page.mouse.click(5, 5);
  await until(async () => (await page.locator('.sheet').count()) === 0);
  await tempRow(page, '서아').click();
  await until(async () => (await mv(page).innerText()) === '37.4');
  assert.deepEqual(errors, []);
});

test('체온 저장: 37.8 → 알림 · 줄 "오늘 03:12 · 37.8도" · 시트 1줄, [취소]하면 이전으로, 38.0 이상은 경고 색', async () => {
  await addRecs(srv, fam.k, [{ babyId: babies[0].id, item: '체온', start: K('2026-12-19T21:40'), value: 36.8 }]);
  const { page, errors } = await phone();
  await tempRow(page, '하준').click();
  await until(async () => (await mv(page).innerText()) === '36.8');
  await nudge(page, 10);
  await until(async () => (await mv(page).innerText()) === '37.8');
  assert.equal(await sheet(page).locator('.tv2').evaluate((e) => e.classList.contains('hot')), false);
  await pill(sheet(page), '저장').click();
  await toastIs(page, '하준 체온 37.8도 저장', '03:12');
  assert.equal(await tempRow(page, '하준').locator('.ml2').innerText(), '오늘 03:12 · 37.8도');
  await until(async () => (await recsOf('체온', babies[0].id)).length === 2);
  assert.deepEqual((await recsOf('체온', babies[0].id)).map((r) => Number(r.value)).sort(), [36.8, 37.8]);
  await pill(toast(page), '취소').click();
  await toastIs(page, '하준 체온 37.8도 취소');
  assert.equal(await tempRow(page, '하준').locator('.ml2').innerText(), '어제 21:40 · 36.8도');
  await until(async () => (await recsOf('체온', babies[0].id)).filter((r) => !r.deleted).length === 1);
  // 38.4: 창의 숫자와 줄의 값이 경고 색
  await tempRow(page, '서아').click();
  await nudge(page, 19);
  await until(async () => (await mv(page).innerText()) === '38.4');
  assert.equal(await sheet(page).locator('.tv2').evaluate((e) => e.classList.contains('hot')), true);
  await pill(sheet(page), '저장').click();
  await toastIs(page, '서아 체온 38.4도 저장');
  const row = tempRow(page, '서아').locator('.ml2');
  assert.equal(await row.innerText(), '오늘 03:12 · 38.4도');
  assert.equal(await row.evaluate((e) => e.classList.contains('hot')), true);
  assert.equal(await tempRow(page, '하준').locator('.ml2').evaluate((e) => e.classList.contains('hot')), false);
  assert.deepEqual(errors, []);
});

test('체온 [저장] 빠르게 두 번 → 1줄, 보기 권한은 눌러도 창이 안 열림, 더보기에 체온 없음', async () => {
  const { page, errors } = await phone();
  await tempRow(page, '하준').click();
  await until(async () => (await mv(page).innerText()) === '36.5');
  await pill(sheet(page), '저장').evaluate((e) => { e.click(); e.click(); });
  await toastIs(page, '하준 체온 36.5도 저장');
  await until(async () => (await recsOf('체온')).length === 1);
  await page.waitForTimeout(400);
  assert.equal((await recsOf('체온')).length, 1);
  await page.context().close();
  const gma = await joinAs(srv, fam.k, '보기', { id: 1003, nickname: '할머니' });
  const v = await phone({ k: gma.k });
  assert.equal(await tempRow(v.page, '하준').evaluate((e) => e.tagName), 'DIV');
  await tempRow(v.page, '하준').click({ force: true });
  await v.page.waitForTimeout(400);
  assert.equal(await v.page.locator('.sheet').count(), 0);
  assert.deepEqual(errors, []);
});

test('체온 줄: 폭 320 넘침 없음, 밝게·어둡게 화면 저장', async () => {
  await addRecs(srv, fam.k, [
    { babyId: babies[0].id, item: '체온', start: K('2026-12-20T02:40'), value: 37.8 },
    { babyId: babies[1].id, item: '체온', start: K('2026-12-20T02:50'), value: 38.4 },
  ]);
  for (const [width, scheme, dsf] of [[320, 'light', 1], [375, 'light', 2], [375, 'dark', 2]]) {
    const { page, errors } = await phone({ width, scheme, dsf });
    await tempRow(page, '서아').locator('.hot').waitFor();
    await settle(page);
    await noHScroll(page);
    const small = await page.evaluate(() => [...document.querySelectorAll('[data-temp], [data-temp] *')].filter((e) => { const r = e.getBoundingClientRect(); return (e.tagName === 'BUTTON' && r.height < 39.5) || ([...e.childNodes].some((n) => n.nodeType === 3 && n.textContent.trim()) && parseFloat(getComputedStyle(e).fontSize) < 12); }).length);
    assert.equal(small, 0);
    if (width === 375) {
      await page.screenshot({ path: `${SHOTS}temp-${scheme}.png` });
      if (scheme === 'light') {
        await tempRow(page, '하준').click();
        await settle(page);
        await page.screenshot({ path: `${SHOTS}temp-sheet.png` });
      }
    } else {
      await tempRow(page, '서아').click();
      await settle(page);
      await noHScroll(page);
    }
    assert.deepEqual(errors, []);
    await page.context().close();
  }
});
