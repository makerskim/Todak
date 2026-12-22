// 안내 페이지(app/guide/start.html, google-setup.html)에 넣는 앱 화면 그림을 만든다. Playwright 필요.
// 시험 서버(tests/e2e/server.mjs)에 구글을 흉내 내고(tests/e2e/google-mock.mjs) 375×812, 2배로 찍어 WebP로 app/guide/img/에 저장.
// 누를 버튼은 주황 테두리로 표시. 앱 화면을 바꾼 뒤 `node tools/guide-shots.mjs` 후 `npm run sw:version`.
import { mkdirSync, writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import path from 'node:path';
import { chromium } from '../tests/e2e/pw.mjs';
import { startServer } from '../tests/e2e/server.mjs';
import { mockGoogle, happy, API_OFF, SCRIPT } from '../tests/e2e/google-mock.mjs';

const OUT = path.join(path.dirname(fileURLToPath(import.meta.url)), '../app/guide/img');
mkdirSync(OUT, { recursive: true });

const browser = await chromium.launch();
const made = [];

// 화면 그림 → WebP(크롬 캔버스로 변환)
async function save(page, name) {
  const png = await page.screenshot();
  const conv = await browser.newPage();
  const data = await conv.evaluate(async (b64) => {
    const img = new Image();
    img.src = 'data:image/png;base64,' + b64;
    await img.decode();
    const c = document.createElement('canvas');
    c.width = img.naturalWidth; c.height = img.naturalHeight;
    c.getContext('2d').drawImage(img, 0, 0);
    return c.toDataURL('image/webp', 0.8).split(',')[1];
  }, png.toString('base64'));
  await conv.close();
  const buf = Buffer.from(data, 'base64');
  writeFileSync(path.join(OUT, name + '.webp'), buf);
  made.push(`${name}.webp ${Math.round(buf.length / 1024)}KB`);
}

// 누를 곳 표시
const mark = (loc) => loc.evaluate((el) => { el.style.outline = '4px solid #E86A32'; el.style.outlineOffset = '4px'; el.scrollIntoView({ block: 'center' }); });

async function phone() {
  const ctx = await browser.newContext({ viewport: { width: 375, height: 812 }, deviceScaleFactor: 2, colorScheme: 'light', reducedMotion: 'reduce', serviceWorkers: 'block' });
  return { ctx, page: await ctx.newPage() };
}
const btn = (page, name) => page.getByRole('button', { name, exact: true });

try {
  // 새 가족: 로그인 → 새 기록 → (스위치) → 허용하기 → 연결 완료 → 카카오로 시작 → 아기 추가
  const srv = await startServer();
  const execUrl = srv.macroUrl('dep-guide');
  srv.setNeedAllow(true);
  const { ctx, page } = await phone();
  let off = true;
  await mockGoogle(ctx, { replies: { ...happy(execUrl), [`POST ${SCRIPT}`]: () => (off ? API_OFF : { body: { scriptId: 'script-t' } }) } });
  await page.goto(srv.url + '/');
  await page.waitForSelector('[data-view="login"] .kakao');
  await mark(btn(page, '새 기록'));
  await save(page, 'start-1-login');
  await btn(page, '새 기록').click();
  const go = btn(page, '구글로 시트 만들기');
  await go.waitFor();
  await mark(go);
  await save(page, 'start-2-google');
  await go.click();
  await page.getByText('스위치 켜기 필요').waitFor();
  await mark(page.getByRole('link', { name: '스위치 켜기' }));
  await save(page, 'start-4-switch');
  off = false;
  await btn(page, '다시 시도').click();
  await btn(page, '허용하기').waitFor();
  await mark(btn(page, '허용하기'));
  await save(page, 'start-5-allow');
  const [popup] = await Promise.all([ctx.waitForEvent('page'), btn(page, '허용하기').click()]);
  await popup.getByText('토닥 연결 완료').waitFor();
  await save(popup, 'start-6-done');
  await popup.close();
  await page.locator('.gsetup .kakao').waitFor({ timeout: 15000 });
  await mark(page.locator('.gsetup .kakao'));
  await save(page, 'start-7-kakao');
  await page.locator('.gsetup .kakao').click();
  await page.waitForSelector('[data-view="baby-edit"]');
  await save(page, 'start-8-baby');
  const k = await page.evaluate(() => localStorage.getItem('bl.key')); // 방금 관리자가 된 사람
  await ctx.close();

  // 관리자 설정: 서버 업데이트 줄
  {
    const c2 = await browser.newContext({ viewport: { width: 375, height: 812 }, deviceScaleFactor: 2, colorScheme: 'light', reducedMotion: 'reduce', serviceWorkers: 'block' });
    await mockGoogle(c2, { appVersion: '0000000000' });
    await c2.addInitScript(([k, e]) => { localStorage.setItem('bl.key', k); localStorage.setItem('bl.endpoint', e); }, [k, execUrl]);
    const p2 = await c2.newPage();
    await p2.goto(`${srv.url}/#s=${encodeURIComponent(execUrl)}`);
    await p2.locator('[data-tab=settings]').click();
    const row = p2.locator('[data-row=server]', { hasText: '업데이트' });
    await row.waitFor();
    await mark(row.locator('.pill'));
    await save(p2, 'owner-server-update');
    await c2.close();
  }
  await srv.close();
} finally { await browser.close(); }
console.log('만듦:', made.join(', '));
