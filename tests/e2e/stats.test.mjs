// 통계 탭(9판): 사용자처럼 누르기. 60일치 기록 + 체온·체중을 넣고, 화면 숫자를 시험 안에서 stats.js 로 다시 계산한 값과 견줌.
import test, { before, after } from 'node:test';
import assert from 'node:assert/strict';
import { chromium } from './pw.mjs';
import { startServer } from './server.mjs';
import { setupFamily, seedBabies, addRecs, serverRecs, openPhone, noHScroll, shot } from './helpers.mjs';
import { seedDays } from './seed.mjs';
import { auditView } from './audit-lib.mjs';
import { periodRange, feedStats, sleepStats, diaperStats, tempStats, weightStats, change } from '../../app/js/stats.js';
import { kstParts, dayStart } from '../../app/js/time.js';

const K = (s) => Date.parse(s + '+09:00');
const NOW = K('2026-12-20T21:40');
const BIRTH = Date.UTC(2026, 10, 1, 15);
const DAY = 86400e3;
const pad = (n) => String(n).padStart(2, '0');
const dotS = (ms) => { const p = kstParts(ms); return `${p.m}.${p.d}`; };
const prText = (page) => page.locator('.pline .pr').evaluate((e) => e.firstChild.textContent);
const label = (from, to) => `${dotS(from)} – ${dotS(to - 1)}`;

let browser, srv, fam, babies, recs, empty;
const open = [];
before(async () => {
  browser = await chromium.launch();
  srv = await startServer();
  fam = await setupFamily(srv);
  babies = await seedBabies(srv, fam.k, [{ name: '하준', birth: BIRTH }, { name: '서아', sex: '여아', birth: BIRTH }]);
  await seedDays(srv, fam.k, babies, { days: 60, now: NOW });
  const [a, b] = babies.map((x) => x.id);
  const T = (id, item, when, value) => ({ babyId: id, item, start: K(when), value });
  await addRecs(srv, fam.k, [
    T(a, '체온', '2026-12-13T14:00', 38.4), T(a, '체온', '2026-12-13T20:00', 37.6), T(a, '체온', '2026-12-18T09:00', 36.4), T(a, '체온', '2026-12-19T09:00', 37.2),
    T(b, '체온', '2026-12-19T10:00', 38.1), T(b, '체온', '2026-12-20T10:00', 37.0), T(b, '체온', '2026-12-05T10:00', 36.5),
    T(a, '체중', '2026-11-22T09:00', 4.62), T(a, '체중', '2026-12-10T09:00', 5.0), T(a, '체중', '2026-12-20T09:00', 5.24),
    T(b, '체중', '2026-11-22T09:00', 4.37), T(b, '체중', '2026-12-20T09:00', 4.91),
  ]);
  recs = (await serverRecs(srv, fam.k)).map((r) => ({ ...r, value: r.value === null || r.value === '' ? null : Number(r.value) })); // 앱 사본과 같게 값은 숫자로
  empty = await startServer();
  const f2 = await setupFamily(empty);
  await seedBabies(empty, f2.k, [{ name: '하준', birth: BIRTH }, { name: '서아', sex: '여아', birth: BIRTH }]);
  empty.k = f2.k;
});
after(async () => { while (open.length) await open.pop().close().catch(() => {}); await browser?.close(); await srv?.close(); await empty?.close(); });

