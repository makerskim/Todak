// 설정 · 아기 추가 · 가족 · 초대 · 시리 열쇠: 사용자처럼 누르기 (폭 375, 320 확인).
import test, { before, after, afterEach } from 'node:test';
import assert from 'node:assert/strict';
import { chromium } from './pw.mjs';
import { startServer } from './server.mjs';
import { api, setupFamily, joinAs, seedBabies, addRecs, openPhone, noHScroll, shot } from './helpers.mjs';

const DAY = 86400e3;
const kstDate = (ms) => new Date(ms + 9 * 3600e3).toISOString().slice(0, 10);

let browser, srv;
const open = [];
before(async () => { browser = await chromium.launch(); });
after(async () => { await browser?.close(); });
afterEach(async () => { while (open.length) await open.pop().close().catch(() => {}); await srv?.close(); srv = null; });

// 새 서버: 관리자(엄마) + 아기 둘(D+49, D+49)
async function boot() {
  srv = await startServer();
  const fam = await setupFamily(srv);
  const birth = Date.now() - 48 * DAY;
  const babies = await seedBabies(srv, fam.k, [{ name: '하준', birth }, { name: '서아', sex: '여아', birth }]);
  return { fam, babies, birth };
}
async function phone(k, opts = {}) {
  const p = await openPhone(browser, srv, { k, ...opts });
  open.push(p.ctx);
  return p;
}
const gotoSettings = async (page) => { await page.locator('.tabbar button', { hasText: '설정' }).click(); await page.waitForSelector('[data-view="settings"] .tgrid'); };
const sheet = (page) => page.locator('.sheet:not(.closing)');
const toast = (page) => page.locator('.toast:not(.hide)');
const btn = (loc, name) => loc.getByRole('button', { name, exact: true });
const lsGet = (page, k) => page.evaluate((x) => localStorage.getItem(x), k);
const gotoFamily = async (page) => { await gotoSettings(page); await page.locator('[data-row=family]').click(); await page.waitForSelector('[data-view="family"] .gcard'); };
const member = (page, name) => page.locator('[data-member]', { hasText: name });
const babyRow = (page, name) => page.locator('[data-baby-row]', { hasText: name });
const pull = (k) => api(srv, 'pull', { k, since: 0 });
const noNull = async (page) => assert.equal(/\bnull\b|undefined/.test(await page.locator('body').innerText()), false, '화면에 null·undefined 글자');
const nudge = (page) => page.evaluate(() => document.dispatchEvent(new Event('visibilitychange'))); // 받아오기 바로

// 브라우저 안에서 만든 2000px JPEG(잡음이라 커서 줄이기가 필요함)
async function bigJpeg(page) {
  const b64 = await page.evaluate(async () => {
    const c = document.createElement('canvas'); c.width = 2000; c.height = 1500;
    const x = c.getContext('2d'); const d = x.createImageData(2000, 1500);
    for (let i = 0; i < d.data.length; i += 4) { d.data[i] = Math.random() * 255; d.data[i + 1] = Math.random() * 255; d.data[i + 2] = Math.random() * 255; d.data[i + 3] = 255; }
    x.putImageData(d, 0, 0);
    const blob = await new Promise((r) => c.toBlob(r, 'image/jpeg', 0.95));
    const u8 = new Uint8Array(await blob.arrayBuffer()); let s = ''; for (const b of u8) s += String.fromCharCode(b);
    return btoa(s);
  });
  return Buffer.from(b64, 'base64');
}
const saves = (page) => { const out = []; page.on('request', (r) => { if (r.method() !== 'POST') return; try { const b = JSON.parse(r.postData()); if (b.a === 'baby.save') out.push(b); } catch {} }); return out; };

