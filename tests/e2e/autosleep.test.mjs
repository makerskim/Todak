// 수유 뒤 수면: 한 기기에서 켜면 가족 모두 켜짐 → 분유 끝 = 수면 시작 → 다음 분유 시작 = 수면 끝. 끄면 그대로 둠.
import test, { before, after } from 'node:test';
import assert from 'node:assert/strict';
import { chromium } from './pw.mjs';
import { startServer } from './server.mjs';
import { api, setupFamily, joinAs, seedBabies, serverRecs, openPhone, addRecs } from './helpers.mjs';

const MIN = 60e3;
const T0 = Date.UTC(2026, 11, 19, 18, 12); // 12월 20일 03:12 한국
const BIRTH = Date.UTC(2026, 10, 1, 15);
let browser;
before(async () => { browser = await chromium.launch(); });
after(async () => { await browser?.close(); });

async function until(fn, ms = 10000) {
  const t = Date.now(); let last;
  while (Date.now() - t < ms) { last = await fn(); if (last) return last; await new Promise((r) => setTimeout(r, 150)); }
  assert.fail('기다려도 안 됨: ' + JSON.stringify(last));
}

test('수유 뒤 수면: 켜면 다른 가족 기기도 켜짐, 분유 끝 → 수면 시작, 다음 분유 시작 → 수면 끝', async () => {
  const srv = await startServer();
  try {
    const fam = await setupFamily(srv);
    const babies = await seedBabies(srv, fam.k, [{ name: '하준', birth: BIRTH }, { name: '서아', sex: '여아', birth: BIRTH }]);
    const dad = await joinAs(srv, fam.k, '기록', { id: 1002, nickname: '아빠' });
    const recs = async (item) => (await serverRecs(srv, fam.k)).filter((r) => r.item === item && r.babyId === babies[0].id && !r.deleted);
    const A = await openPhone(browser, srv, { k: fam.k, clock: T0 });
    const B = await openPhone(browser, srv, { k: dad.k, clock: T0 });
    const { page } = A;
    const sw = (p) => p.locator('[data-row=autosleep] .sw2');
    // 관리(엄마) 기기에서 켬
    await page.locator('.tabbar button', { hasText: '설정' }).click();
    assert.equal(await sw(page).getAttribute('aria-checked'), 'false');
    await sw(page).click();
    await until(async () => (await api(srv, 'pull', { k: fam.k, since: 0 })).settings?.autoSleep === true);
    // 아빠 기기: 받아오면 켜진 상태로 보이고, 기록 권한이라 바꿀 수는 없음
    await B.page.locator('.tabbar button', { hasText: '설정' }).click();
    await B.page.clock.fastForward(20e3);
    await until(async () => (await sw(B.page).getAttribute('aria-checked')) === 'true');
    assert.equal(await sw(B.page).isDisabled(), true);
    // 홈: 분유 시작 → 15분 뒤 종료 → 양 저장 → 수면이 끝난 시각부터 진행 중
    await page.locator('.tabbar button', { hasText: '홈' }).click();
    const card = page.locator('.baby', { has: page.locator('.bn', { hasText: /^하준$/ }) });
    await card.locator('.acts8').getByRole('button', { name: '분유', exact: true }).click();
    await page.clock.fastForward(15 * MIN);
    await card.locator('.now[data-item="분유"]').getByRole('button', { name: '종료', exact: true }).click();
    await page.locator('.sheet:not(.closing)').getByRole('button', { name: '저장', exact: true }).click();
    await page.locator('.toast:not(.hide) .t').filter({ hasText: '하준 분유' }).waitFor();
    assert.match(await page.locator('.toast:not(.hide) .t small').innerText(), /수면 시작$/);
    await card.locator('.now[data-item="수면"]').waitFor();
    const feed = await until(async () => (await recs('분유')).find((r) => r.end !== null));
    const sleep = await until(async () => (await recs('수면')).find((r) => r.end === null));
    assert.equal(sleep.start, feed.end, '수면은 분유 끝난 시각부터');
    // 2시간 30분 뒤 다음 분유 시작 → 진행 중 수면이 그 시각에 끝남
    await page.clock.fastForward(150 * MIN);
    await card.locator('.acts8').getByRole('button', { name: '분유', exact: true }).click();
    const ended = await until(async () => (await recs('수면')).find((r) => r.id === sleep.id && r.end !== null));
    const feed2 = await until(async () => (await recs('분유')).find((r) => r.end === null));
    assert.equal(ended.end, feed2.start, '다음 분유 시작 = 수면 끝');
    assert.equal(Math.round((ended.end - ended.start) / MIN), 150);
    assert.equal(await card.locator('.now[data-item="수면"]').count(), 0);
    // 서아는 그대로(아기마다 따로)
    assert.equal((await serverRecs(srv, fam.k)).filter((r) => r.babyId === babies[1].id).length, 0);
    await A.ctx.close(); await B.ctx.close();
  } finally { await srv.close(); }
});