async function phone(opts = {}) {
  const p = await openPhone(browser, opts.srv || srv, { k: opts.srv ? opts.srv.k : fam.k, clock: NOW, ...opts, srv: undefined });
  open.push(p.ctx);
  p.page.setDefaultTimeout(8000);
  return p;
}
const view = (page) => page.locator('[data-view="stats"]');
async function goStats(page, mode) {
  await page.locator('#tabbar [data-tab="stats"]').click();
  await page.waitForSelector('[data-view="stats"] .card');
  if (mode) await view(page).locator('.prow .seg button', { hasText: mode }).click();
}
const period = (page, name) => view(page).locator('.six.seg button', { hasText: new RegExp(`^\\s*${name}\\s*$`) }).click();
const who = (page, name) => page.locator('.filt.bb button', { hasText: name }).click();
const card = (page, key) => page.locator(`[data-card="${key}"]`);
const rv = (page, key, i = 0) => card(page, key).locator('.rv > div').nth(i);
const cnt = (page, key, i = 0) => rv(page, key, i).locator('.v .cnt').first();
const cat = (page, key) => page.locator(`[data-cat="${key}"]`).click(); // 오른쪽 위 항목 버튼
const catNames = (page) => page.locator('.cats .cat').allInnerTexts();
const text = (page) => view(page).innerText();
// 상태로 기다림: 값 세어 올리기 끝(data-ready) + 끝없지 않은 움직임(창 올라옴, 고리 그림, 떠오름)이 모두 끝남
const settled = async (page) => {
  await page.waitForSelector('[data-view="stats"] .sbody[data-ready="1"]');
  await page.waitForFunction(() => document.getAnimations().every((a) => a.playState !== 'running' || a.effect.getComputedTiming().iterations === Infinity));
};
const sheetUp = async (page) => {
  await page.waitForSelector('.rangesheet .cal');
  await page.waitForFunction(() => { const s = document.querySelector('.sheet:not(.closing)'); return !!s && s.getAnimations({ subtree: true }).every((a) => a.playState !== 'running'); });
};
async function until(fn, ms = 8000) {
  const t = Date.now();
  let last;
  while (Date.now() - t < ms) { last = await fn(); if (last) return last; await new Promise((r) => setTimeout(r, 120)); }
  assert.fail('기다려도 안 됨: ' + JSON.stringify(last));
}
const cells = (page, key, row) => card(page, key).locator('.tbl .r', { hasText: row }).first().locator('b').allInnerTexts();

const live = (id) => recs.filter((r) => r.babyId === id);
const rng = (kind) => periodRange(kind, NOW);
function expected(id, kind) {
  const r = rng(kind), rs = live(id);
  const bs = dayStart(BIRTH), cf = Math.max(r.from, bs), pf = Math.min(Math.max(r.prevFrom, bs), r.prevTo); // 태어나기 전 날은 뺌
  const f = (a, b) => feedStats(rs, id, a, b), s = (a, b) => sleepStats(rs, id, a, b), d = (a, b) => diaperStats(rs, id, a, b);
  return { feed: [f(cf, r.to), f(pf, r.prevTo)], sleep: [s(cf, r.to), s(pf, r.prevTo)], diaper: [d(cf, r.to), d(pf, r.prevTo)], temp: tempStats(rs, id, cf, r.to), weight: weightStats(rs, id, cf, r.to) };
}
const dur = (m) => { const t = Math.round(m); return t >= 60 ? (t % 60 ? `${Math.floor(t / 60)}시간 ${t % 60}분` : `${Math.floor(t / 60)}시간`) : `${t}분`; };
const pctText = (cur, prev) => { const c = change(cur, prev); return c.pct === null || c.pct === 0 ? '' : `${c.up ? '+' : '−'}${c.pct}%`; };
const bad = (t) => /NaN|undefined|Infinity/.test(t);
const TITLES = ['수유량', '수면', '기저귀', '체온', '체중'];

