// 오늘 탭: 사용자처럼 누르기 (폭 375, 320 확인). 시계는 page.clock으로 12월 20일 21:40(한국)부터 흐름.
import test, { before, after, beforeEach, afterEach } from 'node:test';
import assert from 'node:assert/strict';
import { chromium } from './pw.mjs';
import { startServer } from './server.mjs';
import { api, setupFamily, joinAs, seedBabies, addRecs, serverRecs, openPhone, noHScroll, shot } from './helpers.mjs';
import { settle } from './audit-lib.mjs';

const MIN = 60e3, H = 60 * MIN;
const K = (s) => Date.parse(s + '+09:00');
const T1 = K('2026-12-20T21:40');
const BIRTH = Date.UTC(2026, 10, 1, 15);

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

async function seed() {
  const [a, b] = babies.map((x) => x.id);
  await addRecs(srv, fam.k, [
    { babyId: a, item: '수면', start: K('2026-12-20T18:30'), end: K('2026-12-20T20:06') },
    { babyId: a, item: '분유', start: K('2026-12-20T20:36'), end: K('2026-12-20T20:50'), ml: 120 },
    { babyId: a, item: '소변', start: K('2026-12-20T21:05') },
    { babyId: a, item: '분유', start: K('2026-12-20T16:48'), end: K('2026-12-20T17:03'), ml: 120 },
    { babyId: b, item: '수면', start: K('2026-12-20T18:18'), end: K('2026-12-20T19:54') },
    { babyId: b, item: '분유', start: K('2026-12-20T20:24'), end: K('2026-12-20T20:41'), ml: 110 },
    { babyId: b, item: '대변', start: K('2026-12-20T20:15'), poo: '노랑/보통' },
    { babyId: b, item: '모유', start: K('2026-12-20T16:54'), end: K('2026-12-20T17:09') },
    { babyId: b, item: '수면', start: K('2026-12-19T22:00'), end: K('2026-12-20T02:00') }, // 자정을 넘김
    { babyId: a, item: '소변', start: K('2026-12-19T12:00') },
  ]);
}