test('수유 뒤 수면 꺼져 있으면: 분유 끝나도 수면 없음, 분유 시작해도 진행 중 수면은 그대로', async () => {
  const srv = await startServer();
  try {
    const fam = await setupFamily(srv);
    const babies = await seedBabies(srv, fam.k, [{ name: '하준', birth: BIRTH }]);
    const { page, ctx } = await openPhone(browser, srv, { k: fam.k, clock: T0 });
    const card = page.locator('.baby').first();
    await card.locator('.acts8').getByRole('button', { name: '수면', exact: true }).click();
    await page.clock.fastForward(10 * MIN);
    await card.locator('.acts8').getByRole('button', { name: '분유', exact: true }).click();
    await page.clock.fastForward(10 * MIN);
    await card.locator('.now[data-item="분유"]').getByRole('button', { name: '종료', exact: true }).click();
    await page.locator('.sheet:not(.closing)').getByRole('button', { name: '저장', exact: true }).click();
    await page.waitForTimeout(800);
    const rs = await until(async () => { const r = (await serverRecs(srv, fam.k)).filter((x) => x.babyId === babies[0].id); return r.some((x) => x.item === '분유' && x.end !== null) && r; });
    const sleeps = rs.filter((r) => r.item === '수면');
    assert.equal(sleeps.length, 1); assert.equal(sleeps[0].end, null, '꺼져 있으면 수면은 그대로 진행');
    await ctx.close();
  } finally { await srv.close(); }
});

test('수유 뒤 수면: 분유 저장 [취소]는 수면도 되돌림, "서아도"는 자던 수면에서 수유 시간을 빼고 이어 감', async () => {
  const srv = await startServer();
  try {
    const fam = await setupFamily(srv);
    const [a, b] = await seedBabies(srv, fam.k, [{ name: '하준', birth: BIRTH }, { name: '서아', sex: '여아', birth: BIRTH }]);
    await api(srv, 'settings.save', { k: fam.k, settings: { autoSleep: true } });
    const { page, ctx, errors } = await openPhone(browser, srv, { k: fam.k, clock: T0 });
    const card = (i) => page.locator('.baby').nth(i);
    const act = (i, n) => card(i).locator('.acts8').getByRole('button', { name: n, exact: true }).click();
    const toastBtn = (n) => page.locator('.toast:not(.hide)').getByRole('button', { name: n });
    const recs = async (id, item) => (await serverRecs(srv, fam.k)).filter((r) => r.babyId === id && r.item === item && !r.deleted).sort((x, y) => x.start - y.start);
    const end = async () => {
      await card(0).locator('.now[data-item="분유"]').getByRole('button', { name: '종료', exact: true }).click();
      await page.locator('.sheet:not(.closing)').getByRole('button', { name: '저장', exact: true }).click();
    };
    await act(1, '수면'); // 서아는 자는 중
    await page.clock.fastForward(60 * MIN);
    await act(0, '분유');
    await page.clock.fastForward(15 * MIN);
    await end();
    await until(async () => (await recs(a.id, '수면')).length === 1);
    await toastBtn('취소').click();
    await until(async () => (await recs(a.id, '수면')).length === 0 && (await recs(a.id, '분유'))[0].end === null);
    await end();
    await toastBtn(/^서아도/).click();
    const [f] = await until(async () => { const r = await recs(b.id, '분유'); return r.length === 1 && r; });
    const two = await until(async () => { const r = await recs(b.id, '수면'); return r.length === 2 && r[0].end !== null && r; });
    assert.equal(two[0].end, f.start); assert.equal(two[1].start, f.end); assert.equal(two[1].end, null);
    await toastBtn('취소').click(); // 서아 것만 되돌림: 처음 수면이 그대로 이어짐
    await until(async () => { const r = await recs(b.id, '수면'); return r.length === 1 && r[0].end === null && (await recs(b.id, '분유')).length === 0; });
    assert.equal((await recs(a.id, '수면')).length, 1);
    assert.deepEqual(errors, []);
    await ctx.close();
  } finally { await srv.close(); }
});