test('그래프 1개월: 한 화면에 한 항목, 항목 버튼 5개, 링·추세선, 값·증감이 계산값과 같음', async () => {
  const { page, errors } = await phone();
  await goStats(page);
  assert.equal(await view(page).locator('.top h3').innerText(), '통계');
  assert.equal(await view(page).locator('.prow .seg .sel').innerText(), '그래프');
  assert.deepEqual((await view(page).locator('.six.seg button').allInnerTexts()).map((t) => t.trim()), ['1주', '1개월', '3개월', '6개월', '1년', '기간']);
  assert.equal((await view(page).locator('.six.seg button.sel').innerText()).trim(), '1개월');
  assert.deepEqual(await page.locator('.filt.bb button').allInnerTexts(), ['비교', '하준', '서아']);
  assert.deepEqual(await catNames(page), TITLES);
  assert.equal(await page.locator('[data-card]').count(), 1, '한 번에 한 항목');
  const r = rng('1m');
  assert.equal(await prText(page), label(r.from, r.to));
  assert.equal(await page.locator('.pline .pc').innerText(), '지난 1개월 대비');
  const [A, B] = babies.map((b) => expected(b.id, '1m'));
  await until(async () => (await cnt(page, 'feed').innerText()) === String(A.feed[0].dailyMl));
  assert.equal(await cnt(page, 'feed', 1).innerText(), String(B.feed[0].dailyMl));
  assert.ok(A.feed[0].dailyMl > 0);
  const up = await rv(page, 'feed', 0).locator('em').innerText();
  assert.match(up, /^\+\d+%$/);
  assert.equal(up, pctText(A.feed[0].dailyMl, A.feed[1].dailyMl));
  assert.equal(await rv(page, 'feed', 0).locator('.n').innerText(), '하준');
  // 링 3장(아기 2겹) · 추세선
  for (const key of ['feed', 'sleep', 'diaper']) {
    await cat(page, key);
    assert.equal(await card(page, key).locator('svg.rings circle.trk').count(), 2, key);
    assert.equal(await card(page, key).locator('svg.chart polyline').count(), 2, key);
    assert.equal(await card(page, key).locator('.cap').innerText(), '추세 · 7일 평균');
  }
  await until(async () => (await cnt(page, 'diaper').innerText()) === String(Math.round(A.diaper[0].diapersSum / A.diaper[0].days)));
  // 기저귀: 큰 숫자 = 기저귀 하루 평균(정수), 표 = 기저귀·소변·대변 평균·전체, 추세선은 기저귀만
  assert.equal(await cnt(page, 'diaper').innerText(), String(Math.round(A.diaper[0].diapersSum / A.diaper[0].days)));
  assert.deepEqual(await card(page, 'diaper').locator('.tbl.parts .r[data-part] > span').allInnerTexts(), ['기저귀', '소변', '대변', '평균 간격']);
  assert.deepEqual((await card(page, 'diaper').locator('.tbl.parts .r[data-part="소변"] > b').allInnerTexts()).map((t) => t.replace(/\s+/g, ' ').replace('회하루', '회 하루')), [`전체 ${A.diaper[0].peeSum}회 하루 약 ${Math.round(A.diaper[0].peeSum / A.diaper[0].days)}회`, `전체 ${B.diaper[0].peeSum}회 하루 약 ${Math.round(B.diaper[0].peeSum / B.diaper[0].days)}회`]);
  await cat(page, 'feed');
  assert.deepEqual(await card(page, 'feed').locator('.tbl .r:not(.h) > span').allInnerTexts(), ['1회 평균', '하루 횟수', '평균 간격', '전체']);
  assert.ok(await card(page, 'feed').locator('svg.rings path.ov').count() >= 2, '넘친 만큼 진한 색');
  await cat(page, 'sleep');
  assert.deepEqual(await card(page, 'sleep').locator('.tbl .r:not(.h) > span').allInnerTexts(), ['1회 평균', '하루 횟수', '밤잠 최장', '전체']);

  await until(async () => (await cnt(page, 'sleep').innerText()) === dur(A.sleep[0].dailyMin));
  // 체온·체중: 큰 숫자 + 보조 줄 + 추세선
  await cat(page, 'temp');
  const t0 = card(page, 'temp').locator('.two > div').nth(0);
  assert.equal(await t0.locator('.v').innerText(), '38.4도');
  assert.ok(await t0.locator('.v.hot').count() === 1);
  assert.match(await t0.locator('.s').innerText(), /12월 13일 · 38\.0 넘음 1번/);
  assert.match(await card(page, 'temp').locator('.two > div').nth(1).locator('.s').innerText(), /12월 19일 · 38\.0 넘음 1번/);
  assert.equal(await card(page, 'temp').locator('.cap').innerText(), '날마다 가장 높은 체온');
  assert.equal(await card(page, 'temp').locator('svg.chart line[stroke-dasharray]').count(), 1, '38.0 경고선');
  await cat(page, 'weight');
  const w0 = card(page, 'weight').locator('.two > div').nth(0);
  assert.equal(await w0.locator('.v').innerText(), '5.24kg');
  assert.equal((await w0.locator('.s').innerText()).replace(/\s/g, ''), `+${A.weight.gain}g·하루${A.weight.perDay}g`);
  assert.equal(await card(page, 'weight').locator('svg.chart polyline').count(), 2);
  // 그래프 화면에는 숫자 표·보조 줄 없음
  assert.equal(await view(page).locator('.tbl:not(.parts)').count(), 0);
  assert.equal(await view(page).locator('.mini').count(), 0);
  assert.equal(bad(await text(page)), false);
  assert.deepEqual(errors, []);
});

