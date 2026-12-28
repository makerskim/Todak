import test, { before, after } from 'node:test';
import assert from 'node:assert/strict';
import { chromium } from './pw.mjs';
import { startServer } from './server.mjs';
import { shot } from './helpers.mjs';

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
      if (width === 375) await shot(page, 'task10-login-375.png');
      assert.deepEqual(errors, []);
    } finally { await ctx.close(); }
  }
});

test('주소가 잘못되면 안내, 이미 만들어진 기록이 아니면 처음 시작이 됨(주소 확인)', async () => {
  const { ctx, page } = await phone();
  try {
    await page.goto(srv.url + '/');
    await page.evaluate(() => import('./js/shell.js').then((m) => m.showView('setup')));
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

test('처음 사람: 시트 주소 → 카카오 → 바로 아기 추가, 관리자', async () => {
  const { ctx, page, errors } = await phone();
  try {
    srv.setKakaoUser({ id: 1001, nickname: '엄마' });
    await page.goto(srv.url + '/');
    await page.evaluate(() => import('./js/shell.js').then((m) => m.showView('setup')));
    assert.equal(await page.locator('.tabbar button:visible').count(), 0);
    await page.getByLabel('시트 주소').fill(srv.execUrl);
    await btn(page, '카카오로 시작').click();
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
    assert.equal(st.settings.recordName, '');
    // 카카오에서 돌아온 주소는 code·state를 지움
    assert.doesNotMatch(page.url(), /code=|state=/);
    // 카카오 로그인 직후 가운데 이름 창(아기가 없으면 관계만), 화면 아래 연결 코드 줄은 없음(설정 → 기기에만)
    // 카카오 이름이 이미 관계 이름("엄마")이면 이름 창을 띄우지 않음
    await page.waitForTimeout(600);
    assert.equal(await page.locator('.sheet.namedlg').count(), 0);
    assert.equal(await page.locator('.ccline').count(), 0);
    const cc = (await api('connect.create', { k: key })).code;
    assert.match(cc, /^\d{6}$/);
    shared.key = key; shared.ccCode = cc;
    assert.deepEqual(errors, []);
  } finally { await ctx.close(); }
});

test('이미 만들어진 기록에 새 기록으로 들어가면 안내', async () => {
  const { ctx, page } = await phone();
  try {
    await page.goto(srv.url + '/');
    await page.evaluate(() => import('./js/shell.js').then((m) => m.showView('setup')));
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
    await shot(page, 'task10-invite-375.png');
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

test('초대 없이 가족이 아닌 사람: 가족이 아님 안내, 이상한 초대: 초대 확인 필요', async () => {
  const { ctx, page } = await phone();
  try {
    srv.setKakaoUser({ id: 1003, nickname: '이웃' });
    await page.goto(`${srv.url}/#s=${encodeURIComponent(srv.execUrl)}`);
    await btn(page, '카카오로 시작').click();
    await page.getByText('이 기록의 가족이 아님').waitFor();
    assert.equal(await page.locator('[data-view="login"] .msg span').count(), 1); // 한 줄 안내
    assert.equal(await lsGet(page, 'bl.key'), null);
    await page.goto(`${srv.url}/#s=${encodeURIComponent(srv.execUrl)}&i=nope`);
    await page.reload();
    await btn(page, '카카오로 시작').click();
    await page.getByText('초대 확인 필요').waitFor();
    assert.equal(await lsGet(page, 'bl.key'), null);
  } finally { await ctx.close(); }
});

test('로그인된 기기에서 다른 기록의 링크를 열어도: 열쇠는 원래 서버에만 보내고 그대로 쓰며, 구글 서버가 아닌 주소는 무시', async () => {
  const { ctx, page } = await phone();
  try {
    const sent = [];
    await ctx.route('http://127.0.0.1:9/**', (r) => { sent.push(r.request().postData()); r.abort(); });
    await page.goto(srv.url);
    await page.evaluate(([k, e]) => { localStorage.setItem('bl.key', k); localStorage.setItem('bl.endpoint', e); }, [shared.key, srv.execUrl]);
    await page.goto(`${srv.url}/?x#s=${encodeURIComponent('http://127.0.0.1:9/exec')}`);
    await page.getByText('지금 기록으로 열림').waitFor();
    assert.deepEqual(sent, []);
    assert.equal(new URL(page.url()).hash, '#s=' + encodeURIComponent(srv.execUrl));
    assert.equal(await lsGet(page, 'bl.endpoint'), srv.execUrl);
    assert.equal(await page.evaluate(async () => (await import('/js/auth.js')).validAddress('https://example.com/macros/s/x/exec')), false);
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

test('다른 기기에서 열기: 설정의 링크를 새 기기에서 열고 카카오로 시작 → 같은 기록 홈(초대 없이), 이름 창 다시 안 뜸', async () => {
  // 컴퓨터(관리자)에서 링크 받기
  const pc = await phone(1024);
  let link;
  try {
    await pc.ctx.addInitScript(([k, e]) => { if (!localStorage.getItem('bl.key')) { localStorage.setItem('bl.key', k); localStorage.setItem('bl.endpoint', e); } }, [shared.key, srv.execUrl]);
    await pc.page.goto(srv.url + '/');
    await pc.page.locator('#tabbar [data-tab="settings"]').click();
    await pc.page.locator('[data-row=open]').click();
    await pc.page.locator('.sheet [data-qr] svg').waitFor();
    link = await pc.page.locator('[data-open-link]').innerText();
    assert.equal(link, `${srv.url}/#s=${encodeURIComponent(srv.execUrl)}`);
    assert.ok(await pc.page.locator('.sheet [data-qr] path').getAttribute('d'));
  } finally { await pc.ctx.close(); }
  // 새 휴대폰: 링크로 열고 같은 카카오 계정
  const { ctx, page, errors } = await phone(390);
  try {
    srv.setKakaoUser({ id: 1001, nickname: '엄마' });
    await page.goto(link);
    await btn(page, '카카오로 시작').click();
    await page.waitForSelector('[data-view="home"] .baby');
    assert.deepEqual(await page.locator('.baby .bn').allInnerTexts(), ['하준', '서아']);
    assert.equal(JSON.parse(await lsGet(page, 'bl.state')).me.id, 'kakao:1001');
    // 이미 "엄마"로 정해 둔 사람: 새 기기에서도 이름 창 없음
    await page.waitForTimeout(600);
    assert.equal(await page.locator('.sheet.namedlg').count(), 0);
    await page.locator('#tabbar [data-tab="settings"]').click();
    await page.locator('[data-row=name] .v', { hasText: '엄마' }).waitFor();
    assert.deepEqual(errors, []);
  } finally { await ctx.close(); }
});

test('기록 주소가 없는 새 기기에서 카카오로 시작: 막다른 길 대신 고르는 창(처음이면 · 다른 기기 · 가족)', async () => {
  const { ctx, page, errors } = await phone(320);
  try {
    await page.goto(srv.url + '/');
    await btn(page, '카카오로 시작').click();
    await page.locator('.sheet [data-which]').first().waitFor();
    assert.deepEqual(await page.locator('.sheet [data-which] b').allInnerTexts(), ['처음이면', '다른 기기에서 쓰던 기록', '가족이면']);
    await page.getByText('쓰던 기기의 설정 → 다른 기기').waitFor();
    assert.equal(await lsGet(page, 'bl.pending'), null, '카카오로 떠나지 않음');
    assert.equal(await page.locator('[data-view="login"]').count(), 1);
    await page.locator('.sheet [data-which=new]').click();
    await page.getByLabel('시트 주소').waitFor();
    assert.deepEqual(errors, []);
  } finally { await ctx.close(); }
});

test('남아 있던 새 기록 표시(bl.pending step setup)로 돌아와도, 이미 시작된 기록이면 새 기록이 아니라 홈', async () => {
  const { ctx, page, errors } = await phone();
  try {
    srv.setKakaoUser({ id: 1001, nickname: '엄마' });
    const u = new URL(srv.execUrl.replace(/\/exec$/, '/kakao/authorize'));
    u.searchParams.set('client_id', 'test-rest-key'); u.searchParams.set('redirect_uri', srv.url + '/'); u.searchParams.set('state', 'st1');
    const code = new URL((await fetch(u, { redirect: 'manual' })).headers.get('location')).searchParams.get('code');
    await page.goto(srv.url + '/');
    await page.evaluate((s) => localStorage.setItem('bl.pending', JSON.stringify({ s, step: 'setup', state: 'st1' })), srv.execUrl);
    await page.goto(`${srv.url}/?code=${code}&state=st1`);
    await page.waitForSelector('[data-view="home"] .baby');
    assert.equal(await page.locator('[data-view="setup"]').count(), 0);
    assert.equal(JSON.parse(await lsGet(page, 'bl.state')).me.id, 'kakao:1001');
    assert.deepEqual(errors, []);
  } finally { await ctx.close(); }
});