test('수유 뒤 수면: 오늘 탭에서 지난 분유를 추가하면 진행 중인 수면이 수유 앞뒤로 나뉨, [취소]면 원래대로, 꺼져 있으면 그대로', async () => {
  const srv = await startServer();
  try {
    const fam = await setupFamily(srv);
    const [a] = await seedBabies(srv, fam.k, [{ name: '하준', birth: BIRTH }, { name: '서아', sex: '여아', birth: BIRTH }]);
    const { page, ctx, errors } = await openPhone(browser, srv, { k: fam.k, clock: T0 });
    const recs = async (item) => (await serverRecs(srv, fam.k)).filter((r) => r.babyId === a.id && r.item === item && !r.deleted).sort((x, y) => x.start - y.start);
    const toast = page.locator('.toast:not(.hide)');
    const add = async () => {
      await page.getByRole('button', { name: '지난 기록 추가', exact: true }).click();
      await page.locator('.sheet:not(.closing)').getByRole('button', { name: '저장', exact: true }).click();
      await toast.locator('.t', { hasText: '하준 분유' }).waitFor();
      return until(async () => { const f = await recs('분유'); return f.length === 1 && f[0]; });
    };
    const cancel = async () => { await toast.getByRole('button', { name: '취소' }).click(); await until(async () => !(await recs('분유')).length); };
    await page.locator('.baby').first().locator('.acts8').getByRole('button', { name: '수면', exact: true }).click();
    const [first] = await until(async () => { const r = await recs('수면'); return r.length && r; });
    await page.clock.fastForward(180 * MIN);
    await page.locator('.tabbar button', { hasText: '오늘' }).click();
    await page.getByRole('button', { name: '목록', exact: true }).click();
    // 꺼짐: 수면 그대로
    await add();
    assert.deepEqual((await recs('수면')).map((r) => [r.start, r.end]), [[first.start, null]]);
    await cancel();
    // 켬
    await api(srv, 'settings.save', { k: fam.k, settings: { autoSleep: true } });
    await page.clock.fastForward(20e3);
    await until(() => page.evaluate(async () => (await import('/js/store.js')).state.settings?.autoSleep === true).catch(() => page.evaluate(async () => (await import(new URL('js/store.js', location.href).href)).state.settings?.autoSleep === true)));
    const f = await add();
    assert.match(await toast.innerText(), /수면 나눔/);
    const two = await until(async () => { const r = await recs('수면'); return r.length === 2 && r[0].end !== null && r; });
    assert.deepEqual(two.map((r) => [r.start, r.end]), [[first.start, f.start], [f.end, null]]);
    await cancel();
    await until(async () => { const r = await recs('수면'); return r.length === 1 && r[0].end === null && r[0].start === first.start; });
    // 자던 기록이 없을 때: 마지막 수유 끝(45분 전)부터 수면 시작, 홈의 진행 중 시간도 그때부터
    await api(srv, 'ops', { k: fam.k, ops: [{ opId: 'endsleep', t: 'update', id: first.id, patch: { end: first.start + 30 * MIN } }] });
    await page.clock.fastForward(20e3);
    await page.locator('.tabbar button', { hasText: '홈' }).click();
    const now = page.locator('.baby').first().locator('.now[data-item="수면"]');
    await until(async () => /03:42/.test(await now.innerText())); // 끝난 수면으로 보임
    await page.locator('.tabbar button', { hasText: '오늘' }).click();
    const g = await add();
    assert.match(await toast.innerText(), /수면 시작/);
    await until(async () => { const r = await recs('수면'); return r.length === 2 && r[1].start === g.end && r[1].end === null; });
    await page.locator('.tabbar button', { hasText: '홈' }).click();
    await until(async () => !/03:42/.test(await now.innerText()));
    const shown = await now.innerText();
    assert.match(shown, /4[5-9]분|45:|4[5-9]:/, shown);
    if (process.env.SHOT) await page.screenshot({ path: process.env.SHOT });
    assert.deepEqual(errors, []);
    await ctx.close();
  } finally { await srv.close(); }
});