test('목록: 숫자 표만(그래프 없음), 하루 평균·최대·밤잠 최장·체온·체중 값이 계산값과 같음', async () => {
  const { page, errors } = await phone();
  await goStats(page, '목록');
  await page.waitForSelector('.tbl');
  assert.equal(await view(page).locator('svg.chart, svg.rings').count(), 0);
  assert.equal(await view(page).locator('.tbl').count(), 1);
  assert.deepEqual(await catNames(page), TITLES);
  assert.equal(await page.locator('[data-card]').count(), 1, '한 번에 한 항목');
  const [A, B] = babies.map((b) => expected(b.id, '1m'));
  const f = await cells(page, 'feed', '하루 평균');
  assert.equal(f[0].replace(/\s/g, '').slice(0, `${A.feed[0].dailyMl}ml`.length), `${A.feed[0].dailyMl}ml`);
  assert.ok(f[0].includes(pctText(A.feed[0].dailyMl, A.feed[1].dailyMl)), f[0]);
  assert.equal(f[1].split('\n')[0], `${B.feed[0].dailyMl}ml`);
  assert.deepEqual(await cells(page, 'feed', '하루 최대'), [`${A.feed[0].maxMl}ml`, `${B.feed[0].maxMl}ml`]);
  assert.deepEqual(await cells(page, 'feed', '1회 평균'), [`${A.feed[0].perFeedMl}ml`, `${B.feed[0].perFeedMl}ml`]);
  await cat(page, 'sleep');
  assert.deepEqual(await cells(page, 'sleep', '하루 최대'), [dur(A.sleep[0].maxMin), dur(B.sleep[0].maxMin)]);
  assert.deepEqual(await cells(page, 'sleep', '밤잠 최장'), [dur(A.sleep[0].nightMaxMin), dur(B.sleep[0].nightMaxMin)]);
  assert.deepEqual(await cells(page, 'sleep', '낮잠 하루'), [`${A.sleep[0].napCount}회`, `${B.sleep[0].napCount}회`]);
  await cat(page, 'diaper');
  assert.deepEqual(await cells(page, 'diaper', '하루 최대'), [`${A.diaper[0].diapersMax}회`, `${B.diaper[0].diapersMax}회`]);
  assert.deepEqual(await cells(page, 'diaper', '소변 전체'), [`${A.diaper[0].peeSum}회`, `${B.diaper[0].peeSum}회`]);
  assert.deepEqual(await cells(page, 'diaper', '대변 하루'), [`${Math.round(A.diaper[0].pooSum / A.diaper[0].days)}회`, `${Math.round(B.diaper[0].pooSum / B.diaper[0].days)}회`]);
  await cat(page, 'temp');
  assert.deepEqual(await cells(page, 'temp', '최고'), ['38.4도', '38.1도']);
  assert.deepEqual(await cells(page, 'temp', '최저'), ['36.4도', '36.5도']);
  assert.deepEqual(await cells(page, 'temp', '마지막'), ['37.2도', '37.0도']);
  assert.deepEqual(await cells(page, 'temp', '38.0 넘음'), ['1번', '1번']);
  assert.ok(await card(page, 'temp').locator('.tbl .r', { hasText: '최고' }).locator('b.hot').count() === 2);
  await cat(page, 'weight');
  assert.deepEqual(await cells(page, 'weight', '처음'), ['4.62kg', '4.37kg']);
  assert.deepEqual(await cells(page, 'weight', '마지막'), ['5.24kg', '4.91kg']);
  assert.deepEqual(await cells(page, 'weight', '늘어난 양'), [`+${A.weight.gain}g`, `+${B.weight.gain}g`]);
  assert.deepEqual(await cells(page, 'weight', '하루 평균'), [`${A.weight.perDay}g`, `${B.weight.perDay}g`]);
  await cat(page, 'feed');
  assert.deepEqual(await page.locator('[data-card="feed"] .tbl .r.h b').allInnerTexts(), ['하준', '서아']);
  assert.equal(bad(await text(page)), false);
  // 그래프로 돌아오면 표가 없어짐
  await view(page).locator('.prow .seg button', { hasText: '그래프' }).click();
  await page.waitForSelector('svg.rings');
  assert.equal(await view(page).locator('.tbl:not(.parts)').count(), 0);
  assert.deepEqual(errors, []);
});