test('설정 화면: 맨 위 내 정보 카드(이름·권한·로그인), 네모 칸, 아기 줄(남아 · D+49), 가족 줄과 권한 태그, 기록 줄, 계정', async () => {
  const { fam } = await boot();
  const dad = await joinAs(srv, fam.k, '기록', { id: 1002, nickname: '아빠' });
  await joinAs(srv, fam.k, '보기', { id: 1003, nickname: '할머니' });
  const { page, errors } = await phone(fam.k);
  await gotoSettings(page);
  const labels = await page.locator('[data-view=settings] [data-group]').evaluateAll((els) => els.map((e) => e.dataset.group));
  assert.deepEqual(labels, ['내 정보', '아기', '설정', '계정']);
  assert.match(await page.locator('[data-version]').innerText(), /^Version \d+\.\d+$/); // 맨 아래 버전
  assert.match(await page.locator('[data-view="settings"] .pg > :last-child').innerText(), /Todak[\s\S]*개인정보 처리방침[\s\S]*이용 안내[\s\S]*© 2026 MAKERSKIM\. All rights reserved\.$/);
  for (const n of ['privacy', 'terms']) assert.equal((await fetch(srv.url + '/guide/' + n + '.html')).status, 200);
  // 맨 위 내 정보 카드: 설정 제목 바로 아래
  assert.equal(await page.locator('[data-view=settings] .top + .mecard[data-row=name]').count(), 1);
  assert.equal(await page.locator('.mecard .mi small').innerText(), '관리 · 카카오로 로그인');
  assert.equal(await page.locator('.mecard [data-kind=kakao] svg').count(), 1);
  assert.equal(await page.locator('[data-view=settings] .top h3').innerText(), '설정');
  assert.equal(await babyRow(page, '하준').locator('.v').innerText(), '남아 · D+49');
  assert.equal(await babyRow(page, '서아').locator('.v').innerText(), '여아 · D+49');
  assert.equal(await babyRow(page, '하준').locator('.ph0').count(), 1, '사진 자리는 빈 그림');
  assert.match(await page.locator('[data-row=family] .v').innerText(), /3명$/);
  assert.equal(await page.locator('[data-row=night] .v').innerText(), '19:00–07:00');
  const sheetLink = page.locator('[data-row=sheet]');
  const url = (await pull(fam.k)).settings.sheetUrl;
  assert.match(url, /^https:\/\/docs\.google\.com\/spreadsheets\//);
  assert.equal(await sheetLink.getAttribute('href'), url);
  assert.equal(await sheetLink.getAttribute('target'), '_blank');
  assert.equal(await sheetLink.locator('.v').innerText(), '열기');
  assert.equal(await page.locator('[data-row=siri] .v').innerText(), '설정');
  assert.deepEqual(await page.locator('.tgrid .tile, .xtra .row').evaluateAll((els) => els.map((e) => e.dataset.row)), ['family', 'invite', 'reminders', 'autosleep', 'night', 'buttons', 'sheet', 'siri', 'open', 'code'], '서버가 최신이면 서버 줄 없음');
  assert.deepEqual(await page.locator('[data-group="계정"] button').evaluateAll((els) => els.map((e) => [[...e.childNodes].find((n) => n.nodeType === 3).textContent, !!e.querySelector('i svg')])), [['로그아웃', true], ['다른 기록으로 바꾸기', true]]);
  assert.equal(await page.locator('[data-row=name] .v').innerText(), '엄마');
  void dad;
  await noHScroll(page);
  await noNull(page);
  assert.deepEqual(errors, []);
});

test('아기 추가: 2000px 사진 → 80KB 이하·400px, 다음 안 쓴 색, 살아 있는 D+n·시리 예시, 홈에 카드, 두 번 눌러도 하나', async () => {
  const { fam, birth } = await boot();
  const { page, errors } = await phone(fam.k);
  const sent = saves(page);
  await gotoSettings(page);
  await btn(page.locator('[data-view=settings]'), '아기 추가').click();
  await page.waitForSelector('[data-view="baby-edit"]');
  assert.equal(await page.locator('[data-view="baby-edit"] h3').innerText(), '아기 추가');
  assert.equal(await page.locator('.sw .sel').getAttribute('data-color'), '#1F9D6B', '둘이 쓴 파랑·주황 다음 색');
  assert.equal(await page.locator('.ph .ring.empty svg').count(), 1, '사진 자리는 빈 그림');
  assert.equal(await page.locator('[data-say]').innerText(), '"이름 분유"');
  // 저장은 이름이 있어야
  assert.equal(await btn(page, '저장').getAttribute('aria-disabled'), 'true');
  await page.getByLabel('이름', { exact: true }).fill('하늘');
  assert.equal(await page.locator('[data-say]').innerText(), '"하늘 분유"');
  assert.equal(await btn(page, '저장').getAttribute('aria-disabled'), 'false');
  await btn(page, '여아').click();
  // 생일: 줄을 누르면 바퀴 창(연·월·일 / 시:분), 확인으로 넣음
  const [by, bm, bd] = kstDate(birth).split('-').map(Number);
  await page.locator('[data-birth=date]').click();
  const ds = page.locator('.sheet:not(.closing)');
  await ds.locator('.col.y .w8', { hasText: `${by}년` }).waitFor();
  await ds.locator('.col.y').evaluate((c, y) => { c.scrollTop = [...c.querySelectorAll('.w8')].findIndex((e) => e.textContent === `${y}년`) * 40; }, by);
  await ds.locator('.col.mo').evaluate((c, i) => { c.scrollTop = i * 40; }, bm - 1);
  await page.waitForTimeout(200);
  await ds.locator('.col.d').evaluate((c, i) => { c.scrollTop = i * 40; }, bd - 1);
  await ds.locator('[data-pick-value]', { hasText: `${by}년 ${bm}월 ${bd}일` }).waitFor();
  await btn(ds, '확인').click();
  await page.waitForSelector('.sheet', { state: 'detached' });
  await page.locator('[data-birth=time]').click();
  await ds.locator('.col.h').evaluate((c) => { c.scrollTop = 10 * 40; });
  await ds.locator('.col.m').evaluate((c) => { c.scrollTop = 14 * 40; });
  await ds.locator('[data-pick-value]', { hasText: '오전 10:14' }).waitFor();
  await btn(ds, '확인').click();
  await page.waitForSelector('.sheet', { state: 'detached' });
  assert.equal(await page.locator('[data-birth=time] .bv').innerText(), '오전 10:14');
  assert.equal(await page.locator('[data-d]').innerText(), 'D+49');
  assert.equal(await page.locator('[data-ms="100"]').innerText(), '백일까지 51일');
  assert.match(await page.locator('[data-ms="dol"]').innerText(), /^돌까지 \d+일$/);
  await page.locator('[data-photo-input]').setInputFiles({ name: 'big.jpg', mimeType: 'image/jpeg', buffer: await bigJpeg(page) });
  await page.waitForSelector('.ph .ring .phimg');
  await noNull(page);
  await noHScroll(page);
  await btn(page, '저장').dblclick();
  await page.waitForSelector('[data-view="settings"] [data-baby-row]');
  await babyRow(page, '하늘').waitFor();
  assert.equal(sent.length, 1, '두 번 눌러도 한 번만');
  const b = sent[0].baby;
  assert.deepEqual([b.name, b.sex, b.color, b.id], ['하늘', '여아', '#1F9D6B', undefined]);
  assert.equal(b.birth, Date.parse(`${kstDate(birth)}T10:14:00+09:00`));
  const bytes = Buffer.from(sent[0].photo, 'base64');
  assert.ok(bytes.length <= 80 * 1024, `사진 ${bytes.length}바이트`);
  assert.deepEqual([...bytes.subarray(0, 2)], [0xff, 0xd8]);
  const dim = await page.evaluate(async (b64) => { const bm = await createImageBitmap(await (await fetch('data:image/jpeg;base64,' + b64)).blob()); return [bm.width, bm.height]; }, sent[0].photo);
  assert.deepEqual(dim, [400, 300]);
  const p = await pull(fam.k);
  assert.equal(p.babies.length, 3);
  assert.ok(p.babies.find((x) => x.name === '하늘').photoId);
  // 홈에 카드가 늘고, 사진이 나옴
  await page.locator('.tabbar button', { hasText: '홈' }).click();
  await page.locator('.baby .bn', { hasText: /^하늘$/ }).waitFor();
  assert.equal(await page.locator('.baby').count(), 3);
  await page.locator('.baby', { hasText: '하늘' }).locator('.ava .phimg').waitFor();
  assert.deepEqual(errors, []);
});

test('아기 수정: 성별 바꾸기가 유지됨, 숨기기·다시 보이기', async () => {
  const { fam } = await boot();
  const { page } = await phone(fam.k);
  await gotoSettings(page);
  await babyRow(page, '하준').click();
  await page.waitForSelector('[data-view="baby-edit"]');
  assert.equal(await page.locator('[data-view="baby-edit"] h3').innerText(), '아기 수정');
  assert.equal(await page.getByLabel('이름', { exact: true }).inputValue(), '하준');
  assert.equal(await btn(page, '남아').getAttribute('aria-pressed'), 'true');
  assert.equal(await page.locator('[data-d]').innerText(), 'D+49');
  await btn(page, '여아').click();
  await btn(page, '저장').click();
  await page.waitForSelector('[data-view="settings"]');
  assert.equal(await babyRow(page, '하준').locator('.v').innerText(), '여아 · D+49');
  assert.equal((await pull(fam.k)).babies.find((b) => b.name === '하준').sex, '여아');
  await page.reload();
  await page.waitForSelector('[data-view="home"] .baby');
  await gotoSettings(page);
  assert.equal(await babyRow(page, '하준').locator('.v').innerText(), '여아 · D+49');
  // 뒤로: 저장 없이 설정으로
  await babyRow(page, '서아').click();
  await page.getByRole('button', { name: '뒤로' }).click();
  await page.waitForSelector('[data-view="settings"]');
  // 숨기기 → 홈에서 사라지고 설정에는 '숨김'
  await babyRow(page, '서아').click();
  await btn(page, '숨기기').click();
  await page.waitForSelector('[data-view="settings"]');
  assert.equal(await babyRow(page, '서아').locator('.tag.hid').innerText(), '숨김');
  assert.equal((await pull(fam.k)).babies.find((b) => b.name === '서아').hidden, true);
  await page.locator('.tabbar button', { hasText: '홈' }).click();
  await page.waitForSelector('[data-view="home"] .baby');
  assert.equal(await page.locator('.baby').count(), 1);
  await gotoSettings(page);
  await babyRow(page, '서아').click();
  await btn(page, '다시 보이기').click();
  await page.waitForSelector('[data-view="settings"]');
  assert.equal(await babyRow(page, '서아').locator('.tag.hid').count(), 0);
  assert.equal((await pull(fam.k)).babies.find((b) => b.name === '서아').hidden, false);
});

test('처음 시작에서 온 아기 추가: 제목 아기 추가, 뒤로 없음, 저장하면 홈', async () => {
  srv = await startServer();
  const fam = await setupFamily(srv);
  const ctx = await browser.newContext({ viewport: { width: 375, height: 760 }, deviceScaleFactor: 1, serviceWorkers: 'block' });
  open.push(ctx);
  await ctx.addInitScript(([k, e]) => { localStorage.setItem('bl.key', k); localStorage.setItem('bl.endpoint', e); }, [fam.k, srv.execUrl]);
  const page = await ctx.newPage();
  await page.goto(`${srv.url}/#s=${encodeURIComponent(srv.execUrl)}`);
  await page.waitForSelector('[data-view="home"]');
  await page.evaluate(async () => { (await import('/js/shell.js')).showView('baby-edit'); });
  await page.waitForSelector('[data-view="baby-edit"]');
  assert.equal(await page.locator('[data-view="baby-edit"] h3').innerText(), '아기 추가');
  assert.equal(await page.getByRole('button', { name: '뒤로' }).count(), 0);
  assert.equal(await page.locator('.sw .sel').getAttribute('data-color'), '#3366E6');
  await page.getByLabel('이름', { exact: true }).fill('하준');
  await btn(page, '저장').click();
  await page.waitForSelector('[data-view="home"] .baby');
  assert.equal(await page.locator('.baby .bn').innerText(), '하준');
});

test('권한 바꾸기: 관리자가 할머니를 보기로 → 할머니 홈 버튼 사라짐, 못 보낸 기록은 로그아웃 없이 버림', async () => {
  const { fam, babies } = await boot();
  const gma = await joinAs(srv, fam.k, '기록', { id: 1003, nickname: '할머니' });
  const admin = await phone(fam.k);
  const g = await phone(gma.k);
  assert.ok(await g.page.locator('.baby .acts8 button').count() > 0);
  // 할머니: 연결이 끊긴 채 분유를 누름 → 보낼 목록에 1개
  await g.ctx.setOffline(true);
  await g.page.locator('.baby', { hasText: '하준' }).locator('.acts8').getByRole('button', { name: '분유', exact: true }).click();
  await g.page.waitForFunction(() => JSON.parse(localStorage.getItem('bl.outbox') || '[]').length === 1);
  // 할머니는 오늘 탭에 있음(지난 기록 추가 버튼이 보임)
  await g.page.locator('.tabbar button', { hasText: '오늘' }).click();
  await g.page.locator('[data-view="today"] .seg button', { hasText: '목록' }).click();
  await g.page.locator('.addp').waitFor();
  // 관리자: 할머니 줄 → 보기
  await gotoFamily(admin.page);
  await member(admin.page, '할머니').click();
  await btn(sheet(admin.page), '보기').click();
  // 고르기만으로는 안 바뀜 → [확인]을 눌러야 바뀜
  assert.equal((await pull(fam.k)).family.find((m) => m.name === '할머니').role, '기록');
  await btn(sheet(admin.page), '확인').click();
  await member(admin.page, '할머니').locator('.v', { hasText: '보기' }).waitFor();
  assert.equal((await pull(fam.k)).family.find((m) => m.name === '할머니').role, '보기');
  await sheet(admin.page).waitFor({ state: 'detached' });
  // 할머니: 연결이 돌아오면 forbidden → 로그아웃 아님, 못 보낸 것 버림, 권한 새로 고침
  await g.ctx.setOffline(false);
  await g.page.evaluate(async () => { (await import('/js/outbox.js')).flush(); });
  await toast(g.page).locator('.t').filter({ hasText: '권한 변경' }).waitFor();
  assert.equal(await toast(g.page).locator('small').innerText(), '보내지 않은 기록 1개 취소');
  await g.page.waitForFunction(() => document.querySelectorAll('.addp').length === 0); // 오늘 화면이 그 자리에서 다시 그려짐
  assert.equal(await g.page.locator('[data-view="today"]').count(), 1);
  await g.page.locator('.tabbar button', { hasText: '홈' }).click();
  await g.page.waitForFunction(() => document.querySelectorAll('.baby').length > 0 && document.querySelectorAll('.baby .acts8 button:not([disabled])').length === 0);
  assert.notEqual(await lsGet(g.page, 'bl.key'), null);
  assert.equal(await lsGet(g.page, 'bl.outbox'), '[]');
  assert.equal((await pull(fam.k)).records.filter((r) => r.babyId === babies[0].id).length, 0, '버린 기록은 서버에 없음');
  // 설정에서도 편집 버튼 없음
  await gotoSettings(g.page);
  assert.equal(await g.page.locator('[data-view=settings] .kadd').count(), 0);
  assert.equal(await g.page.locator('[data-baby-row]').evaluateAll((els) => els.every((e) => e.tagName === 'DIV')), true);
  assert.equal(await g.page.locator('[data-row=night]').evaluate((e) => e.tagName), 'DIV');
  assert.equal(await g.page.locator('[data-row=siri]').count(), 0);
  assert.equal(await g.page.locator('[data-row=name]').count(), 1, '내 이름은 보기도 바꿈');
});

test('내보내기: 확인 → 할머니는 다음 받아오기에서 로그인 화면, 열쇠·사본·보낼 목록 지워지고 주소는 남음', async () => {
  const { fam } = await boot();
  const gma = await joinAs(srv, fam.k, '보기', { id: 1003, nickname: '할머니' });
  const admin = await phone(fam.k);
  const g = await phone(gma.k);
  await gotoFamily(admin.page);
  await member(admin.page, '할머니').click();
  await btn(sheet(admin.page), '내보내기').click();
  await sheet(admin.page).locator('h4', { hasText: '할머니 내보내기' }).waitFor();
  await btn(sheet(admin.page), '취소').click();
  await sheet(admin.page).waitFor({ state: 'detached' });
  assert.equal(await member(admin.page, '할머니').count(), 1, '취소하면 그대로');
  await member(admin.page, '할머니').click();
  await btn(sheet(admin.page), '내보내기').click();
  await btn(sheet(admin.page), '내보내기').click();
  await member(admin.page, '할머니').waitFor({ state: 'detached' });
  assert.equal((await pull(fam.k)).family.find((m) => m.name === '할머니').removed, true);
  assert.equal(await member(admin.page, '엄마').count(), 1);
  await nudge(g.page);
  await g.page.waitForSelector('[data-view="login"]');
  assert.equal(await lsGet(g.page, 'bl.key'), null);
  assert.equal(await lsGet(g.page, 'bl.state'), null);
  assert.equal(await lsGet(g.page, 'bl.outbox'), null);
  assert.equal(await lsGet(g.page, 'bl.endpoint'), srv.execUrl);
  assert.equal(await g.page.locator('.tabbar button:visible').count(), 0);
  await g.page.getByRole('button', { name: '카카오로 시작', exact: true }).waitFor();
});

test('기록을 만든 사람(내 줄)은 늘 관리: 눌러도 권한 창 없음, 화살표 없음', async () => {
  const { fam } = await boot();
  const { page } = await phone(fam.k);
  await gotoFamily(page);
  const row = member(page, '엄마');
  assert.equal(await row.evaluate((e) => e.tagName), 'DIV');
  assert.equal(await row.locator('svg').count(), 0);
  await row.click();
  await page.waitForTimeout(400);
  assert.equal(await page.locator('[data-member-sheet]').count(), 0);
  assert.equal(await row.locator('.v').innerText(), '관리');
  assert.equal((await pull(fam.k)).me.role, '관리자');
});

test('가족이 아닌 권한: 기록은 가족 메뉴·초대·밤잠 편집 없음, 아기는 추가·수정 됨', async () => {
  const { fam } = await boot();
  const dad = await joinAs(srv, fam.k, '기록', { id: 1002, nickname: '아빠' });
  const { page } = await phone(dad.k);
  await gotoSettings(page);
  assert.equal(await page.locator('[data-row=invite]').count(), 0);
  assert.equal(await btn(page.locator('[data-view=settings]'), '아기 추가').count(), 1);
  assert.equal(await page.locator('[data-row=night]').evaluate((e) => e.tagName), 'DIV');
  assert.equal(await page.locator('[data-row=night] .v').innerText(), '19:00–07:00');
  assert.equal(await babyRow(page, '하준').evaluate((e) => e.tagName), 'BUTTON');
  await gotoFamily(page);
  assert.equal(await page.locator('[data-member]').evaluateAll((els) => els.length === 2 && els.every((e) => e.tagName === 'DIV')), true);
  await member(page, '엄마').click({ force: true });
  assert.equal(await sheet(page).count(), 0);
});

test('초대: 권한 고르고 링크 만들기 → 공유(없으면 복사), 7일 뒤 만료, 링크 모양', async () => {
  const { fam } = await boot();
  const a = await phone(fam.k, { init: () => { window.__shared = []; navigator.share = async (d) => { window.__shared.push(d); }; } });
  await gotoSettings(a.page);
  await a.page.locator('[data-row=invite]').click();
  assert.equal(await btn(sheet(a.page), '기록').getAttribute('aria-pressed'), 'true', '처음은 기록');
  await btn(sheet(a.page), '보기').click();
  await btn(sheet(a.page), '링크 만들기').click();
  const linkEl = sheet(a.page).locator('[data-invite-link]');
  await linkEl.waitFor();
  const link = await linkEl.innerText();
  const m = /#s=(.+)&i=([A-Za-z0-9]{10})$/.exec(link);
  assert.ok(m, link);
  assert.equal(link, srv.url + '/' + '#s=' + encodeURIComponent(srv.execUrl) + '&i=' + m[2]);
  assert.equal(decodeURIComponent(m[1]), srv.execUrl);
  assert.equal(await sheet(a.page).locator('.inv-exp').innerText(), '7일 뒤 만료');
  await btn(sheet(a.page), '공유').click();
  await a.page.waitForFunction(() => window.__shared.length === 1);
  const shared = await a.page.evaluate(() => window.__shared[0]);
  assert.deepEqual([shared.title, shared.url, typeof shared.text], ['토닥', link, 'string']);
  // 그 코드는 보기 권한으로 들어옴
  const kc = await (async () => { srv.setKakaoUser({ id: 1010, nickname: '이모' }); const u = new URL(srv.execUrl.replace(/\/exec$/, '/kakao/authorize')); u.searchParams.set('client_id', 'test-rest-key'); u.searchParams.set('redirect_uri', 'http://127.0.0.1/cb'); return new URL((await fetch(u, { redirect: 'manual' })).headers.get('location')).searchParams.get('code'); })();
  const joined = await api(srv, 'login', { code: kc, redirect: 'http://127.0.0.1/cb', invite: m[2] });
  assert.equal(joined.me.role, '보기');

  // 공유가 없는 휴대폰: 복사
  const b = await phone(fam.k, { init: () => { Object.defineProperty(navigator, 'share', { value: undefined, configurable: true }); } });
  await b.ctx.grantPermissions(['clipboard-read', 'clipboard-write'], { origin: srv.url });
  await gotoSettings(b.page);
  await b.page.locator('[data-row=invite]').click();
  await btn(sheet(b.page), '링크 만들기').click();
  const link2 = await sheet(b.page).locator('[data-invite-link]').innerText();
  await noNull(b.page);
  await btn(sheet(b.page), '복사').click();
  await toast(b.page).locator('.t', { hasText: '링크 복사' }).waitFor();
  assert.equal(await b.page.evaluate(() => navigator.clipboard.readText()), link2);
  assert.match(link2, /&i=[A-Za-z0-9]{10}$/);
});

test('내 이름: 바뀌고 가족 줄에도, 옛 기록의 기록한 사람은 그대로', async () => {
  const { fam, babies } = await boot();
  const dad = await joinAs(srv, fam.k, '기록', { id: 1002, nickname: '아빠' });
  await addRecs(srv, dad.k, [{ babyId: babies[0].id, item: '소변', start: Date.now() - 3600e3, by: '아빠' }]);
  const { page } = await phone(dad.k);
  await gotoSettings(page);
  await page.locator('[data-row=name]').click();
  const inp = sheet(page).getByLabel('내 이름');
  // 관계 이름은 그대로("아빠"), 아기 이름을 붙이지 않음
  const full = await inp.inputValue();
  assert.equal(full, '아빠');
  // 관계 버튼 12개: 3칸 × 4줄, 모두 같은 크기, 마지막은 [기타](누르면 글 칸)
  const rels = sheet(page).locator('.relgrid [data-rel]');
  assert.deepEqual(await rels.allInnerTexts(), ['아빠', '엄마', '할머니', '할아버지', '외할머니', '외할아버지', '이모', '삼촌', '고모', '외삼촌', '도우미', '기타']);
  const boxes = await rels.evaluateAll((els) => els.map((e) => { const r = e.getBoundingClientRect(); return [Math.round(r.width), Math.round(r.height), Math.round(r.top)]; }));
  assert.equal(new Set(boxes.map((b) => b[0] + 'x' + b[1])).size, 1, '같은 크기 ' + JSON.stringify(boxes));
  assert.equal(new Set(boxes.map((b) => b[2])).size, 4, '네 줄');
  // 글자가 버튼 안에 다 들어감
  assert.deepEqual(await rels.evaluateAll((els) => els.filter((e) => e.scrollWidth > e.clientWidth).map((e) => e.textContent)), []);
  assert.equal(await inp.isVisible(), false, '관계를 고르면 글 칸 없이 미리 보기');
  assert.equal(await sheet(page).locator('.nprev b').innerText(), full);
  await sheet(page).locator('[data-rel="기타"]').click();
  assert.equal(await inp.isVisible(), true);
  assert.equal(await inp.inputValue(), '');
  await inp.fill('   ');
  await btn(sheet(page), '저장').click();
  await sheet(page).locator('.msgline', { hasText: '이름 확인 필요' }).waitFor();
  await inp.fill('아빠2');
  await btn(sheet(page), '저장').dblclick();
  await sheet(page).waitFor({ state: 'detached' });
  assert.equal(await page.locator('[data-row=name] .v').innerText(), '아빠2');
  await page.locator('[data-row=family]').click();
  await member(page, '아빠2').waitFor();
  await gotoSettings(page);
  const p = await pull(fam.k);
  assert.deepEqual(p.family.map((m) => m.name), ['엄마', '아빠2']);
  assert.equal(p.records.find((r) => r.babyId === babies[0].id).by, '아빠');
});

test('밤잠: 관리자가 시간 바퀴로 바꿔 저장(한 번만), 다른 사람은 읽기만', async () => {
  const { fam } = await boot();
  const dad = await joinAs(srv, fam.k, '기록', { id: 1002, nickname: '아빠' });
  const { page } = await phone(fam.k);
  const sent = []; page.on('request', (r) => { try { const b = JSON.parse(r.postData() || ''); if (b.a === 'settings.save') sent.push(b); } catch {} });
  await gotoSettings(page);
  await page.locator('[data-row=night]').click();
  const sh = sheet(page);
  await sh.waitFor();
  const setWheel = (hh, mm) => sh.locator('.wheel').evaluate((w, [a, b]) => { w.querySelector('.col.h').scrollTop = a * 40; w.querySelector('.col.m').scrollTop = b * 40; }, [hh, mm]);
  await setWheel(20, 0);
  await btn(sh, '시작 20:00').waitFor();
  await btn(sh, '끝 07:00').click();
  await setWheel(6, 30);
  await btn(sh, '끝 06:30').waitFor();
  await btn(sh, '시작 20:00').waitFor();
  await btn(sh, '저장').dblclick();
  await sh.waitFor({ state: 'detached' });
  assert.equal(sent.length, 1);
  assert.equal(await page.locator('[data-row=night] .v').innerText(), '20:00–06:30');
  const s = (await pull(fam.k)).settings;
  assert.deepEqual([s.nightStart, s.nightEnd], ['20:00', '06:30']);
  const d = await phone(dad.k);
  await gotoSettings(d.page);
  assert.equal(await d.page.locator('[data-row=night] .v').innerText(), '20:00–06:30');
});

test('로그아웃: 못 보낸 기록이 있으면 묻고(취소하면 그대로), 로그아웃하면 열쇠·사본·목록을 지우고 주소는 남김', async () => {
  const { fam } = await boot();
  const { page, ctx } = await phone(fam.k);
  await ctx.setOffline(true);
  await page.locator('.baby', { hasText: '하준' }).locator('.acts8').getByRole('button', { name: '분유', exact: true }).click();
  await page.waitForFunction(() => JSON.parse(localStorage.getItem('bl.outbox') || '[]').length === 1);
  await gotoSettings(page);
  await page.locator('[data-row=logout]').click();
  await sheet(page).locator('h4', { hasText: '보내지 않은 기록 1개' }).waitFor();
  await btn(sheet(page), '취소').click();
  await sheet(page).waitFor({ state: 'detached' });
  assert.notEqual(await lsGet(page, 'bl.key'), null);
  assert.equal(await page.locator('[data-view="settings"]').count(), 1);
  await page.locator('[data-row=logout]').click();
  await btn(sheet(page), '로그아웃').dblclick();
  await page.waitForSelector('[data-view="login"]');
  assert.equal(await lsGet(page, 'bl.key'), null);
  assert.equal(await lsGet(page, 'bl.state'), null);
  assert.equal(await lsGet(page, 'bl.outbox'), null);
  assert.equal(await lsGet(page, 'bl.endpoint'), srv.execUrl);
  assert.equal(new URL(page.url()).hash, '#s=' + encodeURIComponent(srv.execUrl));
});

test('로그아웃(보낼 것 없음)은 바로, 다른 기록으로 바꾸기는 주소까지 지워 새 기록부터', async () => {
  const { fam } = await boot();
  const a = await phone(fam.k);
  await gotoSettings(a.page);
  await a.page.locator('[data-row=logout]').click();
  await a.page.waitForSelector('[data-view="login"]');
  assert.equal(await lsGet(a.page, 'bl.endpoint'), srv.execUrl);
  const b = await phone(fam.k);
  await gotoSettings(b.page);
  await b.page.locator('[data-row=switch]').click();
  await b.page.waitForSelector('[data-view="login"]');
  assert.equal(await lsGet(b.page, 'bl.key'), null);
  assert.equal(await lsGet(b.page, 'bl.endpoint'), null);
  assert.equal(new URL(b.page.url()).hash, '');
  await b.page.evaluate(() => import('./js/shell.js').then((m) => m.showView('setup')));
  await b.page.getByLabel('시트 주소').waitFor();
  assert.equal(await lsGet(b.page, 'bl.endpoint'), null);
});

test('연결 코드(구글 로그인을 안 쓰는 기록만): 5분 세기와 함께 6자리가 보이고, 그 코드로 다른 기기가 들어옴', async () => {
  const { fam } = await boot();
  const { page } = await phone(fam.k);
  await gotoSettings(page);
  await page.locator('[data-row=code]').click();
  const row = page.locator('[data-code]');
  await row.waitFor();
  const code = await row.locator('b').innerText();
  assert.match(code, /^\d{6}$/);
  assert.match(await row.locator('[data-left]').innerText(), /^[45]:\d\d$/);
  const r = await api(srv, 'connect.use', { code });
  assert.equal(r.ok, true);
});

test('시리: 주소 만들기 → 이름 다섯 개와 주소 복사, 그 주소로 말하면 기록됨, 새 주소는 한 번 묻고', async () => {
  const { fam } = await boot();
  const { page, ctx, errors } = await phone(fam.k);
  await ctx.grantPermissions(['clipboard-read', 'clipboard-write'], { origin: srv.url });
  await gotoSettings(page);
  await page.locator('[data-row=siri]').click();
  await page.waitForSelector('[data-view="siri"]');
  assert.equal(await page.locator('[data-view="siri"] h3').innerText(), '시리');
  const guide = page.getByRole('link', { name: '그림 보기' });
  assert.equal(await guide.getAttribute('href'), 'guide/siri.html');
  assert.equal(await guide.getAttribute('target'), '_blank');
  assert.equal(await page.locator('[data-key-row]').count(), 0);
  await noNull(page);
  await btn(page, '주소 만들기').click();
  const row = page.locator('[data-key-row="주소"]');
  await row.waitFor();
  const clip = () => page.evaluate(() => navigator.clipboard.readText());
  assert.equal(await page.getByRole('link', { name: '새 단축어 열기' }).getAttribute('href'), 'shortcuts://create-shortcut');
  const steps = page.locator('[data-step]');
  assert.deepEqual(await steps.evaluateAll((es) => es.map((e) => e.dataset.step)), ['입력 요청', 'URL 인코딩', '텍스트', 'URL 내용 가져오기', '텍스트 말하기', '토닥']);
  for (const n of ['입력 요청', 'URL 내용 가져오기', '토닥']) { await btn(page.locator(`[data-step="${n}"]`), '복사').click(); assert.equal(await clip(), n); }
  await btn(row, '주소 복사').click();
  const url = await clip();
  assert.match(url, /\?siri=[0-9a-f]{32}&say=$/);
  assert.ok(url.startsWith(srv.execUrl));
  assert.equal(await (await fetch(url + encodeURIComponent('하준 소변'))).text(), '하준 소변 저장'); // 단축어가 하는 일과 같음
  await noNull(page);
  // 두 번째: 묻기 → 취소하면 그대로
  await btn(page, '새 주소 만들기').click();
  await sheet(page).locator('h4', { hasText: '새 주소?' }).waitFor();
  assert.equal(await sheet(page).locator('small').innerText(), '예전 단축어는 멈춤');
  await btn(sheet(page), '취소').click();
  await sheet(page).waitFor({ state: 'detached' });
  assert.equal(await row.locator('b').innerText(), url);
  await btn(page, '새 주소 만들기').click();
  await btn(sheet(page), '만들기').dblclick();
  await page.waitForFunction((k) => document.querySelector('[data-key-row="주소"] b').textContent !== k, url);
  assert.equal(await (await fetch(url + encodeURIComponent('하준 대변'))).text(), '열쇠 확인 필요');
  // 뒤로
  await page.getByRole('button', { name: '뒤로' }).click();
  await page.waitForSelector('[data-view="settings"]');
  assert.deepEqual(errors, []);
});

test('폭 320: 설정·아기 추가·시리에 좌우 스크롤 없음, 누르는 곳 40px 이상, 글자 12px 이상', async () => {
  const { fam } = await boot();
  await joinAs(srv, fam.k, '기록', { id: 1002, nickname: '아빠' });
  await joinAs(srv, fam.k, '보기', { id: 1003, nickname: '할머니' });
  const { page } = await phone(fam.k, { width: 320 });
  const check = async (label) => {
    await noHScroll(page);
    const bad = await page.evaluate(() => {
      const view = document.querySelector('#screen');
      const out = [];
      for (const e of view.querySelectorAll('button, a, input:not([type=file]), [role=button]')) {
        const r = e.getBoundingClientRect();
        if (!r.width || !r.height) continue;
        if (r.height < 39.5 || r.width < 39.5) out.push(`누름 ${e.tagName} ${e.textContent.trim().slice(0, 10)} ${Math.round(r.width)}x${Math.round(r.height)}`);
      }
      for (const e of view.querySelectorAll('*')) {
        if (![...e.childNodes].some((n) => n.nodeType === 3 && n.textContent.trim())) continue;
        const fs = parseFloat(getComputedStyle(e).fontSize);
        if (fs < 12) out.push(`글자 ${e.textContent.trim().slice(0, 10)} ${fs}`);
      }
      return out;
    });
    assert.deepEqual(bad, [], label);
  };
  await gotoSettings(page);
  await check('설정');
  await btn(page.locator('[data-view=settings]'), '아기 추가').click();
  await page.waitForSelector('[data-view="baby-edit"]');
  await page.getByLabel('이름', { exact: true }).fill('아주아주긴아기이름열두자이상');
  await check('아기 추가');
  const sw = await page.locator('.sw').evaluate((e) => { const r = e.getBoundingClientRect(); return [Math.round(r.top), Math.round(r.height)]; });
  assert.ok(sw[1] <= 41, `색 줄이 한 줄: ${sw}`);
  await page.getByRole('button', { name: '뒤로' }).click();
  await page.locator('[data-row=siri]').click();
  await btn(page, '주소 만들기').click();
  await page.locator('[data-key-row]').first().waitFor();
  await check('시리');
});

test('화면 그림: 설정·아기 추가·시리 (375, 밝게·어둡게)', async () => {
  const { fam } = await boot();
  await joinAs(srv, fam.k, '기록', { id: 1002, nickname: '아빠' });
  await joinAs(srv, fam.k, '보기', { id: 1003, nickname: '할머니' });
  for (const scheme of ['light', 'dark']) {
    const { page } = await phone(fam.k, { scheme });
    await gotoSettings(page);
    await page.waitForTimeout(1900); // 등장 움직임이 끝난 뒤
    await shot(page, `task14-settings-375-${scheme}.png`);
    await btn(page.locator('[data-view=settings]'), '아기 추가').click();
    await page.waitForSelector('[data-view="baby-edit"]');
    await page.getByLabel('이름', { exact: true }).fill('하늘');
    await page.waitForTimeout(1900);
    await shot(page, `task14-baby-edit-375-${scheme}.png`);
    await page.getByRole('button', { name: '뒤로' }).click();
    await page.locator('[data-row=siri]').click();
    if (scheme === 'light') await btn(page, '주소 만들기').click();
    else { await btn(page, '새 주소 만들기').click(); await btn(sheet(page), '만들기').click(); }
    await page.locator('[data-key-row]').first().waitFor();
    await page.waitForTimeout(1900);
    if (scheme === 'light') await shot(page, `task14-siri-375-${scheme}.png`);
    else await shot(page, `task14-siri-375-${scheme}.png`);
  }
});

test('시리: 단축어 앱에 다녀오느라 토닥이 꺼져도 주소가 남아 있음, 다른 기기에서는 새로 만들기를 묻고, 로그아웃하면 지워짐', async () => {
  const { fam } = await boot();
  const { page } = await phone(fam.k);
  await gotoSettings(page);
  await page.locator('[data-row=siri]').click();
  await btn(page, '주소 만들기').click();
  const row = (p) => p.locator('[data-key-row="주소"]');
  await row(page).waitFor();
  const url = await row(page).locator('b').innerText();
  await page.reload();
  await page.waitForSelector('[data-view="home"] .baby');
  await gotoSettings(page);
  await page.locator('[data-row=siri]').click();
  assert.equal(await row(page).locator('b').innerText(), url);
  const two = await phone(fam.k);
  await gotoSettings(two.page);
  await two.page.locator('[data-row=siri]').click();
  assert.equal(await row(two.page).count(), 0);
  await btn(two.page, '새 주소 만들기').click();
  await btn(sheet(two.page), '취소').click();
  await sheet(two.page).waitFor({ state: 'detached' });
  assert.equal(await (await fetch(url + encodeURIComponent('하준 소변'))).text(), '하준 소변 저장', '취소 뒤에도 옛 주소가 통함');
  await page.evaluate(() => import('./js/auth.js').then((m) => m.logout()));
  assert.equal(await page.evaluate(() => localStorage.getItem('bl.siri')), null);
});

// ───────── 버튼 설정(설계 14.6) ─────────
const BASE8 = [['분유', 'bottle', 'time'], ['모유', 'breast', 'time'], ['수면', 'moon', 'time'], ['소변', 'drop', 'once'], ['대변', 'poo', 'once'], ['체온', 'temp', 'value'], ['체중', 'scale', 'value'], ['특이사항', 'note', 'memo']]
  .map(([n, icon, kind]) => ({ id: n, name: n, icon, kind, on: true, base: true }));
const gotoHome = async (page) => { await page.locator('.tabbar button', { hasText: '홈' }).click(); await page.waitForSelector('[data-view="home"] :is(.baby,.tcard)'); };
const gotoButtons = async (page) => { await gotoSettings(page); await page.locator('[data-row=buttons]').click(); await page.waitForSelector('[data-view=buttons] .blist .row'); };
const homeOrder = (page) => page.locator('.baby').first().locator('.acts8 .a8').allInnerTexts();
const rowIds = (page) => page.locator('[data-view=buttons] .blist .row').evaluateAll((rs) => rs.map((r) => r.dataset.btn));
async function until(fn, ms = 8000) {
  const t = Date.now();
  let last;
  while (Date.now() - t < ms) { last = await fn(); if (last) return last; await new Promise((r) => setTimeout(r, 150)); }
  assert.fail('기다려도 안 됨: ' + JSON.stringify(last));
}
const serverButtons = async (k) => (await pull(k)).settings.buttons;
/** 손잡이를 끌어 from 줄을 to 줄 자리로(마우스 = pointer) */
async function dragRow(page, from, to) {
  const hd = await page.locator(`[data-btn="${from}"] .hd`).boundingBox();
  const tg = await page.locator(`[data-btn="${to}"]`).boundingBox();
  const x = hd.x + hd.width / 2, y = hd.y + hd.height / 2;
  await page.mouse.move(x, y);
  await page.mouse.down();
  const ty = tg.y + (tg.y < hd.y ? tg.height * 0.25 : tg.height * 0.75);
  await page.mouse.move(x, ty, { steps: 12 });
  await page.mouse.up();
}
/** [+ 버튼 추가] 창에서 채우고 추가 */
async function addButton(page, { name, kind = '시간', icon, unit, step }) {
  await page.locator('.addb').click();
  const sh = sheet(page);
  await sh.waitFor();
  await sh.getByLabel('이름', { exact: true }).fill(name);
  if (icon) await sh.getByRole('button', { name: icon, exact: true }).click();
  if (kind !== '시간') await btn(sh, kind).click();
  if (unit !== undefined) await sh.getByLabel('단위', { exact: true }).fill(unit);
  if (step !== undefined) await sh.getByLabel('눈금 간격', { exact: true }).fill(String(step));
  await btn(sh, '추가').click();
  await sh.waitFor({ state: 'detached' });
}

test('버튼: 기본 8개(종류 글), 끌어서 순서 바꾸면 홈 순서가 바뀌고 다른 기기도 받아오기 후 같음, 끄면 홈·태블릿에서 숨김', async () => {
  const { fam } = await boot();
  const dad = await joinAs(srv, fam.k, '기록', { id: 1002, nickname: '아빠' });
  const { page, errors } = await phone(fam.k);
  const other = await phone(dad.k);
  assert.deepEqual(await homeOrder(other.page), ['분유', '모유', '수면', '소변', '대변', '체온', '체중', '특이사항']);
  await gotoSettings(page);
  assert.equal(await page.locator('[data-row=buttons] .v').innerText(), '8개');
  await gotoButtons(page);
  assert.equal(await page.locator('[data-view=buttons] .top h3').innerText(), '버튼');
  assert.equal(await page.locator('.note2').innerText(), '끌어서 순서 바꾸기 · 끄면 홈에서 숨김');
  assert.deepEqual(await page.locator('.blist .row').evaluateAll((rs) => rs.map((r) => [r.querySelector('b').textContent, r.querySelector('small').textContent])),
    [['분유', '시간 · 양'], ['모유', '시간'], ['수면', '시간'], ['소변', '한 번'], ['대변', '한 번'], ['체온', '숫자 · 도'], ['체중', '숫자 · kg'], ['특이사항', '글']]);
  assert.equal(await page.locator('.blist .hd').count(), 8);
  // 수면을 맨 위로
  await dragRow(page, '수면', '분유');
  assert.deepEqual((await rowIds(page)).slice(0, 3), ['수면', '분유', '모유']);
  await until(async () => (await serverButtons(fam.k))?.[0]?.id === '수면');
  await gotoHome(page);
  assert.deepEqual((await homeOrder(page)).slice(0, 3), ['수면', '분유', '모유']);
  // 다른 기기: 받아오기 뒤 같은 순서
  await nudge(other.page);
  await other.page.waitForFunction(() => document.querySelector('.baby .acts8 .a8')?.textContent === '수면');
  // 모유 끄기 → 홈에서 숨김
  await gotoButtons(page);
  await page.locator('[data-btn="모유"] .sw2').click();
  assert.equal(await page.locator('[data-btn="모유"] .sw2').getAttribute('aria-checked'), 'false');
  assert.equal(await page.locator('[data-btn="모유"]').evaluate((e) => e.classList.contains('off')), true);
  await until(async () => (await serverButtons(fam.k))?.find((b) => b.id === '모유')?.on === false);
  await gotoHome(page);
  assert.deepEqual(await homeOrder(page), ['수면', '분유', '소변', '대변', '체온', '체중', '특이사항']);
  const tab = await phone(fam.k, { width: 1180, height: 820 });
  assert.deepEqual(await tab.page.locator('.tcard').first().locator('.tl8').evaluateAll((ts) => ts.map((t) => t.dataset.item)), ['수면', '분유', '소변', '대변', '체온', '체중', '특이사항']);
  // 다시 열어도(사본) 그대로
  await page.reload();
  await page.waitForSelector('[data-view="home"] .baby');
  assert.equal((await homeOrder(page))[0], '수면');
  assert.deepEqual(errors, []);
});

test('버튼 추가: 터미타임(시간) → 홈 맨 뒤 → 시작(오늘 목록 진행 중) → 종료 → 최근 기록 칸 "터미타임 HH:MM – HH:MM · 20분", 시트 항목 터미타임', async () => {
  const { fam, babies } = await boot();
  const { page, errors } = await phone(fam.k, { clock: Date.now() });
  await gotoButtons(page);
  await addButton(page, { name: '터미타임' });
  await toast(page).filter({ hasText: '터미타임 버튼 추가' }).waitFor();
  const row = page.locator('[data-btn]', { hasText: '터미타임' });
  assert.equal(await row.locator('.newtag').innerText(), '추가');
  assert.equal(await row.locator('small').innerText(), '시간');
  assert.equal(await row.locator('.ri svg').count(), 1);
  const saved = await until(async () => (await serverButtons(fam.k))?.find((b) => b.name === '터미타임'));
  assert.deepEqual([saved.kind, saved.icon, saved.on, saved.base], ['time', 'blocks', true, undefined]);
  await gotoHome(page);
  assert.equal((await homeOrder(page)).at(-1), '터미타임');
  const card = page.locator('.baby').first();
  await card.locator('.a8[data-item="터미타임"]').click();
  const liveRow = card.locator('.now[data-item="터미타임"]');
  await liveRow.waitFor();
  assert.match(await liveRow.locator('.when').innerText(), /^\d\d:\d\d 시작$/);
  assert.equal(await card.locator('.a8[data-item="터미타임"]').evaluate((e) => e.classList.contains('on')), true);
  await page.locator('.tabbar button', { hasText: '오늘' }).click();
  await page.locator('[data-view=today]').getByRole('button', { name: '목록', exact: true }).click();
  const it = page.locator('.tl .it', { hasText: '터미타임' });
  await it.waitFor();
  assert.equal(await it.locator('.ct').innerText(), '진행 중');
  assert.equal(await it.locator('.ct.live').count(), 1);
  await gotoHome(page);
  await page.clock.fastForward('20:00');
  await btn(card.locator('.now[data-item="터미타임"]'), '종료').click();
  const doneRow = card.locator('.now.done[data-item="터미타임"]');
  await doneRow.waitFor();
  assert.match(await doneRow.locator('.when').innerText(), /^(어제 )?\d\d:\d\d – \d\d:\d\d \(.+\)$/); // 자정 넘으면 "어제"
  assert.equal(await doneRow.locator('.val').innerText(), '20분');
  const rec = await until(async () => (await pull(fam.k)).records.find((r) => r.item === '터미타임' && r.end !== null && !r.deleted));
  assert.equal(rec.babyId, babies[0].id);
  assert.equal(Math.round((rec.end - rec.start) / 60e3), 20);
  await page.locator('.tabbar button', { hasText: '오늘' }).click();
  await page.locator('.tl .it', { hasText: '20분' }).waitFor();
  assert.deepEqual(errors, []);
});

test('버튼 추가: 숫자(이유식 · g · 10씩) → 눈금 창 → 저장 "100g", 한 번(목욕) → 바로 기록 [취소]', async () => {
  const { fam } = await boot();
  const { page, errors } = await phone(fam.k);
  await gotoButtons(page);
  await page.locator('.addb').click();
  let sh = sheet(page);
  await sh.waitFor();
  await btn(sh, '숫자').click();
  assert.equal(await sh.locator('.khint').innerText(), '누르면 눈금 창에서 숫자 입력');
  assert.equal(await sh.getByLabel('눈금 간격', { exact: true }).inputValue(), '1');
  await sh.getByLabel('이름', { exact: true }).fill('이유식');
  await sh.getByRole('button', { name: '그릇', exact: true }).click();
  assert.equal(await btn(sh, '추가').getAttribute('aria-disabled'), 'true', '단위가 없으면 꺼짐');
  await sh.getByLabel('단위', { exact: true }).fill('g');
  await sh.getByLabel('눈금 간격', { exact: true }).fill('10');
  assert.equal(await btn(sh, '추가').getAttribute('aria-disabled'), 'false');
  await btn(sh, '추가').click();
  await sh.waitFor({ state: 'detached' });
  assert.equal(await page.locator('[data-btn]', { hasText: '이유식' }).locator('small').innerText(), '숫자 · g');
  await addButton(page, { name: '목욕', kind: '한 번', icon: '목욕' });
  const list = await until(async () => { const b = await serverButtons(fam.k); return b && b.length === 10 && b; });
  assert.deepEqual(list.slice(8).map((b) => [b.name, b.kind, b.icon, b.unit, b.step]), [['이유식', 'value', 'bowl', 'g', 10], ['목욕', 'once', 'bath', undefined, undefined]]);
  await gotoHome(page);
  const card = page.locator('.baby').first();
  await card.locator('.a8[data-item="이유식"]').click();
  sh = sheet(page);
  await sh.waitFor();
  assert.equal(await sh.locator('h4').innerText(), '하준 이유식');
  assert.equal(await sh.locator('.ml').innerText(), '100g');
  assert.ok(await sh.locator('.ruler .tk').count() > 100);
  await btn(sh, '저장').click();
  await toast(page).filter({ hasText: '하준 이유식 100g 저장' }).waitFor();
  await card.locator('.now.done[data-item="이유식"] .val', { hasText: '100g' }).waitFor();
  const v = await until(async () => (await pull(fam.k)).records.find((r) => r.item === '이유식'));
  assert.equal(Number(v.value), 100);
  await card.locator('.a8[data-item="목욕"]').click();
  await toast(page).filter({ hasText: '하준 목욕 저장' }).waitFor();
  assert.equal(await sheet(page).count(), 0, '한 번 버튼은 창 없이 바로');
  await until(async () => (await pull(fam.k)).records.some((r) => r.item === '목욕' && !r.deleted));
  await btn(toast(page), '취소').click();
  await until(async () => (await pull(fam.k)).records.find((r) => r.item === '목욕')?.deleted === true);
  assert.deepEqual(errors, []);
});

test('버튼 추가 창: 이름 7자면 [추가] 꺼짐(7/6), 같은 이름·기본 이름 막음, 띄어쓰기 안 됨', async () => {
  const { fam } = await boot();
  await api(srv, 'settings.save', { k: fam.k, settings: { buttons: [...BASE8, { id: 'c1', name: '터미타임', icon: 'blocks', kind: 'time', on: false }] } });
  const { page } = await phone(fam.k);
  await gotoButtons(page);
  await page.locator('.addb').click();
  const sh = sheet(page);
  await sh.waitFor();
  const name = sh.getByLabel('이름', { exact: true });
  const add = btn(sh, '추가');
  assert.equal(await add.getAttribute('aria-disabled'), 'true', '비면 꺼짐');
  await name.fill('터미타임놀이시');
  assert.equal(await sh.locator('.fin small').first().innerText(), '7/6');
  assert.equal(await add.getAttribute('aria-disabled'), 'true');
  assert.equal(await sh.locator('.msgline').innerText(), '이름 6자까지');
  await name.fill('터미타임놀이');
  assert.equal(await add.getAttribute('aria-disabled'), 'false', '6자는 됨');
  for (const n of ['터미타임', '수면', '유축']) {
    await name.fill(n);
    assert.equal(await add.getAttribute('aria-disabled'), 'true', n);
    assert.equal(await sh.locator('.msgline').innerText(), '같은 이름 있음');
  }
  await name.fill('터미 타임');
  assert.equal(await add.getAttribute('aria-disabled'), 'true');
  await add.dispatchEvent('click');
  assert.equal(await sh.count(), 1, '꺼진 [추가]는 닫지 않음');
});

test('버튼: 기록·보기 권한은 읽기만(손잡이·[버튼 추가] 없음, 켜기 꺼짐)', async () => {
  const { fam } = await boot();
  const dad = await joinAs(srv, fam.k, '기록', { id: 1002, nickname: '아빠' });
  const gma = await joinAs(srv, fam.k, '보기', { id: 1003, nickname: '할머니' });
  for (const k of [dad.k, gma.k]) {
    const { page } = await phone(k);
    await gotoButtons(page);
    assert.equal(await page.locator('.blist .row').count(), 8);
    assert.equal(await page.locator('.blist .hd').count(), 0);
    assert.equal(await page.locator('.addb').count(), 0);
    assert.equal(await page.locator('.blist .sw2:disabled').count(), 8);
    assert.equal(await page.locator('.note2').innerText(), '관리자만 바꿈');
  }
});

test('통계 그 외: 새 버튼마다 카드(횟수·하루 횟수·총 시간), 기록이 없는 버튼은 카드 없음', async () => {
  const { fam, babies } = await boot();
  await api(srv, 'settings.save', { k: fam.k, settings: { buttons: [...BASE8,
    { id: 'c1', name: '터미타임', icon: 'blocks', kind: 'time', on: true },
    { id: 'c2', name: '목욕', icon: 'bath', kind: 'once', on: true }] } });
  const t = Date.now() - 2 * DAY;
  await addRecs(srv, fam.k, [
    { babyId: babies[0].id, item: '터미타임', start: t, end: t + 15 * 60e3 },
    { babyId: babies[0].id, item: '터미타임', start: t + 3600e3, end: t + 3600e3 + 20 * 60e3 },
    { babyId: babies[1].id, item: '터미타임', start: t, end: t + 10 * 60e3 },
  ]);
  const { page, errors } = await phone(fam.k);
  await page.locator('.tabbar button', { hasText: '통계' }).click();
  await page.locator('[data-cat=other]').click();
  const c = page.locator('[data-card="c:터미타임"]');
  await c.waitFor();
  assert.equal(await c.locator('.ch').innerText(), '그 외 · 터미타임');
  const cells = (row) => c.locator('.tbl .r', { hasText: row }).first().locator('b').allInnerTexts();
  assert.deepEqual(await cells('하루 횟수'), ['0.7회', '0.3회'], '처음 적은 날부터 3일에 2번·1번');
  assert.deepEqual(await c.locator('.tbl .r', { hasText: /^횟수/ }).first().locator('b').allInnerTexts(), ['2회', '1회']);
  assert.deepEqual(await cells('총 시간'), ['35분', '10분']);
  assert.equal(await page.locator('[data-card="c:목욕"]').count(), 0);
  assert.equal(await page.locator('.prow .seg').isVisible(), false, '표뿐이라 고르기 칸 없음');
  assert.deepEqual(errors, []);
});

test('시리: 새 시간 버튼 "하준 터미타임 시작" → 기록, 홈에 진행 중', async () => {
  const { fam } = await boot();
  await api(srv, 'settings.save', { k: fam.k, settings: { buttons: [...BASE8, { id: 'c1', name: '터미타임', icon: 'blocks', kind: 'time', on: true }] } });
  const siri = (await api(srv, 'siri.key', { k: fam.k })).siriKey;
  const say = async (text) => (await fetch(srv.execUrl, { method: 'POST', headers: { 'Content-Type': 'text/plain;charset=utf-8' }, body: JSON.stringify({ siri, say: text }) })).text();
  const { page } = await phone(fam.k);
  assert.equal(await say('하준 터미타임 시작'), '하준 터미타임 시작');
  assert.equal(await say('하준 수영 시작'), '이름이나 항목 확인 필요');
  await nudge(page);
  await page.locator('.baby').first().locator('.now[data-item="터미타임"]').waitFor();
  const recs = (await pull(fam.k)).records.filter((r) => r.item === '터미타임');
  assert.equal(recs.length, 1);
  assert.equal(recs[0].end, null);
});

test('버튼 화면·추가 창: 폭 320 넘침 없음, 누르는 곳 40px·글자 12px 이상, 밝게·어둡게 그림', async () => {
  const { fam } = await boot();
  await api(srv, 'settings.save', { k: fam.k, settings: { buttons: [...BASE8.map((b) => (b.id === '모유' ? { ...b, on: false } : b)), { id: 'c1', name: '터미타임놀이', icon: 'blocks', kind: 'time', on: true }] } });
  const check = async (page, label, sel) => {
    await noHScroll(page);
    const bad = await page.evaluate((s) => {
      const out = [];
      for (const root of document.querySelectorAll(s)) {
        for (const e of root.querySelectorAll('button, a, input, [role=button], [role=switch]')) {
          const r = e.getBoundingClientRect();
          if (!r.width || !r.height) continue;
          if (r.height < 39.5 || r.width < 39.5) out.push(`누름 ${e.tagName} ${e.textContent.trim().slice(0, 10)} ${Math.round(r.width)}x${Math.round(r.height)}`);
        }
        for (const e of root.querySelectorAll('*')) {
          if (![...e.childNodes].some((n) => n.nodeType === 3 && n.textContent.trim())) continue;
          const fs = parseFloat(getComputedStyle(e).fontSize);
          if (fs < 12) out.push(`글자 ${e.textContent.trim().slice(0, 10)} ${fs}`);
          if (e.scrollWidth > e.clientWidth + 1 && getComputedStyle(e).overflow === 'visible' && e.clientWidth) out.push(`넘침 ${e.textContent.trim().slice(0, 10)}`);
        }
      }
      return out;
    }, sel);
    assert.deepEqual(bad, [], label);
  };
  for (const scheme of ['light', 'dark']) {
    const { page } = await phone(fam.k, { width: 320, scheme });
    await gotoButtons(page);
    await check(page, `버튼 320 ${scheme}`, '#screen');
    await page.locator('.addb').click();
    await sheet(page).waitFor();
    await btn(sheet(page), '숫자').click();
    await sheet(page).getByLabel('이름', { exact: true }).fill('터미타임놀이시');
    await check(page, `추가 창 320 ${scheme}`, '.sheet');
    await page.waitForTimeout(700);
    await shot(page, `21/settings-buttons-add-320-${scheme}.png`);
    await page.keyboard.press('Escape');
    await sheet(page).waitFor({ state: 'detached' });
    await gotoHome(page);
    await check(page, `홈 9개 320 ${scheme}`, '#screen');
    assert.equal(await page.locator('.baby').first().locator('.a8[data-item="터미타임놀이"]').getAttribute('aria-label'), '터미타임놀이');
  }
});

test('버튼: 저장이 안 되면(연결 끊김) 화면은 바로, 받아온 옛 값에 덮이지 않고, 다시 되면 서버에 저장', async () => {
  const { fam } = await boot();
  const { page, errors } = await phone(fam.k);
  // settings.save만 끊김(받아오기는 됨 → 서버의 옛 값이 계속 옴)
  const block = (route) => { let b = {}; try { b = JSON.parse(route.request().postData() || '{}'); } catch {} return b.a === 'settings.save' ? route.abort('internetdisconnected') : route.continue(); };
  await page.route(srv.execUrl, block);
  await gotoButtons(page);
  await page.locator('[data-btn="대변"] .sw2').click();
  assert.equal(await page.locator('[data-btn="대변"] .sw2').getAttribute('aria-checked'), 'false');
  await gotoHome(page);
  assert.equal((await homeOrder(page)).includes('대변'), false);
  const pulled = page.waitForResponse((r) => r.url() === srv.execUrl && (r.request().postData() || '').includes('"pull"'));
  await nudge(page);
  await (await pulled).finished();
  await page.evaluate(() => new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r))));
  assert.equal((await homeOrder(page)).includes('대변'), false, '받아온 옛 값에 덮이지 않음');
  assert.equal(await serverButtons(fam.k), null, '아직 서버에는 없음');
  assert.ok(await page.evaluate(() => localStorage.getItem('bl.buttonsq')));
  await page.unroute(srv.execUrl, block);
  await page.evaluate(() => window.dispatchEvent(new Event('online')));
  await until(async () => (await serverButtons(fam.k))?.find((b) => b.id === '대변')?.on === false);
  await page.waitForFunction(() => localStorage.getItem('bl.buttonsq') === null);
  assert.equal((await homeOrder(page)).includes('대변'), false);
  assert.deepEqual(errors, []);
});