test('시리 입력 무르기: 앱에서 진행 중인 분유를 시리가 끝낸 뒤 시작된 수면을 지우면 분유가 다시 진행 중, 종료하면 자동으로 수면', async () => {
  const srv = await startServer();
  try {
    const fam = await setupFamily(srv);
    const [a] = await seedBabies(srv, fam.k, [{ name: '하준', birth: BIRTH }, { name: '서아', sex: '여아', birth: BIRTH }]);
    await api(srv, 'settings.save', { k: fam.k, settings: { autoSleep: true } });
    const t = Date.now(); // 시리는 서버 시계로 적으므로 진짜 시각
    await addRecs(srv, fam.k, [{ babyId: a.id, item: '분유', start: t - 9 * MIN, end: null }]);
    const { siriKey } = await api(srv, 'siri.key', { k: fam.k });
    const said = await (await fetch(srv.execUrl, { method: 'POST', body: JSON.stringify({ siri: siriKey, say: '하준 분유 80' }) })).text();
    assert.equal(said, '하준 분유 80ml 저장, 수면 시작');
    const { page, ctx, errors } = await openPhone(browser, srv, { k: fam.k, clock: Date.now() });
    const card = page.locator('.baby').first();
    const recs = async (item) => (await serverRecs(srv, fam.k)).filter((r) => r.babyId === a.id && r.item === item && !r.deleted);
    const toast = page.locator('.toast:not(.hide)');
    const del = async () => {
      await page.locator('.tabbar button', { hasText: '오늘' }).click();
      await page.getByRole('button', { name: '목록', exact: true }).click();
      await page.locator('.tl .it', { has: page.locator('.in', { hasText: '수면' }) }).first().locator('.fg').click();
      await page.locator('.sheet:not(.closing)').last().getByRole('button', { name: '삭제', exact: true }).click();
      await page.locator('.sheet.dlg:not(.closing)').getByRole('button', { name: '삭제', exact: true }).click();
      await toast.locator('.t', { hasText: '분유 다시 진행 중' }).waitFor();
    };
    await del();
    await until(async () => { const [f] = await recs('분유'); return f.end === null && f.ml === null && !(await recs('수면')).length; });
    // [취소]: 지우기 전으로
    await toast.getByRole('button', { name: '취소' }).click();
    await until(async () => { const [f] = await recs('분유'), z = await recs('수면'); return f.ml === 80 && z.length === 1 && f.end === z[0].start; });
    // 다시 지우고 홈에서 종료 → 수면이 저절로 시작
    await del();
    await page.locator('.tabbar button', { hasText: '홈' }).click();
    await card.locator('.now[data-item="분유"]').getByRole('button', { name: '종료', exact: true }).click();
    await page.locator('.sheet:not(.closing)').getByRole('button', { name: '저장', exact: true }).click();
    await until(async () => { const [f] = await recs('분유'), z = await recs('수면'); return f.end !== null && z.length === 1 && z[0].start === f.end && z[0].end === null; });
    await card.locator('.now[data-item="수면"]').waitFor();
    assert.deepEqual(errors, []);
    await ctx.close();
  } finally { await srv.close(); }
});