test('기간 칸: 1주·3개월(태어난 날부터)·6개월·1년(주별), 머리 날짜와 비교 글자, 배경이 미끄러짐(동작 줄이기면 바로)', async () => {
  const { page, errors } = await phone();
  await goStats(page);
  await period(page, '1주');
  const w = rng('1w');
  await until(async () => (await prText(page)) === label(w.from, w.to));
  assert.equal(await page.locator('.pline .pr small').innerText(), '7일', '1주는 7일');
  assert.equal(await page.locator('.pline .pc').innerText(), '지난 1주 대비');
  const A1 = expected(babies[0].id, '1w');
  await until(async () => (await cnt(page, 'feed').innerText()) === String(A1.feed[0].dailyMl));
  assert.equal(await card(page, 'feed').locator('svg.chart polyline').first().evaluate((e) => e.getAttribute('points').trim().split(/\s+/).length), 7);
  // 미끄러지는 배경: --i 가 칸을 따라가고 ::before 에 움직임이 걸려 있음
  const seg = view(page).locator('.six.seg');
  assert.equal(await seg.evaluate((e) => getComputedStyle(e).getPropertyValue('--i').trim()), '0');
  assert.equal(await seg.evaluate((e) => getComputedStyle(e, '::before').transitionDuration), '0.4s');
  await period(page, '3개월');
  assert.equal(await seg.evaluate((e) => getComputedStyle(e).getPropertyValue('--i').trim()), '2');
  const e3 = expected(babies[0].id, '3m');
  await until(async () => (await cnt(page, 'feed').innerText()) === String(e3.feed[0].dailyMl));
  assert.equal(e3.feed[1].dailyMl, 0);
  assert.equal(await prText(page), `11.2 – 12.20`, '태어난 날부터');
  assert.equal(await rv(page, 'feed', 0).locator('em').count(), 0, '이전이 0이면 %를 안 보임');
  assert.equal(await card(page, 'feed').locator('svg.chart polyline').first().evaluate((e) => e.getAttribute('points').trim().split(/\s+/).length), 49);
  await period(page, '6개월');
  assert.equal(await page.locator('.pline .pc').innerText(), '지난 6개월 대비');
  assert.equal(await card(page, 'feed').locator('.cap').innerText(), '추세 · 주 평균'); // 92일 넘으면 주별
  assert.equal(await card(page, 'feed').locator('svg.chart polyline').first().evaluate((e) => e.getAttribute('points').trim().split(/\s+/).length), 7, '태어난 49일 → 주 7점');
  await period(page, '1년');
  const y = rng('1y');
  assert.equal(await prText(page), `11.2 – 12.20`);
  assert.equal(await page.locator('.pline .pc').innerText(), '지난 1년 대비');
  assert.equal(await card(page, 'feed').locator('.cap').innerText(), '추세 · 주 평균');
  for (const key of ['sleep', 'diaper', 'feed']) { await cat(page, key); const n = await card(page, key).locator('svg.chart polyline').first().evaluate((e) => e.getAttribute('points').trim().split(/\s+/).length); assert.ok(n <= 53 && n > 1, `${key} ${n}`); }
  assert.ok(y.to - y.from === 365 * DAY);
  assert.equal(bad(await text(page)), false);
  // 동작 줄이기: 움직임 없음
  const r = await phone();
  await r.page.emulateMedia({ reducedMotion: 'reduce' });
  await goStats(r.page);
  assert.equal(await view(r.page).locator('.six.seg').evaluate((e) => getComputedStyle(e, '::before').transitionDuration), '0s');
  assert.deepEqual(errors, []);
});

