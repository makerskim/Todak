// 홈: 사용자처럼 누르기 (폭 375, 320 확인). 시계는 page.clock으로 12월 20일 03:12(한국)부터 흐름.
import test, { before, after, beforeEach, afterEach } from 'node:test';
import assert from 'node:assert/strict';
import { chromium } from './pw.mjs';
import { startServer } from './server.mjs';
import { api, setupFamily, joinAs, seedBabies, addRecs, serverRecs, openPhone, noHScroll, waitSaved, shot } from './helpers.mjs';
import { settle } from './audit-lib.mjs';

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
const act = (page, name, item) => card(page, name).locator('.acts8').getByRole('button', { name: item, exact: true });
const done = (page, name) => card(page, name).locator('.now.done');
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
    return el.querySelectorAll('.w8')[i].textContent; // 바퀴는 끝에서 처음으로 이어지므로 자리 대신 글자로 확인
  }, by);
  await page.waitForFunction(([cls, t]) => {
    const s = [...document.querySelectorAll('.sheet:not(.closing)')].pop();
    const on = s && s.querySelector(`.wheel .col.${cls} .w8.on`);
    return !!on && on.textContent === t;
  }, [col, to]);
}

test('수면: 누르면 0.1초 안에 아기 색과 진행 중 칸, 다시 누르면 저장, [취소]는 누르기 전으로', async () => {
  const { page, errors } = await phone();
  const fast = await page.evaluate(() => new Promise((res) => {
    const b = [...document.querySelectorAll('.baby')][0];
    [...b.querySelectorAll('.acts8 .a8')].find((x) => x.textContent.trim() === '수면').click();
    setTimeout(() => {
      const c = [...document.querySelectorAll('.baby')][0];
      const a = [...c.querySelectorAll('.acts8 .a8')].find((x) => x.textContent.trim() === '수면');
      res({ on: a.classList.contains('on'), row: !!c.querySelector('.now[data-item="수면"]'), bg: getComputedStyle(a).backgroundColor });
    }, 100);
  }));
  assert.deepEqual(fast, { on: true, row: true, bg: 'rgb(51, 102, 230)' });
  await toastIs(page, '하준 수면 시작', '03:12');
  assert.equal(await live(page, '하준', '수면').locator('.when').innerText(), '03:12 시작');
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
  assert.equal((await done(page, '하준').locator('.when').textContent()).replace(/ \(.*\)$/, ''), '03:12 – 03:17');
  assert.equal(await done(page, '하준').locator('.val').textContent(), '5분');
  assert.deepEqual(await done(page, '하준').locator('button').allInnerTexts(), ['수정']);
  await until(async () => (await recsOf('수면')).some((r) => r.end !== null));
  // 저장 알림의 [취소] → 다시 진행 중(누르기 전 상태)
  await pill(toast(page), '취소').click();
  await live(page, '하준', '수면').waitFor();
  await until(async () => { const r = await recsOf('수면'); return r.length === 1 && r[0].end === null; });
  assert.deepEqual(errors, []);
});

