import test, { before, after } from 'node:test';
import assert from 'node:assert/strict';
import { chromium } from './pw.mjs';
import { startServer } from './server.mjs';

const SHOTS = '/tmp/claude-0/s/454356523940/scratchpad/';
let srv, browser;
const shared = {}; // 앞 시험에서 만든 관리자 열쇠와 초대 코드
before(async () => { srv = await startServer(); browser = await chromium.launch(); });
after(async () => { await browser?.close(); await srv?.close(); });

async function phone(width = 375) {
  const ctx = await browser.newContext({ viewport: { width, height: 720 }, deviceScaleFactor: 1, serviceWorkers: 'block' });
  const page = await ctx.newPage();
  const errors = [];
  page.on('pageerror', (e) => errors.push(String(e)));
  return { ctx, page, errors };
}
const btn = (page, name) => page.getByRole('button', { name, exact: true });
const lsGet = (page, k) => page.evaluate((x) => localStorage.getItem(x), k);
const api = async (a, body) => (await (await fetch(srv.execUrl, { method: 'POST', headers: { 'Content-Type': 'text/plain;charset=utf-8' }, body: JSON.stringify({ a, ...body }) })).json());
const noHScroll = async (page) => { const s = await page.evaluate(() => ({ sw: document.documentElement.scrollWidth, iw: window.innerWidth })); assert.ok(s.sw <= s.iw, JSON.stringify(s)); };

test('로그인 화면: 문구, 사진이 서서히 나타남, 좌우 스크롤 없음', async () => {
  for (const width of [375, 320]) {
    const { ctx, page, errors } = await phone(width);
    try {
      await page.goto(srv.url + '/');
      await page.waitForSelector('[data-view="login"] .lphoto .phimg');
      const op = () => page.evaluate(() => Number(getComputedStyle(document.querySelector('.lphoto .phimg')).opacity));
      assert.ok(await op() < 0.3, '처음에는 거의 투명');
      await page.waitForTimeout(1500);
      assert.equal(await op(), 1);
      assert.equal(await page.locator('.login h3').innerText(), '토닥');
      assert.equal(await page.locator('.login p').innerText(), '내 아이의 하루를 한곳에');
      await btn(page, '카카오로 시작').waitFor();
      assert.match(await page.locator('.fine').innerText(), /기록은 내 구글 드라이브에/);
      assert.equal(await page.locator('.tabbar button:visible').count(), 0);
      await noHScroll(page);
      const bg = await page.evaluate(() => getComputedStyle(document.querySelector('.phimg')).backgroundImage);
      assert.match(bg, /img\/login\.jpg/);
      const r = await page.evaluate(() => fetch('img/login.jpg').then((x) => x.blob()).then((b) => ({ n: b.size, t: b.type })));
      assert.equal(r.t, 'image/jpeg');
      if (width === 375) await page.screenshot({ path: SHOTS + 'task10-login-375.png' });
      assert.deepEqual(errors, []);
    } finally { await ctx.close(); }
  }
});

test('주소가 잘못되면 안내, 이미 만들어진 기록이 아니면 처음 시작이 됨(주소 확인)', async () => {
  const { ctx, page } = await phone();
  try {
    await page.goto(srv.url + '/');
    await page.getByRole('button', { name: '새 기록', exact: true }).click();
    await noHScroll(page);
    await page.getByLabel('시트 주소').fill('abc');
    await btn(page, '카카오로 시작').click();
    await page.getByText('주소 확인 필요').waitFor();
    await page.getByLabel('시트 주소').fill('http://127.0.0.1:1/exec');
    await btn(page, '카카오로 시작').click();
    await page.getByText('주소 확인 필요').waitFor();
    assert.equal(await lsGet(page, 'bl.pending'), null);
  } finally { await ctx.close(); }
});