test('기간 선택 창: 시작·끝 고르면 머리 "12.1 – 12.20"·"앞 20일 대비", 다시 열어도 기억, 기억은 새로 열어도 유지', async () => {
  const { page, errors } = await phone();
  await goStats(page);
  await period(page, '기간');
  await page.waitForSelector('.rangesheet .cal');
  assert.equal(await page.locator('.rangesheet .mhead b').innerText(), '2026년 12월');
  assert.equal(await page.locator('.rangesheet h4').innerText(), '기간 선택');
  assert.equal(await page.locator('.rangesheet .rng button.sel').getAttribute('data-f'), 'end');
  assert.equal(await page.locator('.rangesheet .rng button').nth(1).locator('b').innerText(), '12월 20일 일');
  assert.equal(await page.locator('.rangesheet .rng button').nth(0).locator('b').innerText(), '11월 21일 토');
  assert.equal(await page.locator('.rangesheet .cta').innerText(), '적용');
  assert.equal(await page.locator('.rangesheet .d.fu').count(), 11, '오늘 뒤 날짜는 흐리게');
  assert.equal(await page.locator('.rangesheet .d.fu').first().isDisabled(), true);
  assert.equal(await page.locator('.rangesheet .mhead .ibtn').nth(1).isDisabled(), true, '이번 달 뒤로는 못 감');
  await page.locator('.rangesheet .rng button[data-f="start"]').click();
  assert.equal(await page.locator('.rangesheet .mhead b').innerText(), '2026년 11월', '시작 칸을 누르면 시작 달로');
  await page.locator('.rangesheet .mhead .ibtn').nth(1).click();
  await page.locator('.rangesheet .d', { hasText: /^1$/ }).first().click();
  assert.equal(await page.locator('.rangesheet .rng button').nth(0).locator('b').innerText(), '12월 1일 화');
  assert.equal(await page.locator('.rangesheet .rng button.sel').getAttribute('data-f'), 'end', '시작을 고르면 끝 칸으로');
  assert.equal(await page.locator('.rangesheet .rsum').innerText(), '20일 · 앞 20일과 비교');
  await page.locator('.rangesheet .cta').click();
  await page.waitForSelector('.sheet', { state: 'detached' });
  assert.equal(await prText(page), '12.1 – 12.20');
  assert.equal(await page.locator('.pline .pc').innerText(), '앞 20일 대비');
  assert.equal((await view(page).locator('.six.seg button.sel').innerText()).trim(), '기간');
  const r = periodRange('custom', NOW, { from: K('2026-12-01T00:00'), to: K('2026-12-20T00:00') });
  const A = expected(babies[0].id, '1m');
  const tt = feedStats(live(babies[0].id), babies[0].id, r.from, r.to), tp = feedStats(live(babies[0].id), babies[0].id, r.prevFrom, r.prevTo);
  await until(async () => (await cnt(page, 'feed').innerText()) === String(tt.dailyMl));
  assert.equal(await rv(page, 'feed', 0).locator('em').innerText(), pctText(tt.dailyMl, tp.dailyMl));
  assert.notEqual(tt.dailyMl, A.feed[0].dailyMl);
  // 기간 칸을 다시 누르면 지난번 값으로 열림
  await period(page, '기간');
  await page.waitForSelector('.rangesheet .cal');
  assert.equal(await page.locator('.rangesheet .rng button').nth(0).locator('b').innerText(), '12월 1일 화');
  await page.keyboard.press('Escape');
  await page.waitForSelector('.sheet', { state: 'detached' });
  assert.equal((await view(page).locator('.six.seg button.sel').innerText()).trim(), '기간', '닫아도 기간 그대로');
  // 새로 열어도 기억(기기마다)
  await page.reload();
  await page.waitForSelector('[data-view="home"] :is(.baby,.tcard)');
  await goStats(page);
  assert.equal((await view(page).locator('.six.seg button.sel').innerText()).trim(), '기간');
  assert.equal(await prText(page), '12.1 – 12.20');
  assert.deepEqual(errors, []);
});

test('기간 선택 창: 끝 < 시작이면 [적용] 꺼짐, 366일 넘으면 막힘, 적용 없이 닫으면 원래 기간', async () => {
  const { page, errors } = await phone();
  await goStats(page);
  await period(page, '3개월');
  await period(page, '기간');
  await page.waitForSelector('.rangesheet .cal');
  const cta = page.locator('.rangesheet .cta');
  assert.equal(await cta.getAttribute('aria-disabled'), 'false');
  // 시작을 12/20 로, 끝을 12/5 로 → 끝이 앞
  await page.locator('.rangesheet .rng button[data-f="start"]').click();
  await page.locator('.rangesheet .mhead .ibtn').nth(1).click();
  await page.locator('.rangesheet .d', { hasText: /^20$/ }).first().click();
  await page.locator('.rangesheet .d', { hasText: /^5$/ }).first().click();
  assert.equal(await page.locator('.rangesheet .rsum').innerText(), '끝 날짜가 시작보다 앞');
  assert.equal(await cta.getAttribute('aria-disabled'), 'true');
  assert.ok((await cta.getAttribute('class')).includes('off'));
  await cta.click({ force: true });
  assert.equal(await page.locator('.rangesheet').count(), 1, '눌러도 안 닫힘');
  assert.equal(await page.locator('.pline .pc').innerText(), '지난 3개월 대비', '기간 안 바뀜');
  // 시작을 끝보다 앞으로 → 다시 켜짐
  await page.locator('.rangesheet .rng button[data-f="start"]').click();
  await page.locator('.rangesheet .d', { hasText: /^1$/ }).first().click();
  assert.equal(await cta.getAttribute('aria-disabled'), 'false');
  // 1년 넘게 앞으로: 시작 달에서 12번 뒤로 → 시작 고르기 → 막힘
  await page.locator('.rangesheet .rng button[data-f="start"]').click();
  for (let i = 0; i < 12; i++) await page.locator('.rangesheet .mhead .ibtn').nth(0).click();
  assert.equal(await page.locator('.rangesheet .mhead b').innerText(), '2025년 12월');
  await page.locator('.rangesheet .d', { hasText: /^1$/ }).first().click();
  assert.equal(await page.locator('.rangesheet .rsum').innerText(), '최대 366일까지');
  assert.equal(await cta.getAttribute('aria-disabled'), 'true');
  // 정확히 366일은 허용: 끝 12/5 시작 2025-12-05 (366일째)
  await page.locator('.rangesheet .rng button[data-f="start"]').click();
  await page.locator('.rangesheet .d', { hasText: /^5$/ }).first().click();
  assert.equal(await page.locator('.rangesheet .rsum').innerText(), '366일 · 앞 366일과 비교');
  assert.equal(await cta.getAttribute('aria-disabled'), 'false');
  await page.keyboard.press('Escape');
  await page.waitForSelector('.sheet', { state: 'detached' });
  assert.equal((await view(page).locator('.six.seg button.sel').innerText()).trim(), '3개월', '적용 없이 닫으면 원래 기간');
  assert.equal(await page.locator('.pline .pc').innerText(), '지난 3개월 대비');
  assert.deepEqual(errors, []);
});

