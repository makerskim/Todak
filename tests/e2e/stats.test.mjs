// 통계 탭: 사용자처럼 누르기. 60일치 기록을 한 번 넣고, 화면 숫자를 시험 안에서 stats.js 로 다시 계산한 값과 견줌.
import test, { before, after } from 'node:test';
import assert from 'node:assert/strict';
import { mkdirSync } from 'node:fs';
import { chromium } from './pw.mjs';
import { startServer } from './server.mjs';
import { setupFamily, seedBabies, serverRecs, openPhone, noHScroll } from './helpers.mjs';
import { seedDays } from './seed.mjs';
import { periodRange, feedStats, sleepStats, diaperStats, daily, change } from '../../app/js/stats.js';
import { durText, kstParts, dayStart } from '../../app/js/time.js';

const SHOTS = '/tmp/claude-0/s/454356523940/scratchpad/';
mkdirSync(SHOTS, { recursive: true });
const K = (s) => Date.parse(s + '+09:00');
const NOW = K('2026-12-20T21:40');
const BIRTH = Date.UTC(2026, 10, 1, 15);
const pad = (n) => String(n).padStart(2, '0');
const dot = (ms) => { const p = kstParts(ms); return `${pad(p.m)}.${pad(p.d)}`; };

let browser, srv, fam, babies, recs, empty;
const open = [];
before(async () => {
  browser = await chromium.launch();
  srv = await startServer();
  fam = await setupFamily(srv);
  babies = await seedBabies(srv, fam.k, [{ name: '하준', birth: BIRTH }, { name: '서아', sex: '여아', birth: BIRTH }]);
  await seedDays(srv, fam.k, babies, { days: 60, now: NOW });
  recs = await serverRecs(srv, fam.k);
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
async function goStats(page, mode) {
  await page.locator('#tabbar [data-tab="stats"]').click();
  await page.waitForSelector('[data-view="stats"] .card');
  if (mode) await page.locator('[data-view="stats"] .seg button', { hasText: mode }).click();
}
const period = (page, name) => page.locator('.filt.per button', { hasText: new RegExp(`^${name}$`) }).click();
const who = (page, name) => page.locator('.filt.bb button', { hasText: name }).click();
const card = (page, key) => page.locator(`[data-card="${key}"]`);
const cnt = (page, key, i = 0) => card(page, key).locator('.rv > div').nth(i).locator('.v .cnt').first();
const exp = (page, key, i) => card(page, key).locator('.rv > div').nth(i);
async function until(fn, ms = 8000) {
  const t = Date.now();
  let last;
  while (Date.now() - t < ms) { last = await fn(); if (last) return last; await new Promise((r) => setTimeout(r, 120)); }
  assert.fail('기다려도 안 됨: ' + JSON.stringify(last));
}


const live = (id) => recs.filter((r) => r.babyId === id);
const rng = (kind) => periodRange(kind, NOW);
function expected(id, kind) {
  const r = rng(kind), rs = live(id);
  const bs = dayStart(BIRTH), cf = Math.max(r.from, bs), pf = Math.min(Math.max(r.prevFrom, bs), r.prevTo); // 태어나기 전 날은 뺌
  const f = (a, b) => feedStats(rs, id, a, b), s = (a, b) => sleepStats(rs, id, a, b), d = (a, b) => diaperStats(rs, id, a, b);
  return { feed: [f(cf, r.to), f(pf, r.prevTo)], sleep: [s(cf, r.to), s(pf, r.prevTo)], diaper: [d(cf, r.to), d(pf, r.prevTo)] };
}
const dur = (m) => { const t = Math.round(m); return t >= 60 ? (t % 60 ? `${Math.floor(t / 60)}시간 ${t % 60}분` : `${Math.floor(t / 60)}시간`) : `${t}분`; };
const pctText = (cur, prev) => { const c = change(cur, prev); return c.pct === null ? '' : `${c.up ? '+' : '−'}${c.pct}%`; };
const hmm = (m) => `${Math.floor(m / 60)}:${pad(m % 60)}`;

test('그래프 1개월: 3장의 카드, 하준 하루 수유량·증감이 계산값과 같음, 아기별 고리, 추세선, 보조 줄', async () => {
  const { page, errors } = await phone();
  await goStats(page);
  assert.equal(await page.locator('[data-view="stats"] .top h3').innerText(), '통계');
  assert.equal(await page.locator('.seg .sel').innerText(), '그래프');
  assert.deepEqual(await page.locator('.filt.per button').allInnerTexts(), ['하루', '1개월', '3개월', '6개월', '1년']);
  assert.equal(await page.locator('.filt.per button.sel').innerText(), '1개월');
  assert.deepEqual(await page.locator('.filt.bb button').allInnerTexts(), ['비교', '하준', '서아']);
  assert.deepEqual(await page.locator('[data-card] .ch').evaluateAll((es) => es.map((e) => e.firstChild && e.textContent.replace(/\d\d\.\d\d.*$/, '').trim())), ['하루 수유량', '하루 수면', '하루 기저귀']);
  const r = rng('1m');
  assert.equal(await card(page, 'feed').locator('.ch small').innerText(), `${dot(r.from)} – ${dot(r.to - 1)}`);
  const [A, B] = babies.map((b) => expected(b.id, '1m'));
  await until(async () => (await cnt(page, 'feed').innerText()) === String(A.feed[0].dailyMl));
  assert.equal(await cnt(page, 'feed', 1).innerText(), String(B.feed[0].dailyMl));
  assert.ok(A.feed[0].dailyMl > 0);
  const up = await exp(page, 'feed', 0).locator('em').innerText();
  assert.match(up, /^\+\d+%$/);
  assert.equal(up, pctText(A.feed[0].dailyMl, A.feed[1].dailyMl));
  assert.equal(await exp(page, 'feed', 1).locator('em').innerText(), pctText(B.feed[0].dailyMl, B.feed[1].dailyMl));
  assert.equal(await exp(page, 'feed', 0).locator('.n').innerText(), '하준');
  // 고리 2겹(바탕 + 한 바퀴 + 넘친 곳), 추세선 2줄(아기마다 하나)
  assert.equal(await card(page, 'feed').locator('svg.rings circle.trk').count(), 2);
  assert.ok(await card(page, 'feed').locator('svg.rings path.ov').count() >= 2, '넘친 만큼 진한 색');
  assert.equal(await card(page, 'feed').locator('svg.chart polyline').count(), 2);
  assert.equal(await card(page, 'feed').locator('.sub2').innerText(), '추세 · 7일 평균');
  // 보조 줄 4개, 지난달 글자
  const mini = await card(page, 'feed').locator('.mini').evaluateAll((es) => es.map((e) => e.children[0].textContent));
  assert.deepEqual(mini, ['수유 간격', '1회 양', '하루 횟수', '모유 시간']);
  const miniTxt = await card(page, 'feed').locator('.mini').nth(0).innerText();
  assert.ok(miniTxt.includes('지난달 ' + dur(A.feed[1].gapMin)), miniTxt);
  assert.ok(miniTxt.includes(dur(A.feed[0].gapMin)), miniTxt);
  const per = await card(page, 'feed').locator('.mini').nth(1).innerText();
  assert.ok(per.includes(`${A.feed[0].perFeedMl}ml`) && per.includes(`지난달 ${A.feed[1].perFeedMl}ml`), per);
  const cntTxt = await card(page, 'feed').locator('.mini').nth(2).innerText();
  assert.ok(cntTxt.includes(`${A.feed[0].perDay}회`), cntTxt);
  // 수면 카드
  assert.equal(await cnt(page, 'sleep').innerText(), dur(A.sleep[0].dailyMin).replace(/ /g, ' '));
  const sm = await card(page, 'sleep').locator('.mini').evaluateAll((es) => es.map((e) => e.children[0].textContent));
  assert.deepEqual(sm, ['밤 최장', '낮잠']);
  const night = await card(page, 'sleep').locator('.mini').nth(0).innerText();
  assert.ok(night.includes(dur(A.sleep[0].longestNightMin)) && night.includes('지난달 ' + dur(A.sleep[1].longestNightMin)), night);
  const nap = await card(page, 'sleep').locator('.mini').nth(1).innerText();
  assert.ok(nap.includes(`${A.sleep[0].napCount}회`) && nap.includes(dur(A.sleep[0].napMin)), nap);
  // 기저귀 카드
  const tot = Math.round((A.diaper[0].pee + A.diaper[0].poo) * 10) / 10;
  assert.equal(await cnt(page, 'diaper').innerText(), String(tot));
  const dm = await card(page, 'diaper').locator('.mini').evaluateAll((es) => es.map((e) => e.children[0].textContent));
  assert.deepEqual(dm, ['소변', '대변']);
  assert.ok((await card(page, 'diaper').locator('.mini').nth(0).innerText()).includes(`${A.diaper[0].pee}회`));
  assert.ok((await card(page, 'diaper').locator('.mini').nth(1).innerText()).includes(`${A.diaper[0].poo}회`));
  assert.equal(await page.locator('[data-view="stats"]').innerText().then((t) => /NaN|undefined|Infinity/.test(t)), false);
  assert.deepEqual(errors, []);
});

test('숫자가 0에서 세어 올라가 1초쯤 뒤 최종값, 동작 줄이기면 바로 최종값', async () => {
  const { page } = await phone();
  await goStats(page);
  await until(async () => (await cnt(page, 'feed').innerText()) !== '0');
  const fin3 = String(expected(babies[0].id, '3m').feed[0].dailyMl);
  // 누르는 그 순간(같은 틱)에는 아직 0
  const first = await page.evaluate(() => {
    [...document.querySelectorAll('.filt.per button')].find((b) => b.textContent === '3개월').click();
    return document.querySelector('[data-card="feed"] .rv > div .v .cnt').textContent;
  });
  assert.equal(first, '0');
  await page.waitForTimeout(350);
  const mid = Number(await cnt(page, 'feed').innerText());
  assert.ok(mid > 0 && mid < Number(fin3), `중간 ${mid} / ${fin3}`);
  await until(async () => (await cnt(page, 'feed').innerText()) === fin3, 2500);
  // 동작 줄이기
  const r = await phone();
  await r.page.emulateMedia({ reducedMotion: 'reduce' });
  await goStats(r.page);
  const got = await r.page.evaluate(() => {
    [...document.querySelectorAll('.filt.per button')].find((b) => b.textContent === '3개월').click();
    return document.querySelector('[data-card="feed"] .rv > div .v .cnt').textContent;
  });
  assert.equal(got, fin3);
});

test('기간 바꾸기: 3개월은 지난 기간 기록이 없어 증감 글자 없음, 6개월·1년은 주별 점 ≤ 53', async () => {
  const { page, errors } = await phone();
  await goStats(page);
  await period(page, '3개월');
  const e3 = expected(babies[0].id, '3m');
  await until(async () => (await cnt(page, 'feed').innerText()) === String(e3.feed[0].dailyMl));
  assert.equal(e3.feed[1].dailyMl, 0);
  // 태어난 지 49일: 하루 수유량 = 49일 동안의 합 ÷ 49 (태어나기 전 42일을 0으로 세지 않음)
  const mlSum = live(babies[0].id).filter((x) => x.item === '분유' && x.start >= dayStart(BIRTH)).reduce((a, x) => a + x.ml, 0);
  assert.equal(e3.feed[0].dailyMl, Math.round(mlSum / 49));
  assert.equal(await card(page, 'feed').locator('.ch small').innerText(), `11.02 – 12.20`);
  assert.equal(await card(page, 'feed').locator('svg.chart polyline').first().evaluate((e) => e.getAttribute('points').trim().split(/\s+/)[0].split(',')[0]).then((x) => Number(x) < 60), true, '추세선이 0 바닥에서 시작하지 않음');
  assert.equal(await exp(page, 'feed', 0).locator('em').count(), 0, '이전이 0이면 %를 안 보임');
  assert.ok((await card(page, 'feed').locator('.mini').nth(0).innerText()).includes('지난 3개월'));
  const pts = (key) => card(page, key).locator('svg.chart polyline').first().getAttribute('points').then((p) => p.trim().split(/\s+/).length);
  assert.equal(await pts('feed'), 49, '태어난 날(D+49)부터');
  await period(page, '6개월');
  assert.ok((await card(page, 'feed').locator('.mini').nth(0).innerText()).includes('지난 6개월'));
  assert.equal(await pts('feed'), 7);
  await period(page, '1년');
  assert.ok((await card(page, 'feed').locator('.mini').nth(0).innerText()).includes('지난해'));
  for (const key of ['feed', 'sleep', 'diaper']) { const n = await pts(key); assert.ok(n <= 53 && n > 1, `${key} ${n}`); }
  const r = rng('1y');
  assert.equal(await card(page, 'feed').locator('.ch small').innerText(), `${dot(dayStart(BIRTH))} – ${dot(r.to - 1)}`);
  assert.deepEqual(errors, []);
});

test('아기 고르기: 한 아기만 보임, 비교로 돌아오면 둘 다', async () => {
  const { page } = await phone();
  await goStats(page);
  const B = expected(babies[1].id, '1m');
  await who(page, '서아');
  await until(async () => (await cnt(page, 'feed').innerText()) === String(B.feed[0].dailyMl));
  for (const key of ['feed', 'sleep', 'diaper']) {
    assert.equal(await card(page, key).locator('.rv > div').count(), 1);
    assert.equal(await card(page, key).locator('svg.chart polyline').count(), 1);
    assert.equal(await card(page, key).locator('svg.rings circle.trk').count(), 1);
  }
  assert.equal(await exp(page, 'feed', 0).locator('.n').innerText(), '서아');
  assert.equal(await page.locator('.filt.bb button.sel').innerText(), '서아');
  await who(page, '비교');
  assert.equal(await card(page, 'feed').locator('.rv > div').count(), 2);
});

test('하루: 오늘 값을 최근 7일 평균과 견줌', async () => {
  const { page } = await phone();
  await goStats(page);
  await period(page, '하루');
  const r = rng('day');
  const A = expected(babies[0].id, 'day');
  await until(async () => (await cnt(page, 'feed').innerText()) === String(A.feed[0].dailyMl));
  assert.ok(A.feed[0].dailyMl > 0);
  assert.equal(await card(page, 'feed').locator('.ch small').innerText(), dot(r.from));
  assert.equal(await exp(page, 'feed', 0).locator('em').innerText(), pctText(A.feed[0].dailyMl, A.feed[1].dailyMl));
  assert.ok((await card(page, 'feed').locator('.mini').nth(0).innerText()).includes('최근 7일'));
  assert.equal(await card(page, 'feed').locator('svg.chart polyline').count(), 2);
});

test('목록: 날짜별 표(최근이 위), 줄 수 = 기간의 날 수, 값이 daily 와 같음, 한 아기만 고르면 열이 줄어듦', async () => {
  const { page, errors } = await phone();
  await goStats(page, '목록');
  await page.waitForSelector('table.stbl');
  const r = rng('1m');
  const trs = page.locator('table.stbl tbody tr');
  assert.equal(await trs.count(), 30);
  const dates = await trs.locator('th').allInnerTexts();
  assert.equal(dates[0], dot(r.to - 1));
  assert.equal(dates[29], dot(r.from));
  const [a, b] = babies.map((x) => x.id);
  const series = (id, m) => daily(live(id), id, r.from, r.to, m);
  const cells = await trs.nth(0).locator('td').allInnerTexts();
  const lastOf = (id, m) => series(id, m).at(-1).value;
  assert.deepEqual(cells, [String(lastOf(a, 'ml')), hmm(lastOf(a, 'sleep')), String(lastOf(a, 'diapers')), String(lastOf(b, 'ml')), hmm(lastOf(b, 'sleep')), String(lastOf(b, 'diapers'))]);
  const row5 = await trs.nth(5).locator('td').allInnerTexts();
  assert.equal(row5[0], String(series(a, 'ml').at(-6).value));
  assert.deepEqual(await page.locator('table.stbl thead th[data-baby]').allInnerTexts(), ['하준', '서아']);
  await who(page, '서아');
  assert.equal(await trs.count(), 30);
  assert.equal(await trs.nth(0).locator('td').count(), 3);
  assert.equal(await trs.nth(0).locator('td').first().innerText(), String(lastOf(b, 'ml')));
  assert.deepEqual(await page.locator('table.stbl thead th[data-baby]').allInnerTexts(), ['서아']);
  await period(page, '3개월');
  assert.equal(await trs.count(), 91);
  await period(page, '하루');
  assert.equal(await trs.count(), 7);
  assert.deepEqual(errors, []);
});

test('기록이 없으면 NaN·0 고리 대신 기록 없음', async () => {
  const { page, errors } = await phone({ srv: empty });
  await goStats(page);
  for (const key of ['feed', 'sleep', 'diaper']) {
    assert.match(await card(page, key).innerText(), /기록 없음/);
    assert.equal(await card(page, key).locator('svg.rings').count(), 0);
  }
  assert.equal(await page.locator('[data-view="stats"]').innerText().then((t) => /NaN|undefined|Infinity/.test(t)), false);
  await goStats(page, '목록');
  assert.match(await page.locator('[data-view="stats"]').innerText(), /기록 없음/);
  assert.equal(await page.locator('table.stbl tbody tr').count(), 0);
  assert.deepEqual(errors, []);
});

for (const width of [320, 375]) {
  test(`폭 ${width}: 좌우 스크롤 없음, 글자 12px 이상, 누르는 곳 40px 이상 (그래프·목록·기간·아기)`, async () => {
    const { page } = await phone({ width });
    await goStats(page);
    for (const p of ['하루', '1개월', '3개월', '6개월', '1년']) { await period(page, p); await page.waitForTimeout(80); await noHScroll(page); }
    for (const mode of ['목록', '그래프']) {
      await page.locator('[data-view="stats"] .seg button', { hasText: mode }).click();
      for (const p of ['1개월', '1년']) { await period(page, p); await who(page, '서아'); await noHScroll(page); await who(page, '비교'); await noHScroll(page); }
    }
    await page.waitForTimeout(300);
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
  });
}

test('화면 찍기(375 밝게·어둡게 그래프·목록, 320 그래프)', async () => {
  for (const [width, scheme, mode] of [[375, 'light', '그래프'], [375, 'dark', '그래프'], [375, 'light', '목록'], [375, 'dark', '목록'], [320, 'light', '그래프']]) {
    const { page, ctx } = await phone({ width, scheme });
    await goStats(page, mode === '목록' ? '목록' : null);
    await page.waitForTimeout(2000);
    await page.screenshot({ path: `${SHOTS}stats-${mode === '목록' ? 'list' : 'graph'}-${width}-${scheme}.png`, fullPage: true });
    await ctx.close();
  }
});

test('증감 색: 줄거나 같으면 회색, 늘면 초록. 수면 눈금은 시간 단위이고 최소 2시간 폭', async () => {
  const { page } = await phone();
  await goStats(page);
  await until(async () => (await cnt(page, 'feed').innerText()) !== '0');
  const up = await exp(page, 'feed', 0).locator('em').evaluate((e) => getComputedStyle(e).color);
  const ref = await page.evaluate(() => ({ up: getComputedStyle(document.documentElement).getPropertyValue('--up'), sub: getComputedStyle(document.documentElement).getPropertyValue('--sub') }));
  assert.ok(up !== 'rgb(107, 112, 122)');
  // 수면은 0% → 회색
  const flat = await exp(page, 'sleep', 0).locator('em').evaluate((e) => [e.className, getComputedStyle(e).color]);
  assert.equal(flat[0], 'dn');
  assert.equal(flat[1], 'rgb(107, 112, 122)', JSON.stringify(ref));
  const ticks = await card(page, 'sleep').locator('svg.chart text').evaluateAll((es) => es.map((e) => e.textContent));
  const hours = ticks.filter((t) => /시간$/.test(t));
  assert.ok(hours.length >= 2 && hours.every((t) => /^\d+시간$/.test(t)), ticks.join());
  assert.ok(!ticks.some((t) => /\d\.\d시간/.test(t)));
});