test('분유: 바로 시작, [종료] → 양 창(처음 120, 30칸 내리면 90) → 저장, 서아도 90ml, 배경 눌러 닫으면 다시 진행 중', async () => {
  const { page, errors } = await phone();
  await act(page, '하준', '분유').click();
  await toastIs(page, '하준 분유 시작');
  await page.clock.fastForward(15 * MIN);
  await pill(live(page, '하준', '분유'), '종료').click();
  const sh = sheet(page);
  assert.equal(await sh.locator('.shh h4').innerText(), '하준 분유');
  assert.equal(await sh.locator('.shh small').innerText(), '03:12 – 03:27 · 15분');
  await until(async () => (await sh.locator('.mv').innerText()) === '120');
  await sh.locator('.ruler .rs').evaluate((e) => { e.scrollTop += 360; }); // 1ml 한 칸 12px: 30칸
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
  assert.equal((await done(page, '서아').locator('.when').textContent()).replace(/ \(.*\)$/, ''), '03:12 – 03:27');
  assert.equal(await done(page, '서아').locator('.val').textContent(), '90ml · 15분');
  // 다음 분유: 처음 값은 지난번 양, 배경을 눌러 닫으면 저장 없이 다시 진행 중
  await page.clock.fastForward(3000); // 끝낸 지 2초 안의 누름은 무시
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
  assert.equal(await live(page, '서아', '모유').locator('.when').innerText(), '03:00 시작');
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

test('소변은 저장 후 양(소·중·대) 창, 대변은 저장 후 양·색·묽기 창(안 골라도 저장)', async () => {
  const { page, errors } = await phone();
  await act(page, '하준', '소변').click();
  const ps = sheet(page);
  assert.equal(await ps.locator('.shh h4').innerText(), '하준 소변');
  assert.deepEqual(await ps.locator('.sizes button').allInnerTexts(), ['소', '중', '대']);
  await until(async () => (await recsOf('소변')).length === 1); // 창이 뜨기 전에 이미 저장
  await ps.locator('[data-size="중"]').click();
  await toastIs(page, '하준 소변 저장', '03:12 · 양 · 중');
  await until(async () => (await recsOf('소변'))[0].poo === '중');
  assert.equal(await done(page, '하준').locator('.lab').textContent(), '소변양 · 중');
  await act(page, '서아', '소변').click();
  await pill(sheet(page), '저장').click();
  await toastIs(page, '서아 소변 저장', '03:12');
  assert.equal(await done(page, '서아').locator('.lab').textContent(), '소변', '양 없으면 항목만');
  await act(page, '하준', '대변').click();
  const sh = sheet(page);
  assert.equal(await sh.locator('.shh h4').innerText(), '하준 대변');
  assert.equal(await sh.locator('.chips').count(), 3, '방금 적은 소변이 있으면 소변 줄 없음');
  assert.deepEqual(await sh.locator('.chips').first().locator('button').allInnerTexts(), ['소', '중', '대']);
  assert.deepEqual(await sh.locator('.chips').nth(1).locator('button').allInnerTexts(), ['노랑', '초록', '갈색', '검정', '빨강']);
  assert.deepEqual(await sh.locator('.chips').nth(2).locator('button').allInnerTexts(), ['묽음', '보통', '단단']);
  await until(async () => (await recsOf('대변')).length === 1);
  await sh.getByRole('button', { name: '대', exact: true }).click();
  await sh.getByRole('button', { name: '초록' }).click();
  await sh.getByRole('button', { name: '묽음' }).click();
  await pill(sh, '저장').click();
  await toastIs(page, '하준 대변 저장', '03:12 · 대 · 초록 · 묽음');
  await until(async () => (await recsOf('대변'))[0].poo === '대/초록/묽음');
  assert.equal(await done(page, '하준').locator('.val').textContent(), '대 · 초록 · 묽음');
  await act(page, '서아', '대변').click();
  await pill(sheet(page), '저장').click();
  await toastIs(page, '서아 대변 저장', '03:12');
  assert.deepEqual(errors, []);
});

test('대변을 누르면 같은 시각에 소변도 저장: 양·취소, 이어서 소변을 눌러도 하나', async () => {
  const { page, errors } = await phone();
  const all = async () => (await serverRecs(srv, fam.k)).filter((r) => ['소변', '대변'].includes(r.item)).map((r) => `${r.item}:${r.poo || ''}`).sort();
  const is = (want) => until(async () => JSON.stringify(await all()) === JSON.stringify(want));
  await act(page, '하준', '대변').click();
  const pee = () => sheet(page).locator('.chips').nth(3);
  assert.deepEqual(await pee().locator('button').allInnerTexts(), ['소', '중', '대']);
  await is(['대변:', '소변:']); // 창이 떠 있을 때 이미 둘 다 저장
  await sheet(page).locator('.chips').first().getByRole('button', { name: '소', exact: true }).click();
  await pee().getByRole('button', { name: '대', exact: true }).click();
  await pill(sheet(page), '저장').click();
  await toastIs(page, '하준 대변·소변 저장', '03:12 · 양 · 소 · 소변 대');
  await is(['대변:소', '소변:대']);
  assert.equal(await done(page, '하준').locator('.it').textContent(), '대변', '최근 기록은 대변');
  const rs = await serverRecs(srv, fam.k);
  assert.equal(new Set(rs.filter((r) => ['소변', '대변'].includes(r.item)).map((r) => r.start)).size, 1, '같은 시각');
  // 버릇대로 소변을 또 눌러도 새로 생기지 않고 양만 바뀜
  await act(page, '하준', '소변').click();
  await sheet(page).locator('[data-size="중"]').click();
  await is(['대변:소', '소변:중']);
  // 건너뛰어도 둘 다 저장, 취소하면 둘 다 되돌림
  await act(page, '서아', '대변').click();
  await pill(sheet(page), '저장').click();
  await toastIs(page, '서아 대변·소변 저장', '03:12');
  await is(['대변:', '대변:소', '소변:', '소변:중']);
  await page.locator('.toast:not(.hide)').getByRole('button', { name: '취소', exact: true }).click();
  await is(['대변:소', '소변:중']);
  assert.deepEqual(errors, []);
});

test('함께 저장된 대변·소변: 시각·아기를 고치면 같이 옮겨지고, 지우면 같이 지워지고, 취소하면 돌아옴', async () => {
  const { page, errors } = await phone();
  const all = async () => (await serverRecs(srv, fam.k)).filter((r) => ['소변', '대변'].includes(r.item))
    .map((r) => `${r.babyId === babies[0].id ? '하준' : '서아'} ${r.item} ${new Date(r.start + 9 * 36e5).toISOString().slice(11, 16)}`).sort();
  const is = (...want) => until(async () => JSON.stringify(await all()) === JSON.stringify(want));
  const undo = () => page.locator('.toast:not(.hide)').getByRole('button', { name: '취소', exact: true }).click();
  const top = () => page.locator('.sheet:not(.closing)').last();
  const edit = async () => { await page.locator('.baby').first().getByRole('button', { name: '수정', exact: true }).click(); await page.waitForTimeout(400); };
  await act(page, '하준', '대변').click();
  assert.deepEqual(await sheet(page).locator('.cta').allInnerTexts(), ['저장'], '버튼은 [저장] 하나');
  await sheet(page).locator('.chips').nth(3).getByRole('button', { name: '중', exact: true }).click();
  await page.mouse.click(5, 5); // 창 밖을 눌러 닫아도 고른 것까지 저장
  await toastIs(page, '하준 대변·소변 저장', '03:12 · 소변 중');
  await is('하준 대변 03:12', '하준 소변 03:12');
  // 시각: 1시간 앞으로
  await edit();
  await top().locator('.f', { hasText: '시각' }).click();
  await page.waitForTimeout(500);
  await top().locator('.wheel .col.h').evaluate((el) => { el.scrollTop = Math.round(el.scrollTop / 40 - 1) * 40; });
  await page.waitForTimeout(500);
  await pill(top(), '저장').click();
  await page.waitForTimeout(500);
  await pill(top(), '저장').click();
  await toastIs(page, '하준 대변·소변 수정', '02:12');
  await is('하준 대변 02:12', '하준 소변 02:12');
  await undo();
  await is('하준 대변 03:12', '하준 소변 03:12');
  // 아기
  await edit();
  await top().locator('.chips.who').getByRole('button', { name: '서아' }).click();
  await pill(top(), '저장').click();
  await is('서아 대변 03:12', '서아 소변 03:12');
  await undo();
  await is('하준 대변 03:12', '하준 소변 03:12');
  // 삭제
  await edit();
  await pill(top(), '삭제').click();
  assert.equal(await top().locator('h4').innerText(), '하준 대변·소변 03:12 삭제?');
  await pill(top(), '삭제').click();
  await is();
  await undo();
  await is('하준 대변 03:12', '하준 소변 03:12');
  assert.deepEqual(errors, []);
});

test('사진 옆 카메라 단추: 더보기(⋯) 없음, 사진을 고르면 바로 바뀜, 보기 권한은 단추 없음', async () => {
  const { page, errors } = await phone();
  assert.equal(await page.getByRole('button', { name: '더보기', exact: true }).count(), 0, '⋯ 없음');
  const cam = card(page, '하준').getByRole('button', { name: '하준 사진 변경', exact: true });
  await cam.waitFor();
  // 1×1 PNG
  const png = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==', 'base64');
  const [chooser] = await Promise.all([page.waitForEvent('filechooser'), cam.click()]);
  await chooser.setFiles({ name: 'a.png', mimeType: 'image/png', buffer: png });
  await page.locator('.toast', { hasText: '사진 변경됨' }).waitFor();
  await card(page, '하준').locator('.ava .phimg').waitFor();
  const st = await api(srv, 'pull', { k: fam.k, since: 0 });
  assert.ok(st.babies.find((b) => b.id === babies[0].id).photoId, '서버에 사진 저장');
  assert.deepEqual(errors, []);
});

test('진행 중이 없으면 가장 최근 기록(항목 무엇이든) + [수정], 기록이 없으면 "기록 없음"', async () => {
  await addRecs(srv, fam.k, [
    { babyId: babies[0].id, item: '분유', start: T0 - 150 * MIN, end: T0 - 130 * MIN, ml: 120 },
    { babyId: babies[0].id, item: '소변', start: T0 - 30 * MIN },
    { babyId: babies[1].id, item: '모유', start: T0 - 40 * MIN, end: T0 - 25 * MIN },
  ]);
  const { page, errors } = await phone();
  const d = done(page, '하준');
  await d.waitFor();
  assert.equal(await d.locator('.lab').textContent(), '소변');
  assert.equal(await d.locator('.when').textContent(), '02:42 (30분 전)');
  assert.deepEqual(await d.locator('button').allInnerTexts(), ['수정']);
  assert.equal((await done(page, '서아').locator('.when').textContent()).replace(/ \(.*\)$/, ''), '02:32 – 02:47');
  assert.equal(await done(page, '서아').locator('.val').textContent(), '15분');
  await page.clock.runFor(61e3);
  assert.equal(await d.locator('.when').textContent(), '02:42 (31분 전)', '1분마다 갱신');
  // 특이사항도 최근 기록으로: 글이 그대로
  await act(page, '하준', '특이사항').click();
  await sheet(page).locator('textarea').fill('밤에 기침');
  await pill(sheet(page), '저장').click();
  await toastIs(page, '하준 특이사항 저장');
  assert.equal((await done(page, '하준').locator('.when').textContent()).replace(/ \(.*\)$/, ''), '03:13');
  assert.equal(await done(page, '하준').locator('.val').textContent(), '밤에 기침');
  // 기록이 없으면
  await seedBabies(srv, fam.k, [{ name: '지안', birth: BIRTH, order: 2 }]);
  await page.evaluate(() => window.dispatchEvent(new Event('online')));
  await page.clock.runFor(15000);
  await card(page, '지안').locator('.now.idle .val').waitFor();
  assert.equal(await card(page, '지안').locator('.now.idle .val').innerText(), '기록 없음');
  assert.equal(await card(page, '지안').locator('.now.idle button').count(), 0);
  assert.deepEqual(errors, []);
});
test('특이사항 버튼: 글 쓰는 창(비면 저장 꺼짐), [취소], 모아보기는 그 아기 것만 날짜별, [공유]', async () => {
  await addRecs(srv, fam.k, [
    { babyId: babies[0].id, item: '특이사항', start: K('2026-12-18T14:05'), memo: '분유 먹고 조금 게움' },
    { babyId: babies[0].id, item: '특이사항', start: K('2026-12-19T21:40'), memo: '열 37.8도. 1시간 뒤 37.2도' },
    { babyId: babies[1].id, item: '특이사항', start: K('2026-12-17T10:20'), memo: '양 볼에 붉은 점' },
  ]);
  const { page, errors } = await phone({ init: () => { navigator.share = async (d) => { window.__shared = d.text; }; } });
  const val = (n) => done(page, n).locator('.val');
  await until(async () => (await val('하준').textContent()).startsWith('열 37.8도'));
  assert.equal((await done(page, '하준').locator('.when').textContent()).replace(/ \(.*\)$/, ''), '어제 21:40');
  assert.equal(await card(page, '서아').locator('.acts8 [data-item="특이사항"]').innerText(), '특이사항', '버튼 안에는 이름만');
  await act(page, '하준', '특이사항').click();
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
  assert.equal(await val('하준').textContent(), '밤에 기침 3번');
  await until(async () => (await recsOf('특이사항')).length === 4);
  await pill(toast(page), '취소').click();
  await toastIs(page, '하준 특이사항 취소');
  await until(async () => (await val('하준').textContent()).startsWith('열 37.8도'));
  await until(async () => (await recsOf('특이사항')).length === 3);
  // 모아보기
  await act(page, '하준', '특이사항').click();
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
  await act(page, '서아', '특이사항').click();
  await pill(sheet(page), '모아보기').click();
  await pill(sheet(page), '공유').click();
  await toastIs(page, '서아 특이사항 공유', '1건');
  assert.equal(await page.evaluate(() => navigator.clipboard.readText()), '서아 특이사항\n12월 17일 10:20 양 볼에 붉은 점');
});

test('진행 중 칸은 [종료]만 → 종료 알림 [수정]은 종료 바퀴(시작보다 이르면 꺼짐), 최근 기록 칸 [수정]은 기록 수정 창', async () => {
  await addRecs(srv, fam.k, [{ babyId: babies[0].id, item: '수면', start: K('2026-12-20T02:22') }]);
  const { page, errors } = await phone();
  const row = live(page, '하준', '수면');
  await row.waitFor();
  assert.equal(await row.locator('.when').innerText(), '02:22 시작');
  assert.match(await row.locator('.val').innerText(), /^0:50:\d\d$/);
  assert.deepEqual(await row.locator('button').allInnerTexts(), ['종료'], '진행 중에는 [수정]·[계속] 없음');
  await pill(row, '종료').click();
  await toastIs(page, '하준 수면 저장', '02:22 – 03:12 · 50분');
  assert.equal((await done(page, '하준').locator('.when').textContent()).replace(/ \(.*\)$/, ''), '02:22 – 03:12');
  assert.equal(await done(page, '하준').locator('.val').textContent(), '50분');
  await pill(toast(page), '수정').click();
  let sh = sheet(page);
  assert.equal(await sh.locator('.shh h4').innerText(), '하준 수면 종료');
  await until(async () => (await sh.locator('.tv').innerText()) === '03:12');
  await wheelMove(page, 'h', -1);
  assert.equal(await sh.locator('.dv').innerText(), '시작보다 이름');
  assert.equal(await sh.locator('.dlt').evaluate((e) => e.classList.contains('bad') && getComputedStyle(e).color), 'rgb(200, 38, 44)');
  assert.equal(await pill(sh, '저장').evaluate((e) => e.classList.contains('off')), true);
  await pill(sh, '저장').click({ force: true });
  assert.equal(await sh.count(), 1, '꺼진 저장은 눌리지 않음');
  await wheelMove(page, 'h', 1);
  await wheelMove(page, 'm', -4);
  assert.equal(await sh.locator('.dv').innerText(), '46분');
  await pill(sh, '저장').click();
  await toastIs(page, '하준 수면 수정', '02:22 – 03:08 · 46분');
  await until(async () => (await recsOf('수면'))[0].end === K('2026-12-20T03:08'));
  // 최근 기록 칸 [수정] → 기록 수정 창, 그 칸은 수정한 내용으로 남음
  await pill(done(page, '하준'), '수정').click();
  sh = sheet(page);
  assert.equal(await sh.locator('.shh h4').innerText(), '하준 수면');
  assert.deepEqual(await sh.locator('.fields .f').allInnerTexts().then((a) => a.slice(1, 4).map((t) => t.replace(/\s+/g, ' '))), ['시작 02:22', '종료 03:08', '걸린 시간 46분']); // 맨 위는 날짜 줄
  await page.mouse.click(180, 20);
  await until(async () => (await page.locator('.sheet').count()) === 0);
  assert.equal(await done(page, '하준').locator('.val').textContent(), '46분');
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

test('오래 진행 중이어도 묻지 않음: 16시간이 넘어도 [종료]만', async () => {
  await addRecs(srv, fam.k, [
    { babyId: babies[0].id, item: '수면', start: T0 - 17 * H },
    { babyId: babies[1].id, item: '모유', start: T0 - 50 * MIN },
  ]);
  const { page, errors } = await phone();
  const s = live(page, '하준', '수면'), m = live(page, '서아', '모유');
  await s.waitFor();
  assert.equal(await s.locator('.ask').count(), 0);
  assert.deepEqual(await s.locator('button').allInnerTexts(), ['종료']);
  await page.clock.fastForward(70 * MIN);
  assert.match(await m.locator('.val').innerText(), /^2:00:\d\d$/);
  assert.equal(await page.locator('.ask').count(), 0);
  assert.deepEqual(await m.locator('button').allInnerTexts(), ['종료']);
  assert.equal(await page.getByText('아직 진행 중').count(), 0);
  assert.deepEqual(errors, []);
});
test('보기 권한: 버튼 8개·[종료]·[수정]은 눌리지 않음(진행 상태와 사진은 보임)', async () => {
  const photo = 'data:image/jpeg;base64,' + Buffer.from([0xff, 0xd8, 0xff, 0xe0, 1, 2, 3, 4, 0xff, 0xd9]).toString('base64');
  const r = await (await fetch(srv.execUrl, { method: 'POST', body: JSON.stringify({ a: 'baby.save', k: fam.k, baby: { ...babies[0] }, photo }) })).json();
  assert.equal(r.ok, true, JSON.stringify(r));
  await addRecs(srv, fam.k, [
    { babyId: babies[0].id, item: '수면', start: T0 - 40 * MIN },
    { babyId: babies[1].id, item: '소변', start: T0 - 20 * MIN },
  ]);
  const viewer = await joinAs(srv, fam.k, '보기', { id: 1005, nickname: '할머니' });
  const { page, errors } = await openPhone(browser, srv, { k: viewer.k, clock: T0 });
  open.push(page.context());
  await live(page, '하준', '수면').waitFor();
  await done(page, '서아').waitFor();
  assert.equal(await page.locator('.baby .acts8 .a8').count(), 16);
  assert.equal(await page.locator('.baby .acts8 .a8:not([disabled])').count(), 0);
  // 흐린 것은 아이콘·이름뿐(버튼 바탕은 그대로)
  const op = await page.locator('.baby .acts8 .a8').first().evaluate((e) => [getComputedStyle(e).opacity, getComputedStyle(e.querySelector('.ab')).opacity, getComputedStyle(e.querySelector('.an')).opacity]);
  assert.deepEqual(op, ['1', '0.55', '0.55']);
  assert.equal(await pill(live(page, '하준', '수면'), '종료').isDisabled(), true);
  assert.equal(await pill(done(page, '서아'), '수정').isDisabled(), true);
  assert.equal(await page.locator('.baby .ibtn').count(), 0, '더보기 없음');
  await act(page, '하준', '체중').click({ force: true });
  await act(page, '하준', '소변').click({ force: true });
  await page.waitForTimeout(300);
  assert.equal(await page.locator('.sheet').count(), 0);
  assert.equal((await recsOf('소변')).length, 1);
  assert.equal(await live(page, '하준', '수면').locator('.when').innerText(), '02:32 시작');
  await card(page, '하준').locator('.ava .phimg').waitFor();
  assert.match(await card(page, '하준').locator('.ava .phimg').evaluate((e) => e.style.backgroundImage), /^url\("data:image\/jpeg;base64,/);
  assert.equal(await card(page, '서아').locator('.ava .ph0').count(), 1);
  assert.deepEqual(errors, []);
});
test('예전 사본(기록이 localStorage 안)은 처음 열 때 IndexedDB로 옮기고 작은 저장소를 줄임', async () => {
  const old = { id: 'old1', babyId: babies[0].id, item: '소변', start: T0 - 30 * MIN, end: T0 - 30 * MIN, ml: null, poo: null, value: null, memo: '', by: '엄마', created: T0 - 30 * MIN, updated: T0 - 30 * MIN, deleted: false };
  const init = ([o, b]) => {
    if (localStorage.getItem('t.seeded')) return;
    localStorage.setItem('t.seeded', '1');
    localStorage.setItem('bl.state', JSON.stringify({ records: [o], babies: b, family: [], settings: {}, me: null, since: 0, held: [] }));
  };
  const { page, errors } = await phone({ init: [init, [old, babies]] });
  await waitSaved(page, (rs) => rs.some((r) => r.id === 'old1'));
  await until(() => page.evaluate(() => JSON.parse(localStorage.getItem('bl.state')).records === undefined));
  assert.match(await done(page, '하준').innerText(), /소변/);
  await page.reload();
  await page.waitForSelector('[data-view="home"] .baby');
  await until(async () => /소변/.test(await done(page, '하준').innerText()));
  assert.deepEqual(errors, []);
});

test('시작 직후(저장된 기록을 읽는 중)에는 홈을 그리지 않음: 바로 눌러도 진행 중 수면을 끝냄(새로 시작 안 함)', async () => {
  await addRecs(srv, fam.k, [{ babyId: babies[0].id, item: '수면', start: T0 - 40 * MIN }]);
  const init = () => {
    if (!localStorage.getItem('t.slow')) return;
    const orig = IDBObjectStore.prototype.getAll;
    IDBObjectStore.prototype.getAll = function (...a) {
      const req = orig.apply(this, a);
      const tx = this.transaction;
      // 읽기 답을 1.5초 늦춤(느린 휴대폰 흉내): 트랜잭션 완료 알림을 늦게 넘김
      const add = tx.addEventListener.bind(tx);
      Object.defineProperty(tx, 'oncomplete', { set(fn) { add('complete', (e) => setTimeout(() => fn(e), 1500)); }, configurable: true });
      return req;
    };
  };
  const { page, errors } = await phone({ init });
  await live(page, '하준', '수면').waitFor();
  await waitSaved(page, (rs) => rs.some((r) => r.item === '수면' && r.end === null));
  await page.evaluate(() => localStorage.setItem('t.slow', '1'));
  await page.reload();
  await page.waitForSelector('[data-loading]');
  assert.equal(await page.locator('.baby').count(), 0, '읽는 중에는 버튼 없음');
  await page.waitForSelector('[data-view="home"] .baby');
  await act(page, '하준', '수면').click();
  await until(async () => { const s = await recsOf('수면', babies[0].id); return s.length === 1 && s[0].end !== null && s[0].end !== ''; });
  await until(async () => (await card(page, '하준').locator('.now:not(.done)').count()) === 0);
  assert.deepEqual(errors, []);
});

test('휴대폰 저장 공간이 차면 "저장 공간 부족" 알림, 누른 기록은 서버로 감', async () => {
  const init = () => { IDBObjectStore.prototype.put = function () { throw new DOMException('가득 참', 'QuotaExceededError'); }; };
  const { page, errors } = await phone({ init });
  await act(page, '하준', '소변').click();
  await toastIs(page, '저장 공간 부족', '휴대폰 저장 공간 확인');
  await until(async () => (await recsOf('소변', babies[0].id)).length === 1);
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
    // 맨 위 왼쪽: 날짜·요일 + 시계(1분마다 바뀜, 숫자 폭 고정)
    assert.equal(await page.locator('[data-view="home"] .date .dd').innerText(), '12월 20일 (일)');
    const clk = page.locator('[data-view="home"] .date [data-clock]');
    assert.match(await clk.innerText(), /^오전 3:1\d$/);
    if (width === 320) {
      const before = await clk.innerText();
      const box = await page.locator('[data-view="home"] .date').boundingBox();
      await page.clock.runFor(61e3);
      await page.waitForFunction((b) => document.querySelector('[data-view="home"] .date [data-clock]').textContent !== b, before);
      assert.deepEqual(await page.locator('[data-view="home"] .date').boundingBox(), box, '시각이 바뀌어도 자리 그대로');
      const r = await page.locator('[data-view="home"] .date .dhead').evaluate((e) => [e.getBoundingClientRect().right, innerWidth]);
      assert.ok(r[0] <= r[1] - 16, '좁은 화면에서도 안 넘침 ' + r);
    }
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
      await shot(page, `task11-home-375-${scheme}.png`);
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
  await act(page, '하준', '특이사항').click();
  await sheet(page).locator('textarea').fill('기침');
  await twice(pill(sheet(page), '저장'));
  await toastIs(page, '하준 특이사항 저장');
  await act(page, '하준', '체온').click();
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
  await waitSaved(page, (rs) => rs.find((r) => r.item === '체온')?.value === 37.2);
  assert.equal(await page.evaluate(() => JSON.parse(localStorage.getItem('bl.state')).records), undefined); // 기록은 IndexedDB에
  assert.deepEqual(errors, []);
});

// ── 체온 줄
const tempRow = (page, name) => act(page, name, '체온');
const mv = (page) => sheet(page).locator('.mv');
const nudge = (page, tenths) => sheet(page).locator('.ruler .rs').evaluate((e, n) => { e.scrollTop -= n * 12; }, tenths);
const dark = (page) => page.evaluate(() => matchMedia('(prefers-color-scheme: dark)').matches);

test('버튼 8개: 분유·모유·수면·소변·대변 / 체온·체중·특이사항, 4×2(두 줄 각 4개 같은 top), 안에는 아이콘+이름만, 체온·특이사항 줄 없음', async () => {
  const { page, errors } = await phone();
  const c = card(page, '하준');
  assert.deepEqual(await c.locator('.acts8 .a8').allInnerTexts(), ['분유', '모유', '수면', '소변', '대변', '체온', '체중', '특이사항']);
  const tops = await c.locator('.acts8 .a8').evaluateAll((bs) => bs.map((b) => Math.round(b.getBoundingClientRect().top)));
  assert.equal(new Set(tops.slice(0, 4)).size, 1);
  assert.equal(new Set(tops.slice(4)).size, 1);
  assert.ok(tops[4] > tops[0]);
  assert.equal(await c.locator('.acts8 .a8 svg').count(), 8);
  assert.equal(await c.locator('.memo, [data-temp], [data-memo]').count(), 0);
  assert.equal(await c.locator('.acts8 .a8').first().evaluate((e) => [...e.children].length), 2);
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

test('체온 저장: 37.8 → 알림 · 최근 기록 칸 · 시트 1줄, [취소]하면 이전으로, 38.0 이상은 경고 색', async () => {
  await addRecs(srv, fam.k, [{ babyId: babies[0].id, item: '체온', start: K('2026-12-19T21:40'), value: 36.8 }]);
  const { page, errors } = await phone();
  await tempRow(page, '하준').click();
  await until(async () => (await mv(page).innerText()) === '36.8');
  await nudge(page, 10);
  await until(async () => (await mv(page).innerText()) === '37.8');
  assert.equal(await sheet(page).locator('.tv2').evaluate((e) => e.classList.contains('hot')), false);
  await pill(sheet(page), '저장').click();
  await toastIs(page, '하준 체온 37.8도 저장', '03:12');
  assert.equal((await done(page, '하준').locator('.when').textContent()).replace(/ \(.*\)$/, ''), '03:12');
  assert.equal(await done(page, '하준').locator('.val').textContent(), '37.8도');
  await until(async () => (await recsOf('체온', babies[0].id)).length === 2);
  assert.deepEqual((await recsOf('체온', babies[0].id)).map((r) => Number(r.value)).sort(), [36.8, 37.8]);
  await pill(toast(page), '취소').click();
  await toastIs(page, '하준 체온 37.8도 취소');
  await until(async () => (await done(page, '하준').locator('.val').textContent()) === '36.8도');
  await until(async () => (await recsOf('체온', babies[0].id)).filter((r) => !r.deleted).length === 1);
  // 38.4: 창의 숫자와 줄의 값이 경고 색
  await tempRow(page, '서아').click();
  await nudge(page, 19);
  await until(async () => (await mv(page).innerText()) === '38.4');
  assert.equal(await sheet(page).locator('.tv2').evaluate((e) => e.classList.contains('hot')), true);
  await pill(sheet(page), '저장').click();
  await toastIs(page, '서아 체온 38.4도 저장');
  const row = done(page, '서아').locator('.val');
  assert.equal(await row.textContent(), '38.4도');
  assert.equal(await row.evaluate((e) => e.classList.contains('hot')), true);
  assert.equal(await done(page, '하준').locator('.val').evaluate((e) => e.classList.contains('hot')), false);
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
  assert.equal(await tempRow(v.page, '하준').isDisabled(), true);
  await tempRow(v.page, '하준').click({ force: true });
  await v.page.waitForTimeout(400);
  assert.equal(await v.page.locator('.sheet').count(), 0);
  assert.deepEqual(errors, []);
});

test('체온 38도 이상 경고 색: 폭 320 넘침 없음, 밝게·어둡게 화면 저장', async () => {
  await addRecs(srv, fam.k, [
    { babyId: babies[0].id, item: '체온', start: K('2026-12-20T02:40'), value: 37.8 },
    { babyId: babies[1].id, item: '체온', start: K('2026-12-20T02:50'), value: 38.4 },
  ]);
  for (const [width, scheme, dsf] of [[320, 'light', 1], [375, 'light', 2], [375, 'dark', 2]]) {
    const { page, errors } = await phone({ width, scheme, dsf });
    await done(page, '서아').locator('.val.hot').waitFor();
    await settle(page);
    await noHScroll(page);
    const small = await page.evaluate(() => [...document.querySelectorAll('.acts8 button, .acts8 button *')].filter((e) => { const r = e.getBoundingClientRect(); return (e.tagName === 'BUTTON' && r.height < 39.5) || ([...e.childNodes].some((n) => n.nodeType === 3 && n.textContent.trim()) && parseFloat(getComputedStyle(e).fontSize) < 12); }).length);
    assert.equal(small, 0);
    if (width === 375) {
      await shot(page, `temp-${scheme}.png`);
      if (scheme === 'light') {
        await tempRow(page, '하준').click();
        await settle(page);
        await shot(page, 'temp-sheet.png');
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

// ── 체중
const wnudge = (page, units) => sheet(page).locator('.ruler .rs').evaluate((e, n) => { e.scrollTop -= n * 12; }, units); // 10g 단위, 위로 = 큰 값

test('체중 창: 처음 3.50kg(지난번 있으면 그 값), [kg|g] 바꾸면 눈금·숫자 단위가 바뀌고 기기에 기억, 1.00~20.00kg', async () => {
  await addRecs(srv, fam.k, [{ babyId: babies[1].id, item: '체중', start: K('2026-12-14T10:20'), value: 5.18 }]);
  const { page, errors } = await phone();
  await act(page, '하준', '체중').click();
  const sh = sheet(page);
  assert.equal(await sh.locator('.shh h4').innerText(), '하준 체중');
  assert.equal(await sh.locator('.shh small').innerText(), '오늘 03:12');
  await until(async () => (await mv(page).innerText()) === '3.50');
  assert.equal(await sh.locator('.mu').innerText(), 'kg');
  assert.equal(await sh.locator('.kv').count(), 0, '지난번 없으면 줄 없음');
  assert.deepEqual(await sh.locator('.shh .seg button').allInnerTexts(), ['kg', 'g']);
  assert.equal(await sh.locator('.shh .seg button.sel').innerText(), 'kg');
  await wnudge(page, 3);
  await until(async () => (await mv(page).innerText()) === '3.53');
  const labels = await sh.locator('.ruler .tk.m span').allInnerTexts();
  assert.deepEqual([labels[0], labels.at(-1)], ['20.0', '1.0']);
  await sh.locator('.ruler .rs').evaluate((e) => { e.scrollTop = -9999; });
  await until(async () => (await mv(page).innerText()) === '20.00');
  await sh.locator('.ruler .rs').evaluate((e) => { e.scrollTop = 999999; });
  await until(async () => (await mv(page).innerText()) === '1.00');
  // g로 바꿈: 같은 값, 10g씩, 숫자는 g
  await sh.locator('.ruler .rs').evaluate((e) => { e.scrollTop = 0; });
  await until(async () => (await mv(page).innerText()) === '20.00');
  await sh.getByRole('button', { name: 'g', exact: true }).click();
  await until(async () => (await mv(page).innerText()) === '20000');
  assert.equal(await sh.locator('.mu').innerText(), 'g');
  const gl = await sh.locator('.ruler .tk.m span').allInnerTexts();
  assert.deepEqual([gl[0], gl.at(-1)], ['20000', '1000']);
  assert.equal(await page.evaluate(() => localStorage.getItem('bl.wunit')), 'g');
  await sh.locator('.ruler .rs').evaluate((e) => { e.scrollTop = 12 * 1500; });
  await until(async () => (await mv(page).innerText()) === '5000');
  await page.keyboard.press('Escape');
  await page.mouse.click(5, 5);
  await until(async () => (await page.locator('.sheet').count()) === 0);
  // 다시 열면 g 그대로(기억), 서아는 지난번 5.18kg = 5180g과 지난번·늘어남·기록 줄
  await act(page, '서아', '체중').click();
  await until(async () => (await mv(page).innerText()) === '5180');
  assert.deepEqual(await sheet(page).locator('.kv').evaluate((e) => [...e.children].map((c) => c.textContent)), ['지난번', '5180g', '늘어남', '+0g', '기록', '12월 14일']);
  await sheet(page).getByRole('button', { name: 'kg', exact: true }).click();
  await until(async () => (await mv(page).innerText()) === '5.18');
  await wnudge(page, 6);
  await until(async () => (await mv(page).innerText()) === '5.24');
  assert.deepEqual(await sheet(page).locator('.kv').evaluate((e) => [...e.children].map((c) => c.textContent)), ['지난번', '5.18kg', '늘어남', '+60g', '기록', '12월 14일']);
  assert.equal(await page.evaluate(() => localStorage.getItem('bl.wunit')), 'kg');
  assert.deepEqual(errors, []);
});

test('체중 저장: 5.24 → 알림 "하준 체중 5.24kg 저장"[취소], 시트 항목 체중 value 5.24, g 단위면 "5240g", 최근 기록 칸·오늘 목록', async () => {
  const { page, errors } = await phone();
  await act(page, '하준', '체중').click();
  await until(async () => (await mv(page).innerText()) === '3.50');
  await wnudge(page, 174);
  await until(async () => (await mv(page).innerText()) === '5.24');
  await pill(sheet(page), '저장').click();
  await toastIs(page, '하준 체중 5.24kg 저장', '03:12');
  assert.equal((await done(page, '하준').locator('.when').textContent()).replace(/ \(.*\)$/, ''), '03:12');
  assert.equal(await done(page, '하준').locator('.val').textContent(), '5.24kg');
  const w = await until(async () => { const r = await recsOf('체중'); return r.length === 1 && r[0]; });
  assert.equal(Number(w.value), 5.24);
  assert.equal(w.babyId, babies[0].id);
  await pill(toast(page), '취소').click();
  await toastIs(page, '하준 체중 5.24kg 취소');
  await until(async () => (await recsOf('체중')).filter((r) => !r.deleted).length === 0);
  // g 단위: 지난번이 없으니 3.50 → 5.24kg(= 5240g)
  await act(page, '하준', '체중').click();
  await until(async () => (await mv(page).innerText()) === '3.50');
  await sheet(page).getByRole('button', { name: 'g', exact: true }).click();
  await until(async () => (await mv(page).innerText()) === '3500');
  await wnudge(page, 174);
  await until(async () => (await mv(page).innerText()) === '5240');
  await pill(sheet(page), '저장').dblclick();
  await toastIs(page, '하준 체중 5240g 저장', '03:12');
  const all = await until(async () => { const r = (await recsOf('체중')).filter((x) => !x.deleted); return r.length === 1 && r; });
  assert.equal(Number(all[0].value), 5.24, '값은 항상 kg');
  await page.waitForTimeout(400);
  assert.equal((await recsOf('체중')).filter((x) => !x.deleted).length, 1, '두 번 눌러도 한 줄');
  // 오늘 목록에 "5.24kg"
  await page.getByRole('button', { name: '오늘' }).click();
  await page.locator('.seg button', { hasText: '목록' }).click();
  await page.locator('.tl .it', { hasText: '체중' }).waitFor();
  assert.match(await page.locator('.tl .it', { hasText: '체중' }).innerText(), /5\.24\s*kg/);
  assert.deepEqual(errors, []);
});

test('예전 키몸무게 기록은 오늘 목록과 최근 기록 칸에 그대로', async () => {
  await addRecs(srv, fam.k, [{ babyId: babies[0].id, item: '키몸무게', start: T0 - 20 * MIN, value: 4.2, memo: '키 52cm' }]);
  const { page, errors } = await phone();
  assert.equal((await done(page, '하준').locator('.when').textContent()).replace(/ \(.*\)$/, ''), '02:52');
  assert.equal(await done(page, '하준').locator('.val').textContent(), '4.2kg');
  await page.getByRole('button', { name: '오늘' }).click();
  await page.locator('.seg button', { hasText: '목록' }).click();
  await page.locator('.tl .it', { hasText: '키몸무게' }).waitFor();
  assert.match(await page.locator('.tl .it', { hasText: '키몸무게' }).innerText(), /4\.2\s*kg/);
  assert.deepEqual(errors, []);
});

test('체중·키 저장 모양: 키는 더보기(cm), 오늘 목록에 "52.5cm"', async () => {
  await addRecs(srv, fam.k, [{ babyId: babies[0].id, item: '키', start: T0 - 20 * MIN, value: 52.5 }]);
  const { page, errors } = await phone();
  assert.equal(await done(page, '하준').locator('.val').textContent(), '52.5cm');
  await page.getByRole('button', { name: '오늘' }).click();
  await page.locator('.seg button', { hasText: '목록' }).click();
  await page.locator('.tl .it', { hasText: '키' }).first().waitFor();
  assert.match(await page.locator('.tl .it', { hasText: '키' }).first().innerText(), /52\.5\s*cm/);
  assert.deepEqual(errors, []);
});

test('체중 창·최근 기록 칸·8버튼: 폭 320 넘침 없음, 밝게·어둡게 화면 저장', async () => {
  await addRecs(srv, fam.k, [
    { babyId: babies[0].id, item: '체중', start: K('2026-12-14T10:20'), value: 5.18 },
    { babyId: babies[1].id, item: '수면', start: K('2026-12-20T02:32') },
  ]);
  for (const [width, scheme, dsf] of [[320, 'light', 1], [375, 'light', 2], [375, 'dark', 2]]) {
    const { page, errors } = await phone({ width, scheme, dsf });
    await live(page, '서아', '수면').waitFor();
    await settle(page);
    await noHScroll(page);
    const bad = await page.evaluate(() => {
      const out = [];
      for (const b of document.querySelectorAll('.acts8 button, .now button')) { const r = b.getBoundingClientRect(); if (r.width < 39.5 || r.height < 39.5) out.push('tap ' + b.textContent + ' ' + r.width + 'x' + r.height); }
      for (const e of document.querySelectorAll('.baby *')) { if ([...e.childNodes].some((n) => n.nodeType === 3 && n.textContent.trim()) && parseFloat(getComputedStyle(e).fontSize) < 12) out.push('font ' + e.textContent); }
      for (const e of document.querySelectorAll('.acts8 .a8 span, .now .val')) if (e.scrollWidth > e.clientWidth + 1 && getComputedStyle(e).overflow !== 'visible') out.push('clip ' + e.textContent);
      return out;
    });
    assert.deepEqual(bad, []);
    if (width === 375) await shot(page, `home-9-${scheme}.png`);
    await act(page, '하준', '체중').click();
    await until(async () => (await mv(page).innerText()) === '5.18');
    await settle(page);
    await noHScroll(page);
    if (width === 375 && scheme === 'light') {
      await shot(page, 'weight-9.png');
      await sheet(page).getByRole('button', { name: 'g', exact: true }).click();
      await until(async () => (await mv(page).innerText()) === '5180');
      await settle(page);
      await shot(page, 'weight-9-g.png');
    }
    assert.deepEqual(errors, []);
    await page.context().close();
  }
});

test('최근 기록 칸: 긴 특이사항은 두 줄까지만(버튼 줄 위치 거의 그대로, 320 넘침 없음), 체중은 늘 소수 둘째 자리', async () => {
  const long = '밤에 기침을 세 번 했고 열은 37.5도였다. 분유를 먹고 조금 게웠으며 한 시간 뒤에 다시 잠들었다. 아침에 병원에 가서 진료를 받기로 했다. 코막힘도 조금 있다.';
  await addRecs(srv, fam.k, [
    { babyId: babies[0].id, item: '특이사항', start: T0 - 10 * MIN, memo: long },
    { babyId: babies[1].id, item: '체중', start: T0 - 10 * MIN, value: 5.2 },
  ]);
  const { page, errors } = await phone({ width: 320 });
  await done(page, '하준').waitFor();
  await settle(page);
  const top = (n) => card(page, n).locator('.acts8').evaluate((e) => e.getBoundingClientRect().top - e.closest('.baby').getBoundingClientRect().top);
  const longTop = await top('하준'), refTop = await top('서아');
  assert.ok(longTop - refTop <= 40, `버튼 줄이 ${longTop - refTop}px 내려감`);
  assert.equal(await done(page, '서아').locator('.val').textContent(), '5.20kg');
  await noHScroll(page);
  assert.deepEqual(errors, []);
});

test('최근 기록 칸: 어제 끝난 시간 기록은 "어제"가 붙음', async () => {
  await addRecs(srv, fam.k, [{ babyId: babies[0].id, item: '분유', start: K('2026-12-19T20:25'), end: K('2026-12-19T20:50'), ml: 120 }]);
  const { page, errors } = await phone();
  assert.equal((await done(page, '하준').locator('.when').textContent()).replace(/ \(.*\)$/, ''), '어제 20:25 – 20:50');
  assert.deepEqual(errors, []);
});

test('휴대폰: 높이만 바뀌어도(주소창·키보드) 홈을 다시 그리지 않음', async () => {
  const { page } = await phone();
  await page.locator('.baby').first().evaluate((e) => e.setAttribute('data-mark', 'kept'));
  await page.setViewportSize({ width: 375, height: 560 });
  await page.waitForTimeout(300);
  await page.setViewportSize({ width: 375, height: 820 });
  await page.waitForTimeout(300);
  assert.equal(await page.locator('.baby[data-mark="kept"]').count(), 1, '카드가 그대로');
});

// 설정에서 버튼을 더하면(설계 14.6): 한 줄 4개, 남으면 다음 줄. 태블릿은 타일 줄이 늘어도 정사각, 64px 이상(안 되면 위아래 스크롤).
const BASE8 = [['분유', 'bottle', 'time'], ['모유', 'breast', 'time'], ['수면', 'moon', 'time'], ['소변', 'drop', 'once'], ['대변', 'poo', 'once'], ['체온', 'temp', 'value'], ['체중', 'scale', 'value'], ['특이사항', 'note', 'memo']]
  .map(([n, icon, kind]) => ({ id: n, name: n, icon, kind, on: true, base: true }));
const EXTRA = [['터미타임', 'blocks', 'time'], ['목욕', 'bath', 'once'], ['이유식', 'bowl', 'value'], ['산책', 'stroller', 'time']]
  .map(([n, icon, kind], i) => ({ id: 'c' + i, name: n, icon, kind, on: true, ...(kind === 'value' ? { unit: 'g', step: 10 } : {}) }));
async function saveButtons(list) {
  const r = await api(srv, 'settings.save', { k: fam.k, settings: { buttons: list } });
  assert.equal(r.ok, true, JSON.stringify(r));
}

test('버튼 9개 이상: 휴대폰은 4개씩 줄(9개 = 4·4·1, 12개 = 4·4·4), 버튼은 같은 크기, 320 넘침 없음', async () => {
  await saveButtons([...BASE8, EXTRA[0]]);
  await addRecs(srv, fam.k, [{ babyId: babies[0].id, item: '터미타임', start: T0 - 10 * MIN }]);
  const { page, errors } = await phone();
  const c = card(page, '하준');
  const rowsOf = () => c.locator('.acts8 .a8').evaluateAll((bs) => {
    const m = new Map();
    for (const b of bs) { const r = b.getBoundingClientRect(); const k = Math.round(r.top); m.set(k, (m.get(k) || 0) + 1); }
    return { rows: [...m.values()], sizes: [...new Set(bs.map((b) => { const r = b.getBoundingClientRect(); return `${Math.round(r.width)}x${Math.round(r.height)}`; }))] };
  });
  let r = await rowsOf();
  assert.deepEqual(r.rows, [4, 4, 1]);
  assert.equal(r.sizes.length, 1, `버튼 크기 같음 ${r.sizes}`);
  // 진행 중인 새 시간 버튼: 진행 중 칸 + 버튼 색
  assert.match(await live(page, '하준', '터미타임').locator('.when').innerText(), /^03:02 시작$/);
  assert.equal(await c.locator('.a8[data-item="터미타임"]').evaluate((e) => e.classList.contains('on')), true);
  await saveButtons([...BASE8, ...EXTRA]);
  await page.evaluate(() => document.dispatchEvent(new Event('visibilitychange')));
  await page.waitForFunction(() => document.querySelectorAll('.baby .acts8')[0].children.length === 12);
  r = await rowsOf();
  assert.deepEqual(r.rows, [4, 4, 4]);
  await page.setViewportSize({ width: 320, height: 760 });
  await noHScroll(page);
  assert.deepEqual(errors, []);
});

test('버튼 9개 이상: 태블릿 타일 3줄(정사각, 64px 이상, 칸끼리 줄 맞음), 한 화면에 못 넣으면 위아래 스크롤만', async () => {
  await saveButtons([...BASE8, ...EXTRA.slice(0, 2)]);
  for (const [w, h] of [[1180, 820], [820, 1180], [768, 1024]]) {
    const { page, ctx, errors } = await phone({ width: w, height: h });
    await page.waitForSelector('.tcard .tl8');
    await settle(page);
    const s = await page.evaluate(() => ({
      cards: [...document.querySelectorAll('.tcard')].map((e) => [...e.querySelectorAll('.tl8')].map((x) => { const q = x.getBoundingClientRect(); return { w: q.width, h: q.height, t: Math.round(q.top - e.getBoundingClientRect().top), l: Math.round(q.left - e.getBoundingClientRect().left) }; })),
      sw: document.documentElement.scrollWidth, iw: innerWidth, sh: document.documentElement.scrollHeight, ih: innerHeight,
      scrolls: document.querySelector('.tpg').classList.contains('scrolls'),
    }));
    const tag = `${w}x${h}`;
    assert.ok(s.sw <= s.iw, `${tag}: 좌우 스크롤 없음`);
    for (const tiles of s.cards) {
      assert.equal(tiles.length, 10);
      assert.equal(new Set(tiles.map((t) => t.t)).size, 3, `${tag}: 타일 3줄`);
      for (const t of tiles) assert.ok(Math.abs(t.w - t.h) <= 2 && t.w >= 64, `${tag}: 정사각 64 이상 ${t.w}x${t.h}`);
      tiles.forEach((t, i) => assert.ok(Math.abs(t.t - s.cards[0][i].t) <= 1 && Math.abs(t.l - s.cards[0][i].l) <= 1, `${tag}: 칸끼리 줄 맞음`));
    }
    if (!s.scrolls) assert.ok(s.sh <= s.ih, `${tag}: 한 화면 ${s.sh} > ${s.ih}`);
    if (w === 1180) await shot(page, '21/tablet-custom-1180x820.png');
    assert.deepEqual(errors, []);
    await ctx.close();
  }
});