test('처음 사람: 시트 주소 → 카카오 → 기록 이름 → 아기 추가, 관리자', async () => {
  const { ctx, page, errors } = await phone();
  try {
    srv.setKakaoUser({ id: 1001, nickname: '엄마' });
    await page.goto(srv.url + '/');
    await page.getByRole('button', { name: '새 기록', exact: true }).click();
    assert.equal(await page.locator('.tabbar button:visible').count(), 0);
    await page.getByLabel('시트 주소').fill(srv.execUrl);
    await btn(page, '카카오로 시작').click();
    await page.getByLabel('기록 이름').waitFor();
    // 이 화면에서 다시 열어도 주소는 기억하고, 뒤로 가면 로그인 화면
    assert.equal(await lsGet(page, 'bl.endpoint'), srv.execUrl);
    await page.reload();
    await page.waitForSelector('[data-view="login"]');
    assert.equal(await lsGet(page, 'bl.endpoint'), srv.execUrl);
    await page.getByRole('button', { name: '새 기록', exact: true }).click();
    await page.getByLabel('시트 주소').fill(srv.execUrl);
    await btn(page, '카카오로 시작').click();
    await page.getByLabel('기록 이름').waitFor();
    await page.getByRole('button', { name: '뒤로', exact: true }).click();
    await page.waitForSelector('[data-view="login"]');
    await page.getByRole('button', { name: '새 기록', exact: true }).click();
    await page.getByLabel('시트 주소').fill(srv.execUrl);
    await btn(page, '카카오로 시작').click();
    await page.getByLabel('기록 이름').waitFor();
    // 카카오에서 돌아온 주소는 code·state를 지움
    assert.doesNotMatch(page.url(), /code=|state=/);
    await page.getByLabel('기록 이름').fill('토닥이네');
    await btn(page, '시작').click();
    await page.waitForSelector('[data-view="baby-edit"]');
    assert.equal(await page.locator('[data-view="baby-edit"] h3').innerText(), '아기 추가');
    assert.equal(await page.locator('.tabbar button:visible').count(), 4);
    const key = await lsGet(page, 'bl.key');
    assert.equal(key.length, 32);
    assert.equal(await lsGet(page, 'bl.endpoint'), srv.execUrl);
    assert.equal(await lsGet(page, 'bl.pending'), null);
    const hash = new URL(page.url()).hash;
    assert.equal(hash, '#s=' + encodeURIComponent(srv.execUrl));
    const st = JSON.parse(await lsGet(page, 'bl.state'));
    assert.equal(st.me.role, '관리자');
    assert.equal(st.settings.recordName, '토닥이네');
    // 사파리(홈 화면 앱 아님)에서는 연결 코드가 작게 보임
    const cc = await page.locator('.ccline b').innerText();
    assert.match(cc, /^\d{6}$/);
    shared.key = key; shared.ccCode = cc;
    assert.deepEqual(errors, []);
  } finally { await ctx.close(); }
});

test('이미 만들어진 기록에 새 기록으로 들어가면 안내', async () => {
  const { ctx, page } = await phone();
  try {
    await page.goto(srv.url + '/');
    await page.getByRole('button', { name: '새 기록', exact: true }).click();
    await page.getByLabel('시트 주소').fill(srv.execUrl);
    await btn(page, '카카오로 시작').click();
    await page.getByText('이미 있는 기록').waitFor();
    await page.getByText('초대 링크로 참여').waitFor();
    assert.equal(await lsGet(page, 'bl.pending'), null);
  } finally { await ctx.close(); }
});

test('초대 링크로 연 다른 휴대폰: 로그인 → 참여 확인 → 홈, 같은 아기', async () => {
  const baby = (name, order, sex) => ({ name, sex, birth: Date.UTC(2026, 10, 1, 15), color: '#3366E6', order });
  assert.equal((await api('baby.save', { k: shared.key, baby: baby('하준', 0, '남아') })).ok, true);
  assert.equal((await api('baby.save', { k: shared.key, baby: baby('서아', 1, '여아') })).ok, true);
  const inv = await api('invite.create', { k: shared.key, role: '기록' });
  const { ctx, page, errors } = await phone();
  try {
    srv.setKakaoUser({ id: 1002, nickname: '아빠' });
    await page.goto(`${srv.url}/#s=${encodeURIComponent(srv.execUrl)}&i=${inv.code}`);
    await page.waitForSelector('[data-view="login"]');
    await btn(page, '카카오로 시작').click();
    await page.getByText('하준 · 서아 기록에 참여').waitFor();
    assert.equal(await page.locator('.tabbar button:visible').count(), 0);
    assert.equal(await lsGet(page, 'bl.key'), null);
    assert.doesNotMatch(page.url(), /code=|state=/);
    await noHScroll(page);
    await page.waitForTimeout(1200);
    await page.screenshot({ path: SHOTS + 'task10-invite-375.png' });
    await btn(page, '참여').click();
    await page.waitForSelector('.tabbar button:visible');
    assert.equal(await page.locator('[data-view="home"]').count(), 1);
    const st = JSON.parse(await lsGet(page, 'bl.state'));
    assert.deepEqual(st.babies.map((b) => b.name), ['하준', '서아']);
    assert.equal(st.me.role, '기록');
    const hash = new URL(page.url()).hash;
    assert.equal(hash, '#s=' + encodeURIComponent(srv.execUrl)); // 초대 코드는 남기지 않음
    assert.notEqual(await lsGet(page, 'bl.key'), shared.key); // 기기마다 다른 열쇠
    assert.deepEqual(errors, []);
  } finally { await ctx.close(); }
});