test('이어 누름은 무시, 분유 중 모유는 양부터 묻고 이어 시작, 같은 시간 수유는 한 번 묻기', async () => {
  const srv = await startServer();
  try {
    const fam = await setupFamily(srv);
    const [a] = await seedBabies(srv, fam.k, [{ name: '하준', birth: BIRTH }, { name: '서아', sex: '여아', birth: BIRTH }]);
    await api(srv, 'settings.save', { k: fam.k, settings: { autoSleep: true } });
    const { page, ctx, errors } = await openPhone(browser, srv, { k: fam.k, clock: T0 });
    const card = page.locator('.baby').first(), act = (n) => card.locator('.acts8').getByRole('button', { name: n, exact: true });
    const top = page.locator('.sheet:not(.closing)').last(), btn = (n) => top.getByRole('button', { name: n, exact: true });
    const recs = async (item) => (await serverRecs(srv, fam.k)).filter((r) => r.babyId === a.id && r.item === item).sort((x, y) => x.start - y.start);
    await act('수면').dblclick();
    await until(async () => (await recs('수면')).length === 1);
    assert.equal((await recs('수면'))[0].end, null);
    await page.clock.fastForward(30 * MIN);
    await act('모유').dblclick(); // 수면은 끝나고 모유는 진행 중 그대로
    await until(async () => (await recs('모유')).length === 1);
    assert.equal((await recs('모유'))[0].end, null); assert.equal((await recs('수면')).length, 1);
    await page.clock.fastForward(10 * MIN);
    await card.locator('.now').getByRole('button', { name: '종료', exact: true }).dblclick(); // 저절로 시작된 수면은 안 끝남
    await until(async () => (await recs('수면')).length === 2);
    assert.equal((await recs('수면'))[1].end, null);
    await page.clock.fastForward(30 * MIN);
    await act('분유').click();
    await page.clock.fastForward(10 * MIN);
    await act('모유').click();
    assert.match(await top.locator('.shh small').innerText(), /다음 모유/);
    await btn('저장').click();
    await until(async () => (await recs('모유')).length === 2);
    const [f] = await recs('분유');
    assert.equal(f.end - f.start >= 10 * MIN, true); assert.equal((await recs('수면')).filter((r) => r.end === null).length, 0);
    await page.locator('.toast:not(.hide)').getByRole('button', { name: '취소', exact: true }).click(); // 분유가 다시 진행 중
    await until(async () => (await recs('모유')).length === 1 && (await recs('분유'))[0].end === null);
    // 같은 시간에 또 추가
    await page.evaluate(async ([id]) => (await import('/js/screens/record-edit.js')).openRecordEdit(null, { babyId: id }), [a.id]);
    await btn('저장').click();
    await page.waitForSelector('[data-clash]');
    await btn('취소').click();
    await page.waitForFunction(() => !document.querySelector('[data-clash]'));
    assert.equal((await recs('분유')).length, 1); assert.equal(await btn('저장').count(), 1, '추가 창은 그대로');
    await btn('저장').click(); await btn('그래도 저장').click();
    await until(async () => (await recs('분유')).length === 2);
    assert.deepEqual(errors, []);
    await ctx.close();
  } finally { await srv.close(); }
});

test('작은 휴대폰: 기록 창의 [저장]은 굴리지 않아도 늘 보이고 눌림, 알림은 두 번째 아기 카드를 안 가림', async () => {
  const srv = await startServer();
  try {
    const fam = await setupFamily(srv);
    await seedBabies(srv, fam.k, [{ name: '하준', birth: BIRTH }, { name: '서아', sex: '여아', birth: BIRTH }]);
    for (const [width, height] of [[320, 568], [375, 667], [390, 844]]) {
      const { page, ctx } = await openPhone(browser, srv, { k: fam.k, clock: T0, width, height });
      await page.locator('.baby').first().locator('.acts8').getByRole('button', { name: '소변', exact: true }).click();
      await page.locator('.sheet:not(.closing)').getByRole('button', { name: '건너뛰기', exact: true }).click();
      await page.waitForTimeout(700);
      const [t, second] = await page.evaluate(() => [document.querySelector('.toast').getBoundingClientRect().bottom, document.querySelectorAll('.baby')[1].getBoundingClientRect().top]);
      assert.ok(t < second, `${width}: 알림 ${t} < 두 번째 카드 ${second}`);
      await page.evaluate(async () => { (await import('/js/screens/record-edit.js')).openRecordEdit(null, {}); });
      await page.waitForTimeout(700);
      const hit = await page.evaluate(() => { const b = document.querySelector('.redit .foot .cta:last-child'), r = b.getBoundingClientRect(); return r.bottom <= innerHeight && document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2) === b; });
      assert.equal(hit, true, `${width}: 저장 버튼이 보임`);
      await ctx.close();
    }
  } finally { await srv.close(); }
});