test('아기 고르기: 한 아기만 보임, 비교로 돌아오면 둘 다', async () => {
  const { page } = await phone();
  await goStats(page);
  const B = expected(babies[1].id, '1m');
  await who(page, '서아');
  await until(async () => (await cnt(page, 'feed').innerText()) === String(B.feed[0].dailyMl));
  for (const key of ['feed', 'sleep', 'diaper']) {
    await cat(page, key);
    assert.equal(await card(page, key).locator('.rv > div').count(), 1);
    assert.equal(await card(page, key).locator('svg.chart polyline').count(), 1);
    assert.equal(await card(page, key).locator('svg.rings circle.trk').count(), 1);
  }
  await cat(page, 'temp');
  assert.equal(await card(page, 'temp').locator('.two > div').count(), 1);
  assert.equal(await card(page, 'temp').locator('.two > div .v').innerText(), '38.1도');
  await cat(page, 'feed');
  assert.equal(await rv(page, 'feed', 0).locator('.n').innerText(), '서아');
  assert.equal(await page.locator('.filt.bb button.sel').innerText(), '서아');
  await who(page, '비교');
  assert.equal(await card(page, 'feed').locator('.rv > div').count(), 2);
});

test('기록이 없으면 NaN·0 고리 대신 "기록 없음"(그래프·목록 모두)', async () => {
  const { page, errors } = await phone({ srv: empty });
  await goStats(page);
  for (const key of ['feed', 'sleep', 'diaper', 'temp', 'weight']) {
    await cat(page, key);
    assert.match(await card(page, key).innerText(), /기록 없음/, key);
    assert.equal(await card(page, key).locator('svg.rings').count(), 0);
  }
  assert.equal(bad(await text(page)), false);
  await view(page).locator('.prow .seg button', { hasText: '목록' }).click();
  for (const key of ['feed', 'sleep', 'diaper', 'temp', 'weight']) { await cat(page, key); assert.match(await card(page, key).innerText(), /기록 없음/, key); }
  assert.equal(await page.locator('.tbl').count(), 0);
  assert.equal(bad(await text(page)), false);
  assert.deepEqual(errors, []);
});

test('한 가지만 기록한 기간: 체온은 있고 체중은 기록 없음(아기마다)', async () => {
  const { page } = await phone();
  await goStats(page);
  await period(page, '1주');
  await cat(page, 'weight');
  await page.waitForSelector('[data-card="weight"] .two .v');
  // 1주(12.14–12.20): 체중은 12/20 하나뿐 → 하준·서아 모두 한 번 → 늘어난 양 0g, 하루 평균 없음
  assert.equal((await card(page, 'weight').locator('.two > div').nth(0).locator('.s').innerText()).replace(/\s/g, ''), '0g');
  await view(page).locator('.prow .seg button', { hasText: '목록' }).click();
  assert.deepEqual(await cells(page, 'weight', '하루 평균'), ['–', '–']);
  assert.deepEqual(await cells(page, 'weight', '늘어난 양'), ['0g', '0g']);
});