test('초대 없이 가족이 아닌 사람: 초대 링크 필요, 이상한 초대: 초대 확인 필요', async () => {
  const { ctx, page } = await phone();
  try {
    srv.setKakaoUser({ id: 1003, nickname: '이웃' });
    await page.goto(`${srv.url}/#s=${encodeURIComponent(srv.execUrl)}`);
    await btn(page, '카카오로 시작').click();
    await page.getByText('초대 링크 필요').waitFor();
    assert.equal(await page.locator('[data-view="login"] .msg span').count(), 1); // 한 줄 안내
    assert.equal(await lsGet(page, 'bl.key'), null);
    await page.goto(`${srv.url}/#s=${encodeURIComponent(srv.execUrl)}&i=nope`);
    await page.reload();
    await btn(page, '카카오로 시작').click();
    await page.getByText('초대 확인 필요').waitFor();
    assert.equal(await lsGet(page, 'bl.key'), null);
  } finally { await ctx.close(); }
});

test('카카오 돌아온 주소의 state가 다르면 무시하고 주소만 정리', async () => {
  const { ctx, page } = await phone();
  try {
    await page.goto(`${srv.url}/?code=test-999&state=zzz#s=${encodeURIComponent(srv.execUrl)}`);
    await page.waitForSelector('[data-view="login"]');
    assert.doesNotMatch(page.url(), /code=|state=/);
    assert.match(page.url(), /#s=/);
    assert.equal(await lsGet(page, 'bl.key'), null);
  } finally { await ctx.close(); }
});

test('연결 코드: 사파리에서 로그인한 코드를 다른 곳(홈 화면 앱)에 넣으면 같은 사람이 새 열쇠로 들어옴', async () => {
  const { ctx, page, errors } = await phone();
  try {
    await page.goto(`${srv.url}/#s=${encodeURIComponent(srv.execUrl)}`); // 홈 화면 앱은 주소 뒤 #s로 시작
    await page.getByRole('button', { name: '연결 코드 입력', exact: true }).click();
    const input = page.getByLabel('연결 코드');
    await input.fill('000000');
    await btn(page, '연결').click();
    await page.getByText('코드 확인 필요').waitFor();
    await input.fill(shared.ccCode);
    await btn(page, '연결').click();
    await page.waitForSelector('.tabbar button:visible');
    const key = await lsGet(page, 'bl.key');
    assert.equal(key.length, 32);
    assert.notEqual(key, shared.key);
    const st = JSON.parse(await lsGet(page, 'bl.state'));
    assert.equal(st.me.id, 'kakao:1001');
    assert.equal(st.me.role, '관리자');
    // 쓴 코드는 다시 못 씀
    const again = await api('connect.use', { code: shared.ccCode });
    assert.equal(again.err, 'bad_code');
    assert.deepEqual(errors, []);
  } finally { await ctx.close(); }
});

test('홈 화면 앱(standalone)에서는 연결 코드 줄을 보이지 않음', async () => {
  const ctx = await browser.newContext({ viewport: { width: 375, height: 720 }, serviceWorkers: 'block' });
  await ctx.addInitScript(() => { Object.defineProperty(navigator, 'standalone', { value: true }); });
  const page = await ctx.newPage();
  try {
    const inv = await api('invite.create', { k: shared.key, role: '보기' });
    srv.setKakaoUser({ id: 1005, nickname: '할머니' });
    await page.goto(`${srv.url}/#s=${encodeURIComponent(srv.execUrl)}&i=${inv.code}`);
    await btn(page, '카카오로 시작').click();
    await btn(page, '참여').click();
    await page.waitForSelector('.tabbar button:visible');
    await page.waitForTimeout(500);
    assert.equal(await page.locator('.ccline').count(), 0);
  } finally { await ctx.close(); }
});