test('버튼: 인터넷 없이 새 시간 버튼 추가 + 바로 시작 → 다시 연결(버튼 저장이 느려도) → 버튼 먼저, 기록도 남음', async () => {
  const { fam, babies } = await boot();
  const { page, ctx, errors } = await phone(fam.k);
  const sent = [];
  page.on('request', (r) => { if (r.method() !== 'POST') return; try { const a = JSON.parse(r.postData()).a; if (a === 'ops' || a === 'settings.save') sent.push(a); } catch {} });
  await gotoButtons(page);
  await ctx.setOffline(true);
  await addButton(page, { name: '터미타임' });
  await gotoHome(page);
  const card = page.locator('.baby').first();
  await card.locator('.a8[data-item="터미타임"]').click();
  await card.locator('.now[data-item="터미타임"]').waitFor();
  // 버튼 저장 답이 1초 늦음: 예전에는 기록이 먼저 닿아 bad_item → 지워짐
  const slow = async (route) => { let b = {}; try { b = JSON.parse(route.request().postData() || '{}'); } catch {} if (b.a === 'settings.save') await new Promise((r) => setTimeout(r, 1000)); return route.continue(); };
  await page.route(srv.execUrl, slow);
  await ctx.setOffline(false);
  await page.evaluate(() => window.dispatchEvent(new Event('online')));
  const rec = await until(async () => (await pull(fam.k)).records.find((r) => r.item === '터미타임' && !r.deleted), 12000);
  assert.equal(rec.babyId, babies[0].id);
  assert.equal(rec.end, null);
  assert.ok((await serverButtons(fam.k)).some((b) => b.name === '터미타임'));
  assert.ok(sent.indexOf('settings.save') >= 0 && sent.indexOf('settings.save') < sent.indexOf('ops'), '버튼 먼저: ' + sent.join(','));
  await page.waitForFunction(() => localStorage.getItem('bl.outbox') === '[]' && localStorage.getItem('bl.buttonsq') === null);
  await card.locator('.now[data-item="터미타임"]').waitFor();
  assert.equal(await card.locator('.now[data-item="터미타임"] .when').innerText().then((t) => /시작$/.test(t)), true, '진행 중 그대로');
  await page.unroute(srv.execUrl, slow);
  assert.deepEqual(errors, []);
});