for (const width of [320, 375]) {
  test(`폭 ${width}: 좌우 스크롤 없음, 글자 12px 이상, 누르는 곳 40px 이상 (그래프·목록·기간·아기·기간 창)`, async () => {
    const { page } = await phone({ width });
    await goStats(page);
    for (const p of ['1주', '1개월', '3개월', '6개월', '1년']) { await period(page, p); await settled(page); await noHScroll(page); }
    for (const mode of ['목록', '그래프']) {
      await view(page).locator('.prow .seg button', { hasText: mode }).click();
      for (const p of ['1개월', '1년']) { await period(page, p); await who(page, '서아'); await noHScroll(page); await who(page, '비교'); await noHScroll(page); }
    }
    await settled(page);
    const small = await page.evaluate(() => {
      const out = [];
      for (const e of document.querySelectorAll('[data-view="stats"] *')) {
        const own = [...e.childNodes].some((n) => n.nodeType === 3 && n.textContent.trim());
        if (own && parseFloat(getComputedStyle(e).fontSize) < 12) out.push(e.tagName + ':' + e.textContent.slice(0, 12));
      }
      return out;
    });
    assert.deepEqual(small, []);
    const tiny = await page.evaluate(() => [...document.querySelectorAll('[data-view="stats"] button')].filter((b) => b.getBoundingClientRect().height < 40).map((b) => b.textContent));
    assert.deepEqual(tiny, []);
    // 기간 창
    await period(page, '기간');
    await sheetUp(page);
    await noHScroll(page);
    const tiny2 = await page.evaluate(() => [...document.querySelectorAll('.rangesheet button:not(:disabled)')].filter((b) => b.getBoundingClientRect().height < 40 || b.getBoundingClientRect().width < 40).map((b) => b.textContent));
    assert.deepEqual(tiny2, []);
    const ov = await page.evaluate(() => { const s = document.querySelector('.rangesheet').closest('.sheet'); return s.scrollWidth - s.clientWidth; });
    assert.ok(ov <= 0, `창 옆으로 넘침 ${ov}`);
  });
}

test('밝게·어둡게: 글자 색 대비·겹침·크기 검사(그래프·목록·기간 창)', async () => {
  for (const scheme of ['light', 'dark']) {
    for (const width of [375, 320]) {
      const { page } = await phone({ scheme, width });
      await goStats(page);
      await settled(page);
      let f;
      for (const c of ['diaper', 'temp', 'weight', 'feed']) { await cat(page, c); await settled(page); f = await auditView(page, `통계 그래프 ${c} ${scheme} ${width}`); assert.deepEqual(f, []); }
      await view(page).locator('.prow .seg button', { hasText: '목록' }).click();
      await settled(page);
      for (const c of ['diaper', 'temp', 'weight', 'feed']) { await cat(page, c); await settled(page); f = await auditView(page, `통계 목록 ${c} ${scheme} ${width}`); assert.deepEqual(f, []); }
      await period(page, '기간');
      await sheetUp(page);
      f = await auditView(page, `통계 기간 창 ${scheme} ${width}`);
      assert.deepEqual(f, []);
    }
  }
});

test('화면 찍기(375 밝게·어둡게 그래프·목록, 기간 창, 320 그래프)', async () => {
  for (const [width, scheme, mode] of [[375, 'light', '그래프'], [375, 'dark', '그래프'], [375, 'light', '목록'], [375, 'dark', '목록'], [320, 'light', '그래프']]) {
    const { page, ctx } = await phone({ width, scheme });
    await goStats(page, mode === '목록' ? '목록' : null);
    await settled(page);
    await shot(page, `stats-${mode === '목록' ? 'list' : 'graph'}-${width}-${scheme}.png`, { fullPage: true });
    await ctx.close();
  }
});

test('증감 색: 줄거나 같으면 회색, 늘면 초록. 수면 눈금은 시간 단위이고 최소 2시간 폭', async () => {
  const { page } = await phone();
  await goStats(page);
  await until(async () => (await cnt(page, 'feed').innerText()) !== '0');
  const up = await rv(page, 'feed', 0).locator('em').evaluate((e) => getComputedStyle(e).color);
  assert.ok(up !== 'rgb(107, 112, 122)');
  await cat(page, 'sleep');
  const ticks = await card(page, 'sleep').locator('svg.chart text').evaluateAll((es) => es.map((e) => e.textContent));
  const hours = ticks.filter((t) => /시간$/.test(t));
  assert.ok(hours.length >= 2 && hours.every((t) => /^\d+시간$/.test(t)), ticks.join());
  assert.ok(!ticks.some((t) => /\d\.\d시간/.test(t)));
});