async function phone(opts = {}) {
  const p = await openPhone(browser, srv, { k: fam.k, clock: T1, ...opts });
  open.push(p.ctx);
  return p;
}
const goToday = async (page) => { await page.locator('#tabbar [data-tab="today"]').click(); await page.waitForSelector('[data-view="today"] .dayrow'); };
const sheets = (page) => page.locator('.sheet:not(.closing)');
const top = (page) => sheets(page).last();
const toast = (page) => page.locator('.toast:not(.hide)');
const btn = (loc, name) => loc.getByRole('button', { name, exact: true });
const filtBtns = (page) => page.locator('.filt button:not(.addp):not(.ipick)');
const pick = (page) => page.locator('[data-pick]');
async function pickItem(page, name) { // 이미 그 항목이면 그대로
  if ((await pick(page).innerText()).trim() === name) return;
  await pick(page).click();
  await page.locator('.imenu:not(.bye) .mi').filter({ hasText: new RegExp(`^${name}$`) }).click();
  await page.locator('.imenu').waitFor({ state: 'detached' });
}
const cell = (row, c) => row.locator(`.${c}`).innerText();
const title = (page) => page.locator('.dayrow b').innerText();
const rows = (page) => page.locator('.tl .it');
const rowAt = (page, t) => page.locator('.tl .it').filter({ has: page.locator('.tt.s', { hasText: new RegExp(`^${t}$`) }) });
const field = (sh, label) => sh.locator('.fields .f').filter({ hasText: label });
const fieldVal = (sh, label) => field(sh, label).locator('b').innerText();
async function until(fn, ms = 8000) {
  const t = Date.now();
  let last;
  while (Date.now() - t < ms) { last = await fn(); if (last) return last; await new Promise((r) => setTimeout(r, 150)); }
  assert.fail('기다려도 안 됨: ' + JSON.stringify(last));
}
// 바퀴를 by칸 돌리고, 스크롤 이벤트가 처리되어 그 칸이 골라진 상태가 될 때까지 기다림(잠 자기 없이 상태로)
async function wheelMove(page, col, by) {
  await settle(page); // 창이 올라오는 움직임이 끝난 뒤(도는 중에는 버튼이 화면 밖에 있음)
  const c = top(page).locator(`.wheel .col.${col}`);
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
const spyOps = (page) => {
  const ops = [];
  page.on('request', (r) => { if (r.method() === 'POST') { try { const b = JSON.parse(r.postData()); if (b.a === 'ops') ops.push(...b.ops); } catch {} } });
  return ops;
};
const isOff = (loc) => loc.evaluate((e) => e.classList.contains('off'));

test('그래프: 날짜 넘기기(오늘 너머 못 감), 시계 고리·점, 합계 표, 자정 넘는 수면은 두 날짜에 모두', async () => {
  await seed();
  const { page, errors } = await phone();
  await goToday(page);
  assert.equal(await title(page), '12월 20일 일요일');
  assert.equal(await page.locator('.seg .sel').innerText(), '그래프');
  assert.equal(await btn(page, '다음 날').isDisabled(), true);
  // 바깥 고리 = 하준(순서 1), 안쪽 = 서아
  const trk = await page.locator('#dial circle.trk').evaluateAll((es) => es.map((e) => [e.dataset.baby, Number(e.getAttribute('r'))]));
  assert.deepEqual(trk, [[babies[0].id, 116], [babies[1].id, 92]]);
  const arcs = (id) => page.locator(`#dial path.dr[data-baby="${id}"]`).evaluateAll((es) => es.map((e) => [Number(e.dataset.a), Number(e.dataset.b)]));
  assert.deepEqual(await arcs(babies[0].id), [[18.5, 20.1]]);
  assert.deepEqual(await arcs(babies[1].id), [[0, 2], [18.3, 19.9]]); // 어제 22:00 시작이 오늘 0~2시로
  assert.equal(await page.locator(`#dial circle.pp[data-baby="${babies[0].id}"]`).count(), 2);
  assert.equal(await page.locator(`#dial circle.pp[data-baby="${babies[1].id}"]`).count(), 2); // 분유 + 모유
  assert.match(await page.locator('#dial').textContent(), /21:40/);
  assert.deepEqual(await page.locator('.legend span').allInnerTexts(), ['하준', '서아', '수면', '수유']);
  // 합계 표: 수유 ml, 수면 시간, 기저귀(아래 작게 소변·대변)
  const sum = await sumTable(page);
  assert.deepEqual(sum, [['수유', '240ml|1회 평균 120ml', '110ml|1회 평균 110ml'], ['수면', '1시간 36분|1회 평균 1시간 36분', '3시간 36분|1회 평균 1시간 36분'], ['기저귀', '1회|소변 1 · 대변 0|평균 간격 33시간 5분', '1회|소변 0 · 대변 1']]);
  // 어제로: 서아의 22:00~24:00
  await btn(page, '이전 날').click();
  assert.equal(await title(page), '12월 19일 토요일');
  assert.equal(await btn(page, '다음 날').isDisabled(), false);
  assert.deepEqual(await arcs(babies[1].id), [[22, 24]]);
  assert.equal(await page.locator('#dial path.dr').count(), 1);
  const sum2 = await sumTable(page);
  assert.deepEqual(sum2, [['수유', '0ml', '0ml'], ['수면', '0분', '2시간|1회 평균 4시간'], ['기저귀', '1회|소변 1 · 대변 0', '0회|소변 0 · 대변 0']]);
  await btn(page, '다음 날').click();
  assert.equal(await title(page), '12월 20일 일요일');
  assert.deepEqual(errors, []);
});

test('목록: 최근이 위, 이름·항목·시작·종료·내용 칸이 줄마다 같은 자리, 필터는 해당 아기만 + 다시 떠오름, 자정 넘는 기록은 양쪽 날에 진짜 시작–종료로', async () => {
  await seed();
  const { page, errors } = await phone();
  await goToday(page);
  await btn(page, '목록').click();
  assert.equal(await page.locator('.seg .sel').innerText(), '목록');
  assert.deepEqual(await filtBtns(page).allInnerTexts(), ['전체', '하준', '서아']);
  assert.deepEqual(await page.locator('.lh5 span').allInnerTexts(), ['이름', '항목', '시작', '종료', '내용']);
  assert.deepEqual(await page.locator('.tl .it .tt.s').allInnerTexts(), ['21:05', '20:36', '20:24', '20:15', '18:30', '18:18', '16:54', '16:48', '22:00']);
  const r = rowAt(page, '20:36');
  assert.equal(await cell(r, 'nm'), '하준');
  assert.equal(await cell(r, 'in'), '분유');
  assert.equal(await cell(r, 'tt.e'), '20:50');
  assert.equal(await cell(r, 'ct'), '120ml');
  assert.equal(await cell(rowAt(page, '18:30'), 'tt.e'), '20:06');
  assert.equal(await cell(rowAt(page, '18:30'), 'ct'), '1시간 36분');
  assert.equal(await cell(rowAt(page, '16:54'), 'ct'), '15분'); // 모유
  assert.equal(await cell(rowAt(page, '20:15'), 'ct'), '노랑 · 보통');
  assert.equal(await cell(rowAt(page, '20:15'), 'tt.e'), '–'); // 한 번 기록은 종료 칸 –
  assert.equal(await cell(rowAt(page, '21:05'), 'ct'), '–');
  assert.equal(await cell(rowAt(page, '22:00'), 'tt.s'), '22:00'); // 어제 22시 시작, 진짜 시각
  assert.equal(await cell(rowAt(page, '22:00'), 'tt.e'), '02:00');
  assert.equal(await cell(rowAt(page, '22:00'), 'ct'), '4시간');
  assert.equal(await rowAt(page, '18:30').evaluate((e) => getComputedStyle(e.querySelector('.fg')).boxShadow !== 'none'), true);
  // 같은 칸은 줄마다 같은 x (머리 줄과도)
  const xs = await page.evaluate(() => {
    const left = (el) => Math.round(el.getBoundingClientRect().left);
    const cols = ['.nm', '.itm', '.tt.s', '.tt.e'];
    const head = [...document.querySelectorAll('.lh5 span')].slice(0, 4).map(left);
    const rowsX = [...document.querySelectorAll('.tl .it .fg')].map((fg) => cols.map((c) => left(fg.querySelector(c))));
    return { head, rowsX };
  });
  assert.equal(xs.rowsX.length, 9);
  for (const rx of xs.rowsX) assert.deepEqual(rx, xs.rowsX[0]);
  assert.deepEqual(xs.rowsX[0], xs.head); // 열 이름과도 같은 자리
  // 필터: 서아만
  await filtBtns(page).filter({ hasText: '서아' }).click();
  assert.deepEqual(await page.locator('.tl .it .nm').allInnerTexts(), Array(5).fill('서아'));
  assert.equal(await rows(page).count(), 5);
  assert.equal(await page.locator('.filt .sel').innerText(), '서아');
  assert.equal(await rows(page).first().evaluate((e) => getComputedStyle(e).animationName), 'rise'); // 다시 떠오름
  await filtBtns(page).filter({ hasText: '전체' }).click();
  assert.equal(await rows(page).count(), 9);
  // 어제: 자정 넘는 수면이 어제에도, 같은 진짜 시각
  await btn(page, '이전 날').click();
  assert.equal(await title(page), '12월 19일 토요일');
  assert.deepEqual(await page.locator('.tl .it .tt.s').allInnerTexts(), ['22:00', '12:00']);
  assert.equal(await cell(rowAt(page, '22:00'), 'tt.e'), '02:00');
  assert.equal(await cell(rowAt(page, '22:00'), 'ct'), '4시간');
  await btn(page, '다음 날').click();
  assert.deepEqual(errors, []);
});

test('목록 내용 칸: 진행 중, 38.0도 이상 경고색, 체온·체중·키·키몸무게·특이사항·모르는 항목', async () => {
  const [a, b] = babies.map((x) => x.id);
  await addRecs(srv, fam.k, [
    { babyId: a, item: '수면', start: K('2026-12-20T21:20') },
    { babyId: a, item: '체온', start: K('2026-12-20T21:10'), value: 37.2 },
    { babyId: b, item: '체온', start: K('2026-12-20T21:00'), value: 37.95 },
    { babyId: b, item: '체온', start: K('2026-12-20T20:50'), value: 38.4 },
    { babyId: a, item: '체중', start: K('2026-12-20T20:40'), value: 5.24 },
    { babyId: a, item: '키', start: K('2026-12-20T20:30'), value: 52 },
    { babyId: a, item: '키몸무게', start: K('2026-12-20T20:20'), value: 4.2, memo: '키 52cm' },
    { babyId: b, item: '특이사항', start: K('2026-12-20T20:10'), memo: '기침을 세 번 하고 콧물이 조금 났음 아주 길게 이어지는 글' },
    { babyId: b, item: '터미타임', start: K('2026-12-20T20:00'), end: K('2026-12-20T20:07') },
    { babyId: a, item: '목욕', start: K('2026-12-20T19:50') },
    { babyId: a, item: '산책', start: K('2026-12-20T19:40'), value: 30 },
    { babyId: b, item: '로션', start: K('2026-12-20T19:30'), memo: '배' },
  ]);
  const { page, errors } = await phone();
  await goToday(page);
  await btn(page, '목록').click();
  const ct = (t) => cell(rowAt(page, t), 'ct');
  assert.equal(await ct('21:20'), '진행 중');
  assert.equal(await cell(rowAt(page, '21:20'), 'tt.e'), '–');
  assert.equal(await ct('21:10'), '37.2도');
  assert.equal(await ct('21:00'), '38.0도'); // 반올림해서 38.0 이상
  assert.equal(await ct('20:50'), '38.4도');
  const color = (t) => rowAt(page, t).locator('.ct').evaluate((e) => getComputedStyle(e).color);
  assert.notEqual(await color('21:00'), await color('21:10'));
  assert.equal(await color('21:00'), await color('20:50'));
  assert.equal(await ct('20:40'), '5.24kg');
  assert.equal(await ct('20:30'), '52cm');
  assert.equal(await ct('20:20'), '4.2kg · 52cm');
  assert.equal(await rowAt(page, '20:10').locator('.ct').evaluate((e) => e.scrollWidth > e.clientWidth && getComputedStyle(e).textOverflow === 'ellipsis'), true);
  // 모르는 항목은 기본 그림 + 이름, 값·글·길이는 내용 칸
  assert.equal(await cell(rowAt(page, '20:00'), 'in'), '터미타임');
  assert.equal(await cell(rowAt(page, '20:00'), 'tt.e'), '20:07');
  assert.equal(await ct('20:00'), '7분');
  assert.equal(await ct('19:50'), '–');
  assert.equal(await ct('19:40'), '30');
  assert.equal(await ct('19:30'), '배');
  assert.equal(await rowAt(page, '19:50').locator('.ic svg').count(), 1);
  // 시계는 시간 기록(수면·수유)만: 목욕 등은 점이 없고 수면 막대는 하준 1개(진행 중)
  await btn(page, '그래프').click();
  assert.equal(await page.locator(`#dial circle.pp[data-baby="${babies[0].id}"]`).count(), 0);
  assert.equal(await page.locator(`#dial path.dr[data-baby="${babies[0].id}"]`).count(), 1);
  assert.equal(await page.locator('#dial circle.pp').count(), 0);
  assert.deepEqual(errors, []);
});

const sumTable = (page) => page.locator('.sum [data-sum]').evaluateAll((es) => es.map((e) => [e.dataset.sum, ...[...e.querySelectorAll('.cell')].map((c) => [...c.children].map((x) => x.textContent).join('|'))]));
const gapTable = (page) => page.locator('.gapt .gr').evaluateAll((es) => es.map((e) => [...e.children].map((c) => c.textContent)));
test('목록: 항목 고르기는 버튼과 같은 폭으로 이어져 펼쳐지고, 맨 위는 지금 고른 것·아래는 나머지("전체" 하나), 고르면 간격 표', async () => {
  await seed();
  const { page, errors } = await phone();
  await goToday(page);
  await btn(page, '목록').click();
  await settle(page);
  assert.equal((await pick(page).innerText()).trim(), '전체');
  const was = await pick(page).boundingBox();
  await pick(page).click();
  await settle(page);
  const menu = page.locator('.imenu');
  const box = await menu.boundingBox();
  assert.deepEqual([box.x, box.y, box.width].map(Math.round), [was.x, was.y, was.width].map(Math.round), '버튼 자리에서 같은 폭으로');
  const menuTexts = () => page.locator('.imenu button').allInnerTexts().then((a) => a.map((t) => t.trim()));
  assert.deepEqual(await menuTexts(), ['전체', '수유', '분유', '모유', '수면', '기저귀', '소변', '대변']);
  assert.equal(await page.locator('.imenu .ii svg').count(), 8, '줄마다 아이콘');
  // 바깥 누르기·Esc·윗줄로 닫힘
  await page.mouse.click(30, 500); await menu.waitFor({ state: 'detached' });
  await pick(page).click(); await page.keyboard.press('Escape'); await menu.waitFor({ state: 'detached' });
  await pick(page).click(); await page.locator('.imenu .mh').click(); await menu.waitFor({ state: 'detached' });
  assert.equal(await sheets(page).count(), 0);
  assert.equal(await page.locator('.gapt').count(), 0);
  await pickItem(page, '분유');
  assert.deepEqual(await page.locator('.tl .it .tt.s').allInnerTexts(), ['20:36', '20:24', '16:48']);
  assert.match(await cell(rowAt(page, '20:36'), 'ct'), /120ml\s*간격 3시간 48분/);
  assert.equal(await cell(rowAt(page, '16:48'), 'ct'), '120ml');
  assert.deepEqual(await gapTable(page), [['', '횟수', '평균 간격', '마지막'], ['하준', '2회', '3시간 48분', '1시간 4분 전'], ['서아', '1회', '–', '1시간 16분 전']]);
  await noHScroll(page);
  await pick(page).click();
  assert.deepEqual(await menuTexts(), ['분유', '전체', '수유', '모유', '수면', '기저귀', '소변', '대변']);
  await page.locator('.imenu .mi', { hasText: '소변' }).click();
  await menu.waitFor({ state: 'detached' });
  // 소변: 어제 12:00 다음이라 33시간 5분. 내용이 없는 항목은 칸 이름이 "간격"
  assert.equal((await cell(rowAt(page, '21:05'), 'ct')).trim(), '33시간 5분');
  assert.equal(await page.locator('.lh5 span').last().innerText(), '간격');
  // 지난 날은 "마지막" 없음, 고른 항목은 그대로
  await btn(page, '이전 날').click();
  assert.equal((await pick(page).innerText()).trim(), '소변');
  assert.deepEqual((await gapTable(page))[0], ['', '횟수', '평균 간격']);
  await btn(page, '다음 날').click();
  await pickItem(page, '전체');
  assert.equal(await rows(page).count(), 9);
  assert.equal(await page.locator('.gapt').count(), 0);
  assert.deepEqual(errors, []);
});

test('목록 시뮬레이션: 아기 × 항목 모든 조합(아기 먼저·항목 먼저, 오늘·어제)이 기록과 정확히 같음', { timeout: 120000 }, async () => {
  // 규칙적인 난수로 이틀치 기록을 넣고, 화면이 아니라 기록에서 따로 센 답과 견줌
  let x = 20261224; const rnd = (n) => (x = (x * 1103515245 + 12345) % 2147483648, Math.floor(x / 65536) % n);
  const ITEMS = ['분유', '모유', '소변', '대변', '체온'], recs = [], used = new Set();
  for (let i = 0; i < 44; i++) {
    const item = ['분유', '소변', '대변', '체온'][rnd(4)], b = rnd(5) < 3 ? 0 : 1, start = K('2026-12-19T00:00') + rnd(1300 * 2) * 60e3;
    if (start > T1 || used.has(start)) continue; // 같은 시각은 순서가 정해지지 않으니 뺌
    used.add(start);
    recs.push({ babyId: babies[b].id, item, start, ...(item === '분유' ? { end: start + 10 * 60e3, ml: 60 + rnd(60) } : item === '체온' ? { value: 36.5 } : {}) });
  }
  // 모유는 하준만: 서아+모유는 "기록 없음"·0회여야 함
  for (const t of ['2026-12-19T09:07', '2026-12-20T09:11']) recs.push({ babyId: babies[0].id, item: '모유', start: K(t), end: K(t) + 12 * 60e3 });
  await addRecs(srv, fam.k, recs);
  const { page, errors } = await phone();
  await page.clock.setFixedTime(T1); // 오래 걸려도 '몇 분 전'이 안 바뀌게
  await goToday(page);
  await btn(page, '목록').click();
  const dur = (ms) => { const t = Math.max(1, Math.round(ms / 60e3)), h = Math.floor(t / 60), m = t % 60; return !h ? `${m}분` : m ? `${h}시간 ${m}분` : `${h}시간`; };
  const hhmm9 = (ms) => new Date(ms + 9 * 3600e3).toISOString().slice(11, 16);
  let n = 0;
  for (const [d, d0] of [['오늘', K('2026-12-20T00:00')], ['어제', K('2026-12-19T00:00')]]) {
    if (d === '어제') await btn(page, '이전 날').click();
    for (const babyFirst of [true, false]) for (const who of ['전체', '하준', '서아']) for (const item of ['전체', ...ITEMS]) {
      const tag = `${d} ${who}+${item} ${babyFirst ? '아기' : '항목'} 먼저`;
      const setBaby = () => btn(page.locator('.filt'), who).click();
      if (!babyFirst) await btn(page.locator('.filt'), '전체').click();
      if (babyFirst) { await setBaby(); await pickItem(page, item); } else { await pickItem(page, item); await setBaby(); }
      const ids = who === '전체' ? babies.map((b) => b.id) : [babies[who === '하준' ? 0 : 1].id];
      const inDay = (r) => ids.includes(r.babyId) && (item === '전체' || r.item === item) && r.start >= d0 && r.start < d0 + 864e5;
      const want = recs.filter(inDay).sort((p, q) => q.start - p.start);
      const got = await page.locator('.tl .it').evaluateAll((es) => es.map((e) => ['.nm', '.itm', '.tt.s', '.ct'].map((c) => e.querySelector(c).textContent.trim())));
      const gapOf = (r) => { const p = recs.filter((q) => q.babyId === r.babyId && q.item === r.item && q.start < r.start).sort((a, b) => b.start - a.start)[0]; return p ? r.start - p.start : null; };
      const nameOf = (id) => (id === babies[0].id ? '하준' : '서아');
      assert.deepEqual(got.map((g) => g.slice(0, 3)), want.map((r) => [nameOf(r.babyId), r.item, hhmm9(r.start)]), tag);
      if (item === '전체') assert.equal(await page.locator('.gapt').count(), 0, tag);
      else {
        want.forEach((r, i) => { const g = gapOf(r); if (g === null) assert.doesNotMatch(got[i][3], /간격/, tag); else assert.ok(got[i][3].endsWith(dur(g)), `${tag} ${got[i]} / ${dur(g)}`); });
        const table = (await gapTable(page)).slice(1);
        assert.deepEqual(table, ids.map((id) => {
          const mine = want.filter((r) => r.babyId === id), gs = mine.map(gapOf).filter((g) => g !== null);
          return [nameOf(id), `${mine.length}회`, gs.length ? dur(gs.reduce((a, b) => a + b, 0) / gs.length) : '–', ...(d === '오늘' ? [mine.length ? `${dur(T1 - mine[0].start)} 전` : '–'] : [])];
        }), tag);
      }
      assert.equal(await page.locator('.tl .ne').count(), want.length ? 0 : 1, tag);
      n++;
    }
  }
  assert.equal(n, 72);
  assert.deepEqual(errors, []);
});

test('그래프|목록 고른 것을 기기에 기억(처음은 그래프)', async () => {
  await seed();
  const { page, errors } = await phone();
  await goToday(page);
  assert.equal(await page.locator('.seg .sel').innerText(), '그래프');
  assert.equal(await page.locator('.tl').count(), 0);
  await btn(page, '목록').click();
  assert.equal(await page.locator('#dial').count(), 0); // 두 화면은 따로
  await page.locator('#tabbar [data-tab="home"]').click();
  await page.waitForSelector('[data-view="home"] .baby');
  await goToday(page);
  assert.equal(await page.locator('.seg .sel').innerText(), '목록');
  assert.equal(await page.evaluate(() => localStorage.getItem('bl.todayView')), 'list');
  await page.reload();
  await page.waitForSelector('[data-view="home"] :is(.baby,.tcard)');
  await goToday(page);
  assert.equal(await page.locator('.seg .sel').innerText(), '목록');
  await btn(page, '그래프').click();
  assert.equal(await page.evaluate(() => localStorage.getItem('bl.todayView')), 'graph');
  assert.equal(await page.locator('.tl').count(), 0);
  assert.deepEqual(errors, []);
});

test('수정: 줄 누르면 창, 종료를 시작보다 앞으로 돌리면 저장 꺼짐, 고친 것만 한 번 보냄(저장 두 번 눌러도 한 번)', async () => {
  await seed();
  const { page, errors } = await phone();
  const ops = spyOps(page);
  await goToday(page);
  await btn(page, '목록').click();
  await rowAt(page, '18:30').locator('.fg').click();
  const sh = top(page);
  assert.equal(await sh.locator('.shh h4').innerText(), '하준 수면');
  assert.equal(await fieldVal(sh, '시작'), '18:30');
  assert.equal(await fieldVal(sh, '종료'), '20:06');
  assert.equal(await fieldVal(sh, '걸린 시간'), '1시간 36분');
  assert.equal(await fieldVal(sh, '메모'), '없음');
  assert.equal(await fieldVal(sh, '기록'), '엄마');
  // 종료 바퀴: 시작보다 앞으로 → 빨강, 저장 꺼짐
  await field(sh, '종료').click();
  assert.equal(await top(page).locator('.shh h4').innerText(), '하준 수면 종료');
  await wheelMove(page, 'h', -3);
  assert.equal(await top(page).locator('.dlt').innerText(), '수면 시작보다 이름');
  assert.equal(await isOff(btn(top(page), '저장')), true);
  await wheelMove(page, 'h', 3);
  await wheelMove(page, 'm', 24);
  assert.equal(await top(page).locator('.tv').innerText(), '20:30');
  assert.equal(await isOff(btn(top(page), '저장')), false);
  await btn(top(page), '저장').click();
  await until(async () => (await sheets(page).count()) === 1);
  assert.equal(await fieldVal(top(page), '종료'), '20:30');
  assert.equal(await fieldVal(top(page), '걸린 시간'), '2시간');
  // 메모: 작은 입력창
  await field(top(page), '메모').click();
  await top(page).locator('textarea').fill('기침');
  await btn(top(page), '저장').click();
  await until(async () => (await sheets(page).count()) === 1);
  assert.equal(await fieldVal(top(page), '메모'), '기침');
  await btn(top(page), '저장').dblclick();
  await toast(page).locator('.t').filter({ hasText: '하준 수면 수정' }).waitFor();
  await until(async () => (await serverRecs(srv, fam.k)).some((r) => r.item === '수면' && r.end === K('2026-12-20T20:30')));
  await page.waitForTimeout(500);
  const upd = ops.filter((o) => o.t === 'update');
  assert.equal(upd.length, 1);
  assert.deepEqual(upd[0].patch, { end: K('2026-12-20T20:30'), memo: '기침' });
  assert.equal(await cell(rowAt(page, '18:30'), 'tt.e'), '20:30');
  assert.equal(await cell(rowAt(page, '18:30'), 'ct'), '2시간');
  assert.deepEqual(errors, []);
});

test('수유 뒤 수면: 저장된 분유의 시간을 고치면 앞뒤 수면도 맞춤, 홈 시간도, 지우거나 아기를 바꾸면 다시 이어짐, [취소]면 모두 원래대로, 꺼져 있으면 그대로', async () => {
  const id = babies[0].id;
  await addRecs(srv, fam.k, [
    { babyId: id, item: '수면', start: K('2026-12-20T18:00'), end: K('2026-12-20T20:30') },
    { babyId: id, item: '분유', start: K('2026-12-20T20:30'), end: K('2026-12-20T20:50'), ml: 120 },
    { babyId: id, item: '수면', start: K('2026-12-20T20:50') },
  ]);
  const { page, errors } = await phone();
  const hhmm = (ms) => (ms === null ? null : new Date(ms + 9 * H).toISOString().slice(11, 16));
  const sleeps = async () => JSON.stringify((await serverRecs(srv, fam.k)).filter((r) => r.item === '수면').sort((a, b) => a.start - b.start).map((r) => [hhmm(r.start), hhmm(r.end)]));
  const orig = '[["18:00","20:30"],["20:50",null]]';
  await goToday(page);
  await btn(page, '목록').click();
  const later = async () => { // 종료 20:50 → 21:00
    await rowAt(page, '20:30').click();
    await field(top(page), '종료').click();
    await wheelMove(page, 'h', 1);
    await wheelMove(page, 'm', -50);
    assert.equal(await top(page).locator('.tv').innerText(), '21:00');
    await btn(top(page), '저장').click();
    await until(async () => (await sheets(page).count()) === 1);
    await btn(top(page), '저장').click();
    await toast(page).locator('.t', { hasText: '분유 수정' }).waitFor();
    await until(async () => (await serverRecs(srv, fam.k)).some((r) => r.item === '분유' && hhmm(r.end) === '21:00'));
  };
  const cancel = async () => {
    await btn(toast(page), '취소').click();
    await until(async () => (await serverRecs(srv, fam.k)).some((r) => r.item === '분유' && hhmm(r.end) === '20:50') && (await sleeps()) === orig);
  };
  await later();
  assert.equal(await sleeps(), orig); // 꺼짐
  await cancel();
  await api(srv, 'settings.save', { k: fam.k, settings: { autoSleep: true } });
  await page.reload();
  await goToday(page);
  await until(() => page.evaluate(async () => (await import(new URL('js/store.js', location.href).href)).state.settings?.autoSleep === true));
  await btn(page, '목록').click().catch(() => {});
  await later();
  assert.match(await toast(page).innerText(), /수면도 맞춤/);
  await until(async () => (await sleeps()) === '[["18:00","20:30"],["21:00",null]]');
  await page.locator('#tabbar [data-tab="home"]').click();
  assert.match(await page.locator('.baby').first().locator('.now[data-item="수면"]').innerText(), /21:00 시작/);
  await cancel();
  // 삭제: 앞뒤 수면이 하나로 이어지고, [취소]면 수유와 두 수면이 돌아옴
  await goToday(page);
  if (!(await rowAt(page, '20:30').count())) await btn(page, '목록').click();
  await rowAt(page, '20:30').click();
  await btn(top(page), '삭제').click();
  await btn(top(page), '삭제').click();
  await toast(page).locator('.t', { hasText: '하준 분유 삭제' }).waitFor();
  assert.match(await toast(page).innerText(), /수면도 맞춤/);
  await until(async () => (await sleeps()) === '[["18:00",null]]');
  await cancel();
  // 아기 바꾸기: 하준 수면은 이어지고, 서아는 자던 수면이 그 시간에서 나뉨. [취소]면 모두 돌아옴
  await addRecs(srv, fam.k, [{ babyId: babies[1].id, item: '수면', start: K('2026-12-20T19:00') }]);
  const by = async (i) => JSON.stringify((await serverRecs(srv, fam.k)).filter((r) => r.item === '수면' && r.babyId === babies[i].id).sort((a, b) => a.start - b.start).map((r) => [hhmm(r.start), hhmm(r.end)]));
  await page.clock.fastForward(20e3);
  await rowAt(page, '19:00').waitFor();
  await rowAt(page, '20:30').click();
  await btn(top(page).locator('.chips.who'), '서아').click();
  await btn(top(page), '저장').click();
  await toast(page).locator('.t', { hasText: '서아 분유 수정' }).waitFor();
  assert.match(await toast(page).innerText(), /수면도 맞춤/);
  await until(async () => (await by(0)) === '[["18:00",null]]' && (await by(1)) === '[["19:00","20:30"],["20:50",null]]');
  await btn(toast(page), '취소').click();
  await until(async () => (await by(0)) === orig && (await by(1)) === '[["19:00",null]]');
  assert.deepEqual(errors, []);
});

test('수유 뒤 수면: 수면의 종료를 수유와 겹치게 고치면 수유 시작이 물러남, [취소]면 둘 다 원래대로', async () => {
  const id = babies[0].id;
  await api(srv, 'settings.save', { k: fam.k, settings: { autoSleep: true } });
  await addRecs(srv, fam.k, [
    { babyId: id, item: '수면', start: K('2026-12-20T18:00'), end: K('2026-12-20T20:30') },
    { babyId: id, item: '분유', start: K('2026-12-20T20:30'), end: K('2026-12-20T20:50'), ml: 120 },
    { babyId: id, item: '수면', start: K('2026-12-20T20:50') },
  ]);
  const { page, errors } = await phone();
  const hhmm = (ms) => (ms === null ? null : new Date(ms + 9 * H).toISOString().slice(11, 16));
  const all = async () => (await serverRecs(srv, fam.k)).sort((a, b) => a.start - b.start).map((r) => `${r.item} ${hhmm(r.start)}-${hhmm(r.end)}`).join(' ');
  await goToday(page);
  await btn(page, '목록').click();
  await rowAt(page, '18:00').click();
  await field(top(page), '종료').click();
  await wheelMove(page, 'm', 10);
  assert.equal(await top(page).locator('.tv').innerText(), '20:40');
  await btn(top(page), '저장').click();
  await until(async () => (await sheets(page).count()) === 1);
  await btn(top(page), '저장').click();
  await toast(page).locator('.t', { hasText: '하준 수면 수정' }).waitFor();
  assert.match(await toast(page).innerText(), /수유도 맞춤/);
  assert.equal(await toast(page).evaluate((e) => e.scrollWidth <= e.clientWidth), true);
  await until(async () => (await all()) === '수면 18:00-20:40 분유 20:40-20:50 수면 20:50-null');
  await btn(toast(page), '취소').click();
  await until(async () => (await all()) === '수면 18:00-20:30 분유 20:30-20:50 수면 20:50-null');
  assert.deepEqual(errors, []);
});

test('고칠 것이 없으면 저장해도 보내지 않음, 시작 바퀴는 종료보다 늦게 못 돌림', async () => {
  await seed();
  const { page, errors } = await phone();
  const ops = spyOps(page);
  await goToday(page);
  await btn(page, '목록').click();
  await rowAt(page, '20:36').locator('.fg').click();
  assert.equal(await fieldVal(top(page), '양'), '120ml');
  await field(top(page), '시작').click();
  await wheelMove(page, 'h', 1); // 21:36 > 종료 20:50 → 하루 전으로 보여 16시간 넘음
  assert.equal(await top(page).locator('.dlt').innerText(), '분유 종료보다 늦음');
  assert.equal(await isOff(btn(top(page), '저장')), true);
  await page.mouse.click(5, 5); // 바깥을 눌러 바퀴만 닫음
  await until(async () => (await sheets(page).count()) === 1);
  assert.equal(await fieldVal(top(page), '시작'), '20:36');
  await btn(top(page), '저장').click();
  await until(async () => (await sheets(page).count()) === 0);
  await page.waitForTimeout(300);
  assert.equal(ops.filter((o) => o.t === 'update').length, 0);
  assert.deepEqual(errors, []);
});

test('삭제: 밀어서 [수정][삭제] → 한 번 더 묻기 → 알림 [취소]로 되살림, 창의 [삭제]도 같은 길', async () => {
  await seed();
  const { page, errors } = await phone();
  await goToday(page);
  await btn(page, '목록').click();
  const swipe = async (t) => {
    await rowAt(page, t).locator('.fg').waitFor();
    await settle(page); // 줄이 떠오르는 움직임이 끝난 뒤에 자리를 잼(도는 중에 재면 손이 빗나감)
    const b = await rowAt(page, t).locator('.fg').boundingBox();
    const y = b.y + b.height / 2;
    await page.mouse.move(b.x + b.width - 30, y); await page.mouse.down();
    await page.mouse.move(b.x + b.width - 100, y, { steps: 4 }); await page.mouse.move(b.x + 30, y, { steps: 4 }); await page.mouse.up();
    // 줄이 열린 자리(-144px)에 멈출 때까지: 그 전에는 버튼 위를 덮고 있어 눌러도 줄이 눌림
    await page.waitForFunction((time) => {
      const row = [...document.querySelectorAll('.tl .it')].find((r) => r.querySelector('.tt.s')?.textContent === time);
      return !!row && row.classList.contains('swiped') && new DOMMatrix(getComputedStyle(row.querySelector('.fg')).transform).m41 === -144
        && document.getAnimations().every((a) => a.effect?.getComputedTiming().iterations === Infinity || a.playState !== 'running');
    }, t);
  };
  await swipe('21:05');
  await rowAt(page, '21:05').locator('.bk .d').waitFor({ state: 'visible' });
  assert.deepEqual(await rowAt(page, '21:05').locator('.bk button').allInnerTexts(), ['수정', '삭제']);
  await rowAt(page, '21:05').locator('.bk .d').click();
  assert.equal(await top(page).locator('h4').innerText(), '하준 소변 21:05 삭제?'); // 가운데 뜨는 확인 창
  assert.equal(await top(page).evaluate((e) => e.classList.contains('dlg')), true);
  assert.deepEqual(await top(page).locator('.row2 button').allInnerTexts(), ['취소', '삭제']); // 취소 왼쪽, 삭제 오른쪽(빨강)
  await btn(top(page), '취소').click();
  await until(async () => (await page.locator('.scrim').count()) === 0);
  assert.equal(await rows(page).count(), 9);
  // 다시: 삭제 → 알림 → 취소
  await swipe('21:05');
  await rowAt(page, '21:05').locator('.bk .d').click();
  await btn(top(page), '삭제').dblclick();
  await toast(page).locator('.t').filter({ hasText: '하준 소변 삭제' }).waitFor();
  assert.equal(await rowAt(page, '21:05').count(), 0);
  assert.equal(await toast(page).evaluate((e) => e.style.getPropertyValue('--tl')), '6000ms');
  await until(async () => !(await serverRecs(srv, fam.k)).some((r) => r.item === '소변' && r.start === K('2026-12-20T21:05')));
  await btn(toast(page), '취소').click();
  await rowAt(page, '21:05').waitFor();
  await until(async () => (await serverRecs(srv, fam.k)).some((r) => r.item === '소변' && r.start === K('2026-12-20T21:05')));
  // 밀어서 [수정]은 수정 창
  await swipe('20:15');
  await rowAt(page, '20:15').locator('.bk .e').click();
  assert.equal(await top(page).locator('.shh h4').innerText(), '서아 대변');
  assert.equal(await field(top(page), '시각').locator('b').innerText(), '20:15'); // 한 번 항목은 시각만
  assert.equal(await field(top(page), '종료').count(), 0);
  // 창의 [삭제]
  await btn(top(page), '삭제').click();
  assert.equal(await top(page).locator('h4').innerText(), '서아 대변 20:15 삭제?');
  await btn(top(page), '삭제').click();
  await toast(page).locator('.t').filter({ hasText: '서아 대변 삭제' }).waitFor();
  await until(async () => (await sheets(page).count()) === 0);
  assert.equal(await rowAt(page, '20:15').count(), 0);
  await until(async () => !(await serverRecs(srv, fam.k)).some((r) => r.item === '대변'));
  assert.deepEqual(errors, []);
});

test('지난 기록: [+ 지난 기록] → 어제 15:00 분유 100ml → 어제 목록에 보임, 미래는 막음, 두 번 눌러도 한 번', async () => {
  await seed();
  const { page, errors } = await phone();
  const ops = spyOps(page);
  await goToday(page);
  await btn(page, '목록').click();
  await btn(page, '지난 기록 추가').click();
  const sh = top(page);
  assert.equal(await sh.locator('.shh h4').innerText(), '지난 기록 추가');
  assert.deepEqual(await sh.locator('.chips.who button').allInnerTexts(), ['하준', '서아']);
  assert.equal(await sh.locator('.chips.who .sel').innerText(), '하준');
  assert.deepEqual(await sh.locator('.chips.item button').allInnerTexts(), ['분유', '모유', '수면', '소변', '대변', '유축수유', '유축', '체온', '체중', '키', '약', '메모', '특이사항']);
  assert.equal(await sh.locator('.chips.item .sel').innerText(), '분유');
  // 처음 값: 지금 − 1시간, 끝 = 시작 + 15분
  assert.equal(await fieldVal(sh, '시작'), '20:40');
  assert.equal(await fieldVal(sh, '종료'), '20:55');
  assert.equal(await fieldVal(sh, '걸린 시간'), '15분');
  // 끝을 지금보다 뒤로 → 막힘
  await field(sh, '종료').click();
  await wheelMove(page, 'h', 2);
  assert.equal(await top(page).locator('.dlt').innerText(), '분유 지금보다 늦음');
  assert.equal(await isOff(btn(top(page), '저장')), true);
  await page.mouse.click(5, 5);
  await until(async () => (await sheets(page).count()) === 1);
  // 어제 15:00
  assert.equal(await fieldVal(top(page), '날짜'), '12월 20일');
  // 날짜 바퀴: 앞으로의 날(22일)은 막힘, 하루 전(19일)으로 돌려 확인
  await field(top(page), '날짜').click();
  await wheelMove(page, 'd', 2);
  assert.equal(await isOff(btn(top(page), '확인')), true);
  await wheelMove(page, 'd', -3);
  assert.match(await top(page).locator('[data-pick-value]').innerText(), /^12월 19일/);
  await btn(top(page), '확인').click();
  await until(async () => (await sheets(page).count()) === 1);
  assert.equal(await fieldVal(top(page), '날짜'), '12월 19일');
  assert.equal(await fieldVal(top(page), '시작'), '20:40');
  await field(top(page), '시작').click();
  await wheelMove(page, 'h', -5);
  await wheelMove(page, 'm', -40);
  assert.equal(await top(page).locator('.tv').innerText(), '15:00');
  await btn(top(page), '저장').click();
  await until(async () => (await sheets(page).count()) === 1);
  assert.equal(await fieldVal(top(page), '시작'), '15:00');
  await field(top(page), '종료').click();
  await wheelMove(page, 'h', -5);
  await wheelMove(page, 'm', -40);
  assert.equal(await top(page).locator('.tv').innerText(), '15:15');
  await btn(top(page), '저장').click();
  await until(async () => (await sheets(page).count()) === 1);
  assert.equal(await fieldVal(top(page), '종료'), '15:15');
  // 양 100
  await field(top(page), '양').click();
  await until(async () => (await top(page).locator('.mv').innerText()) === '120');
  await top(page).locator('.ruler .rs').evaluate((e) => { e.scrollTop += 240; }); // 1ml 한 칸 12px: 20칸
  await until(async () => (await top(page).locator('.mv').innerText()) === '100');
  await btn(top(page), '저장').click();
  await until(async () => (await sheets(page).count()) === 1);
  assert.equal(await fieldVal(top(page), '양'), '100ml');
  await btn(top(page), '저장').dblclick();
  await toast(page).locator('.t').filter({ hasText: '하준 분유 100ml 저장' }).waitFor();
  assert.equal(await title(page), '12월 19일 토요일'); // 그 날로 이동
  const recs = await until(async () => { const r = (await serverRecs(srv, fam.k)).filter((x) => x.item === '분유' && x.start === K('2026-12-19T15:00')); return r.length && r; });
  await page.waitForTimeout(400);
  assert.equal((await serverRecs(srv, fam.k)).filter((x) => x.item === '분유' && x.start === K('2026-12-19T15:00')).length, 1);
  assert.deepEqual([recs[0].end, Number(recs[0].ml), recs[0].babyId, recs[0].by], [K('2026-12-19T15:15'), 100, babies[0].id, '엄마']);
  assert.equal(ops.filter((o) => o.t === 'add').length, 1);
  await btn(page, '목록').click();
  assert.equal(await cell(rowAt(page, '15:00'), 'ct'), '100ml');
  // 알림 [취소]
  await btn(toast(page), '취소').click();
  await until(async () => (await rowAt(page, '15:00').count()) === 0);
  assert.deepEqual(errors, []);
});

test('지난 기록: 아기·항목 바꾸면 칸이 바뀜(한 번 항목은 시각만, 체온은 값), 항목 내용이 비면 저장 꺼짐', async () => {
  await seed();
  const { page, errors } = await phone();
  await goToday(page);
  await btn(page, '목록').click();
  await btn(page, '지난 기록 추가').click();
  await btn(top(page), '서아').click();
  assert.equal(await top(page).evaluate((e) => e.getAttribute('style').includes('--b2')), true); // 창 색이 아기 색으로
  await btn(top(page), '소변').click();
  assert.equal(await field(top(page), '시각').count(), 1);
  assert.equal(await field(top(page), '종료').count(), 0);
  await btn(top(page), '체온').click();
  const v = top(page).getByLabel('체온');
  assert.equal(await isOff(btn(top(page), '저장')), true);
  await v.fill('37.5');
  assert.equal(await isOff(btn(top(page), '저장')), false);
  await btn(top(page), '저장').click();
  await toast(page).locator('.t').filter({ hasText: '서아 체온 37.5도 저장' }).waitFor();
  const r = await until(async () => (await serverRecs(srv, fam.k)).find((x) => x.item === '체온'));
  assert.deepEqual([r.babyId, Number(r.value), r.start, r.end], [babies[1].id, 37.5, K('2026-12-20T20:40'), null]);
  assert.deepEqual(errors, []);
});

test('열린 창이 있는 동안 목록은 그대로, 닫으면 새 기록 반영', async () => {
  await seed();
  const { page, errors } = await phone();
  await goToday(page);
  await btn(page, '목록').click();
  await rowAt(page, '21:05').locator('.fg').click();
  await page.evaluate(async () => {
    const s = await import('./js/store.js');
    s.upsertLocal({ id: 'zz1', babyId: [...s.state.babies][0].id, item: '소변', start: Date.now() - 60e3, end: null, ml: null, poo: null, value: null, memo: '', by: '엄마', created: 1, updated: 1, deleted: false });
  });
  await page.waitForTimeout(300);
  assert.equal(await rows(page).count(), 9);
  await page.mouse.click(5, 5);
  await until(async () => (await rows(page).count()) === 10);
  assert.deepEqual(errors, []);
});

test('보기 권한: 지난 기록·수정·삭제 없음', async () => {
  await seed();
  const viewer = await joinAs(srv, fam.k, '보기', { id: 2002, nickname: '이모' });
  const { page, errors } = await phone({ k: viewer.k });
  await goToday(page);
  await btn(page, '목록').click();
  assert.equal(await btn(page, '지난 기록 추가').count(), 0);
  assert.equal(await rows(page).count(), 9);
  assert.equal(await page.locator('.tl .bk').count(), 0);
  await rowAt(page, '18:30').locator('.fg').click();
  await page.waitForTimeout(400);
  assert.equal(await page.locator('.sheet').count(), 0);
  assert.deepEqual(errors, []);
});

test('폭 320: 아기 셋이어도 옆으로 밀리지 않음(그래프·목록·창), 고리는 안쪽으로 쌓임', async () => {
  const three = await seedBabies(srv, fam.k, [{ name: '이름이긴아기', birth: BIRTH }]);
  babies.push(...three);
  await seed();
  const { page, errors } = await phone({ width: 320 });
  await goToday(page);
  await noHScroll(page);
  const trk = await page.locator('#dial circle.trk').evaluateAll((es) => es.map((e) => Number(e.getAttribute('r'))));
  assert.deepEqual(trk, [116, 92, 68]);
  assert.equal(await page.locator('.sum .r').first().locator('b').count(), 3);
  await btn(page, '목록').click();
  await noHScroll(page);
  assert.equal(await page.locator('.filt button').count(), 5); // 전체 + 아기 셋 + 항목 고르기
  const widths = await page.locator('.tl .it .fg').evaluateAll((es) => es.map((e) => e.scrollWidth - e.clientWidth));
  assert.ok(widths.every((w) => w <= 0), JSON.stringify(widths));
  await rowAt(page, '18:30').locator('.fg').click();
  await noHScroll(page);
  assert.equal(await top(page).evaluate((e) => e.scrollWidth <= e.clientWidth), true);
  assert.deepEqual(errors, []);
});

test('모양: 375 그래프·목록, 밝은·어두운 화면 사진', async () => {
  await seed();
  for (const scheme of ['light', 'dark']) {
    const { page, errors } = await phone({ scheme });
    await goToday(page);
    await page.waitForTimeout(1900);
    await shot(page, `today-graph-${scheme}.png`);
    await btn(page, '목록').click();
    await page.waitForTimeout(1900);
    await shot(page, `today-list-${scheme}.png`);
    await rowAt(page, '18:30').locator('.fg').click();
    await page.waitForTimeout(900);
    await shot(page, `today-edit-${scheme}.png`);
    await page.mouse.click(5, 5);
    await page.locator('.scrim').waitFor({ state: 'detached' });
    await btn(page, '지난 기록 추가').click();
    await btn(top(page), '대변').click();
    await page.waitForTimeout(900);
    await shot(page, `today-add-${scheme}.png`);
    assert.deepEqual(errors, []);
  }
});

test('지난 대변을 넣으면 소변도 같은 시각에: 양 고르기, 이어서 소변을 넣어도 하나, 취소는 둘 다', async () => {
  const { page, errors } = await phone();
  const got = async () => (await serverRecs(srv, fam.k)).map((r) => `${r.item}:${r.poo || ''}:${r.start}`).sort();
  const n = (k) => until(async () => (await got()).length === k);
  await goToday(page);
  await btn(page, '목록').click();
  await btn(page, '지난 기록 추가').click();
  await btn(top(page), '대변').click();
  assert.deepEqual(await top(page).locator('.sl').allInnerTexts(), ['대변 양', '색', '묽기', '소변 양 · 함께 저장']);
  const pee = () => top(page).locator('.chips').last();
  await btn(pee(), '대').click();
  assert.equal(await btn(pee(), '대').getAttribute('aria-pressed'), 'true');
  await btn(top(page), '저장').click();
  await toast(page).locator('.t').filter({ hasText: '하준 대변·소변 저장' }).waitFor();
  await n(2);
  const [a, b] = await got();
  assert.equal(a.split(':')[2], b.split(':')[2], '같은 시각');
  assert.match(b, /^소변:대:/);
  // 버릇대로 소변을 또 넣어도 새로 생기지 않음
  await btn(page, '지난 기록 추가').click();
  await btn(top(page), '소변').click();
  await btn(top(page), '소').click();
  await btn(top(page), '저장').click();
  await until(async () => (await got()).some((x) => x.startsWith('소변:소:')));
  assert.equal((await got()).length, 2);
  // 가까이에 소변이 있으면 대변만
  await btn(page, '지난 기록 추가').click();
  await btn(top(page), '대변').click();
  assert.deepEqual(await top(page).locator('.sl').allInnerTexts(), ['양', '색', '묽기']);
  // 다른 아기는 다시 함께, 취소하면 둘 다 사라짐
  await btn(top(page).locator('.chips.who'), '서아').click();
  assert.equal(await top(page).locator('.sl').count(), 4);
  await btn(top(page), '저장').click();
  await toast(page).locator('.t').filter({ hasText: '서아 대변·소변 저장' }).waitFor();
  await n(4);
  await btn(toast(page), '취소').click();
  await n(2);
  assert.deepEqual(errors, []);
});