test('버튼: 시트의 버튼 줄에 모르는 아이콘이 있어도 홈·태블릿·오늘·설정이 그려지고 별 아이콘으로', async () => {
  const { fam, babies } = await boot();
  await api(srv, 'settings.save', { k: fam.k, settings: { buttons: [...BASE8, { id: 'c1', name: '터미타임', icon: 'blocks', kind: 'time', on: true }] } });
  assert.equal((await api(srv, 'settings.save', { k: fam.k, settings: { buttons: [...BASE8, { id: 'c2', name: '놀이', icon: 'rocket', kind: 'once', on: true }] } })).err, 'bad_request', '서버는 모르는 아이콘을 막음');
  // 시트를 손으로 고친 것처럼(또는 새 판의 아이콘)
  const sh = srv.google.ss.getSheetByName('설정');
  const key = [...sh.cells].find(([, v]) => v === '버튼')[0].split(',');
  sh._set(+key[0], +key[1] + 1, JSON.stringify([...BASE8, { id: 'c1', name: '터미타임', icon: 'rocket', kind: 'time', on: true }]));
  const now = Date.now(), today = Math.floor((now + 9 * 3600e3) / 86400e3) * 86400e3 - 9 * 3600e3; // 자정 직후에 돌려도 오늘 목록에 보이게
  const t = Math.max(now - 3600e3, today);
  await addRecs(srv, fam.k, [{ babyId: babies[0].id, item: '터미타임', start: t, end: Math.min(t + 15 * 60e3, now) }]);
  const { page, errors } = await phone(fam.k);
  const a = page.locator('.baby').first().locator('.a8[data-item="터미타임"]');
  await a.waitFor();
  assert.equal(await a.locator('svg').count(), 1);
  await page.locator('.tabbar button', { hasText: '오늘' }).click();
  await page.locator('[data-view=today]').getByRole('button', { name: '목록', exact: true }).click();
  await page.locator('.tl .it', { hasText: '터미타임' }).waitFor();
  await gotoButtons(page);
  await page.locator('[data-btn="c1"] .ri svg').waitFor();
  const tab = await phone(fam.k, { width: 1180, height: 820 });
  await tab.page.locator('.tcard').first().locator('.tl8[data-item="터미타임"]').waitFor();
  assert.deepEqual(tab.errors, []);
  assert.deepEqual(errors, []);
});

test('버튼: 새 글 버튼(종류 글)은 누르면 글 창 → 저장하면 항목 = 버튼 이름, 글 = memo', async () => {
  const { fam, babies } = await boot();
  await api(srv, 'settings.save', { k: fam.k, settings: { buttons: [...BASE8, { id: 'c1', name: '일기', icon: 'book', kind: 'memo', on: true }] } });
  const { page, errors } = await phone(fam.k);
  const card = page.locator('.baby').first();
  await card.locator('.a8[data-item="일기"]').click();
  const sh = sheet(page);
  await sh.waitFor();
  assert.equal(await sh.locator('.shh h4').innerText(), '하준 일기');
  assert.equal(await btn(sh, '모아보기').count(), 0, '모아보기는 특이사항만');
  await sh.getByLabel('일기', { exact: true }).fill('처음 뒤집기');
  await btn(sh, '저장').click();
  await toast(page).filter({ hasText: '하준 일기 저장' }).waitFor();
  const rec = await until(async () => (await pull(fam.k)).records.find((r) => r.item === '일기' && !r.deleted));
  assert.deepEqual([rec.babyId, rec.memo], [babies[0].id, '처음 뒤집기']);
  assert.deepEqual(errors, []);
});
