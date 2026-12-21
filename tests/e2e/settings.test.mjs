// 설정 · 아기 추가 · 가족 · 초대 · 시리 열쇠: 사용자처럼 누르기 (폭 375, 320 확인).
import test, { before, after, afterEach } from 'node:test';
import assert from 'node:assert/strict';
import { mkdirSync } from 'node:fs';
import { chromium } from './pw.mjs';
import { startServer } from './server.mjs';
import { api, setupFamily, joinAs, seedBabies, addRecs, openPhone, noHScroll } from './helpers.mjs';

const SHOTS = '/tmp/claude-0/s/454356523940/scratchpad/';
mkdirSync(SHOTS, { recursive: true });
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
const gotoSettings = async (page) => { await page.locator('.tabbar button', { hasText: '설정' }).click(); await page.waitForSelector('[data-view="settings"] .gl'); };
const sheet = (page) => page.locator('.sheet:not(.closing)');
const toast = (page) => page.locator('.toast:not(.hide)');
const btn = (loc, name) => loc.getByRole('button', { name, exact: true });
const lsGet = (page, k) => page.evaluate((x) => localStorage.getItem(x), k);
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

test('설정 화면: 그룹 4개, 아기 줄(남아 · D+49), 가족 줄과 권한 태그, 기록 줄, 내 정보', async () => {
  const { fam } = await boot();
  const dad = await joinAs(srv, fam.k, '기록', { id: 1002, nickname: '아빠' });
  await joinAs(srv, fam.k, '보기', { id: 1003, nickname: '할머니' });
  const { page, errors } = await phone(fam.k);
  await gotoSettings(page);
  const labels = await page.locator('[data-view=settings] .gl').evaluateAll((els) => els.map((e) => e.firstChild.textContent.trim()));
  assert.deepEqual(labels, ['아기', '가족', '기록', '내 정보']);
  assert.equal(await page.locator('[data-view=settings] .top h3').innerText(), '설정');
  assert.equal(await babyRow(page, '하준').locator('.v').innerText(), '남아 · D+49');
  assert.equal(await babyRow(page, '서아').locator('.v').innerText(), '여아 · D+49');
  assert.equal(await babyRow(page, '하준').locator('.ph0').count(), 1, '사진 자리는 빈 그림');
  assert.deepEqual(await page.locator('[data-member]').evaluateAll((els) => els.map((e) => [e.querySelector('.nm').textContent, e.querySelector('.tag').textContent, e.querySelector('.person').firstChild.textContent, !!e.querySelector('.mk svg')])),
    [['엄마', '관리자', '엄', true], ['아빠', '기록', '아', true], ['할머니', '보기', '할', true]]);
  assert.equal(await page.locator('.tag.own').count(), 1);
  assert.equal(await page.locator('[data-row=night] .v').innerText(), '19:00–07:00');
  const sheetLink = page.locator('[data-row=sheet]');
  const url = (await pull(fam.k)).settings.sheetUrl;
  assert.match(url, /^https:\/\/docs\.google\.com\/spreadsheets\//);
  assert.equal(await sheetLink.getAttribute('href'), url);
  assert.equal(await sheetLink.getAttribute('target'), '_blank');
  assert.equal(await sheetLink.locator('.v').innerText(), '열기');
  assert.equal(await page.locator('[data-row=siri] .v').innerText(), '설정');
  assert.deepEqual(await page.locator('[data-group="내 정보"] .row').evaluateAll((els) => els.map((e) => e.firstChild.textContent)), ['내 이름', '홈 화면 앱 연결 코드', '로그아웃', '다른 기록으로 바꾸기']);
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
  await btn(page.locator('[data-view=settings]'), '추가').click();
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
  await page.getByLabel('생일 날짜').fill(kstDate(birth));
  await page.getByLabel('생일 시각').fill('10:14');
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
  await gotoSettings(admin.page);
  await member(admin.page, '할머니').click();
  await btn(sheet(admin.page), '보기').click();
  await member(admin.page, '할머니').locator('.tag', { hasText: '보기' }).waitFor();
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
  assert.equal(await g.page.locator('[data-view=settings] .gl button').count(), 0);
  assert.equal(await g.page.locator('[data-member] , [data-baby-row]').evaluateAll((els) => els.every((e) => e.tagName === 'DIV')), true);
  assert.equal(await g.page.locator('[data-row=night]').evaluate((e) => e.tagName), 'DIV');
  assert.equal(await g.page.locator('[data-row=siri]').count(), 0);
  assert.equal(await g.page.locator('[data-row=name]').count(), 1, '내 이름은 보기도 바꿈');
});

test('내보내기: 확인 → 할머니는 다음 받아오기에서 로그인 화면, 열쇠·사본·보낼 목록 지워지고 주소는 남음', async () => {
  const { fam } = await boot();
  const gma = await joinAs(srv, fam.k, '보기', { id: 1003, nickname: '할머니' });
  const admin = await phone(fam.k);
  const g = await phone(gma.k);
  await gotoSettings(admin.page);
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

test('마지막 관리자는 낮출 수 없음, 내 줄에는 내보내기 없음', async () => {
  const { fam } = await boot();
  const { page } = await phone(fam.k);
  await gotoSettings(page);
  await member(page, '엄마').click();
  assert.equal(await btn(sheet(page), '내보내기').count(), 0);
  await btn(sheet(page), '기록').click();
  await sheet(page).locator('.msgline').filter({ hasText: '마지막 관리자' }).waitFor();
  assert.equal(await member(page, '엄마').locator('.tag').innerText(), '관리자');
  assert.equal((await pull(fam.k)).me.role, '관리자');
});

test('가족이 아닌 권한: 기록은 가족 메뉴·초대·밤잠 편집 없음, 아기는 추가·수정 됨', async () => {
  const { fam } = await boot();
  const dad = await joinAs(srv, fam.k, '기록', { id: 1002, nickname: '아빠' });
  const { page } = await phone(dad.k);
  await gotoSettings(page);
  assert.equal(await btn(page.locator('[data-view=settings]'), '초대').count(), 0);
  assert.equal(await btn(page.locator('[data-view=settings]'), '추가').count(), 1);
  assert.equal(await page.locator('[data-member]').evaluateAll((els) => els.every((e) => e.tagName === 'DIV')), true);
  await page.locator('[data-member]', { hasText: '엄마' }).click({ force: true });
  assert.equal(await sheet(page).count(), 0);
  assert.equal(await page.locator('[data-row=night]').evaluate((e) => e.tagName), 'DIV');
  assert.equal(await page.locator('[data-row=night] .v').innerText(), '19:00–07:00');
  assert.equal(await babyRow(page, '하준').evaluate((e) => e.tagName), 'BUTTON');
});

test('초대: 권한 고르고 링크 만들기 → 공유(없으면 복사), 7일 뒤 만료, 링크 모양', async () => {
  const { fam } = await boot();
  const a = await phone(fam.k, { init: () => { window.__shared = []; navigator.share = async (d) => { window.__shared.push(d); }; } });
  await gotoSettings(a.page);
  await btn(a.page.locator('[data-view=settings]'), '초대').click();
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
  await btn(b.page.locator('[data-view=settings]'), '초대').click();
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
  assert.equal(await inp.inputValue(), '아빠');
  await inp.fill('   ');
  await btn(sheet(page), '저장').click();
  await sheet(page).locator('.msgline', { hasText: '이름 확인 필요' }).waitFor();
  await inp.fill('아빠2');
  await btn(sheet(page), '저장').dblclick();
  await sheet(page).waitFor({ state: 'detached' });
  assert.equal(await page.locator('[data-row=name] .v').innerText(), '아빠2');
  await member(page, '아빠2').waitFor();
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
  await btn(b.page, '새 기록').click();
  await b.page.getByLabel('시트 주소').waitFor();
  assert.equal(await lsGet(b.page, 'bl.endpoint'), null);
});

test('연결 코드: 5분 세기와 함께 6자리가 보이고, 그 코드로 다른 기기가 들어옴', async () => {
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

test('시리: 열쇠 만들기 → 열쇠·시트 주소 복사, 안내 보기 링크, 새 열쇠는 한 번 묻고', async () => {
  const { fam } = await boot();
  const { page, ctx, errors } = await phone(fam.k);
  await ctx.grantPermissions(['clipboard-read', 'clipboard-write'], { origin: srv.url });
  await gotoSettings(page);
  await page.locator('[data-row=siri]').click();
  await page.waitForSelector('[data-view="siri"]');
  assert.equal(await page.locator('[data-view="siri"] h3').innerText(), '시리');
  const guide = page.getByRole('link', { name: '안내 보기' });
  assert.equal(await guide.getAttribute('href'), 'guide/siri.html');
  assert.equal(await guide.getAttribute('target'), '_blank');
  assert.equal(await page.locator('[data-key-row]').count(), 0);
  await noNull(page);
  await btn(page, '열쇠 만들기').click();
  const keyRow = page.locator('[data-key-row="열쇠"]');
  await keyRow.waitFor();
  const key = await keyRow.locator('b').innerText();
  assert.match(key, /^[0-9a-f]{32}$/);
  assert.equal(await page.locator('[data-key-row="시트 주소"] b').innerText(), srv.execUrl);
  await btn(keyRow, '복사').click();
  assert.equal(await page.evaluate(() => navigator.clipboard.readText()), key);
  await btn(page.locator('[data-key-row="시트 주소"]'), '복사').click();
  assert.equal(await page.evaluate(() => navigator.clipboard.readText()), srv.execUrl);
  // 두 번째: 묻기 → 취소하면 그대로
  await btn(page, '새 열쇠 만들기').click();
  await sheet(page).locator('h4', { hasText: '새 열쇠?' }).waitFor();
  assert.equal(await sheet(page).locator('small').innerText(), '예전 단축어는 멈춤');
  await btn(sheet(page), '취소').click();
  await sheet(page).waitFor({ state: 'detached' });
  assert.equal(await keyRow.locator('b').innerText(), key);
  await btn(page, '새 열쇠 만들기').click();
  await btn(sheet(page), '만들기').dblclick();
  await page.waitForFunction((k) => document.querySelector('[data-key-row="열쇠"] b').textContent !== k, key);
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
  await page.locator('[data-row=code]').click();
  await page.locator('[data-code]').waitFor();
  await check('설정');
  await btn(page.locator('[data-view=settings]'), '추가').click();
  await page.waitForSelector('[data-view="baby-edit"]');
  await page.getByLabel('이름', { exact: true }).fill('아주아주긴아기이름열두자이상');
  await check('아기 추가');
  const sw = await page.locator('.sw').evaluate((e) => { const r = e.getBoundingClientRect(); return [Math.round(r.top), Math.round(r.height)]; });
  assert.ok(sw[1] <= 41, `색 줄이 한 줄: ${sw}`);
  await page.getByRole('button', { name: '뒤로' }).click();
  await page.locator('[data-row=siri]').click();
  await btn(page, '열쇠 만들기').click();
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
    await page.screenshot({ path: `${SHOTS}task14-settings-375-${scheme}.png` });
    await btn(page.locator('[data-view=settings]'), '추가').click();
    await page.waitForSelector('[data-view="baby-edit"]');
    await page.getByLabel('이름', { exact: true }).fill('하늘');
    await page.waitForTimeout(1900);
    await page.screenshot({ path: `${SHOTS}task14-baby-edit-375-${scheme}.png` });
    await page.getByRole('button', { name: '뒤로' }).click();
    await page.locator('[data-row=siri]').click();
    if (scheme === 'light') await btn(page, '열쇠 만들기').click();
    else { await btn(page, '새 열쇠 만들기').click(); await btn(sheet(page), '만들기').click(); }
    await page.locator('[data-key-row]').first().waitFor();
    await page.waitForTimeout(1900);
    if (scheme === 'light') await page.screenshot({ path: `${SHOTS}task14-siri-375-${scheme}.png` });
    else await page.screenshot({ path: `${SHOTS}task14-siri-375-${scheme}.png` });
  }
});

test('시리: 앱을 다시 열어도 열쇠가 있으면 처음 누를 때부터 묻고, 취소하면 열쇠는 그대로', async () => {
  const { fam } = await boot();
  const { page } = await phone(fam.k);
  await gotoSettings(page);
  await page.locator('[data-row=siri]').click();
  await btn(page, '열쇠 만들기').click();
  await page.locator('[data-key-row="열쇠"]').waitFor();
  const key = await page.locator('[data-key-row="열쇠"] b').innerText();
  await page.reload();
  await page.waitForSelector('[data-view="home"] .baby');
  await gotoSettings(page);
  await page.locator('[data-row=siri]').click();
  assert.equal(await page.locator('[data-key-row]').count(), 0, '열쇠 글자는 다시 열면 보이지 않음');
  await btn(page, '새 열쇠 만들기').click();
  await sheet(page).locator('h4', { hasText: '새 열쇠?' }).waitFor();
  assert.equal(await sheet(page).locator('small').innerText(), '예전 단축어는 멈춤');
  await btn(sheet(page), '취소').click();
  await sheet(page).waitFor({ state: 'detached' });
  assert.equal(await page.locator('[data-key-row]').count(), 0, '취소하면 만들지 않음');
  // 취소 뒤에도 옛 열쇠가 그대로 통함(잘못된 열쇠와 답이 다름)
  const say = async (siri) => (await fetch(srv.execUrl, { method: 'POST', headers: { 'Content-Type': 'text/plain;charset=utf-8' }, body: JSON.stringify({ siri, say: '하준 소변' }) })).text();
  assert.notEqual(await say(key), await say('x'.repeat(32)));
});
