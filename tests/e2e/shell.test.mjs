import test, { before, after } from 'node:test';
import assert from 'node:assert/strict';
import { mkdirSync } from 'node:fs';
import { chromium } from './pw.mjs';
import { startServer } from './server.mjs';

const SHOTS = '/tmp/claude-0/s/454356523940/scratchpad/';
mkdirSync(SHOTS, { recursive: true });

let srv, browser;
before(async () => { srv = await startServer(); browser = await chromium.launch(); });
after(async () => { await browser?.close(); await srv?.close(); });

const BG = { light: 'rgb(244, 245, 247)', dark: 'rgb(17, 18, 21)' };

async function open({ width, scheme, key = null, reduced = false }) {
  const ctx = await browser.newContext({
    viewport: { width, height: 720 }, deviceScaleFactor: 1, colorScheme: scheme,
    reducedMotion: reduced ? 'reduce' : 'no-preference',
  });
  if (key) await ctx.addInitScript((k) => { try { localStorage.setItem('bl.key', k); } catch {} }, key);
  const page = await ctx.newPage();
  const errors = [];
  page.on('pageerror', (e) => errors.push(String(e)));
  return { ctx, page, errors };
}
const noHScroll = (page) => page.evaluate(() => ({ sw: document.documentElement.scrollWidth, iw: window.innerWidth, bw: document.body.scrollWidth }));

for (const width of [375, 320]) {
  for (const scheme of ['light', 'dark']) {
    const tag = `${width}px ${scheme}`;

    test(`껍데기(로그인 전) ${tag}`, async () => {
      const { ctx, page, errors } = await open({ width, scheme });
      try {
        await page.goto(srv.url + '/');
        await page.waitForSelector('[data-view="login"]');
        // 문서 기본값
        assert.equal(await page.evaluate(() => document.documentElement.lang), 'ko');
        assert.equal(await page.title(), '토닥');
        assert.equal(await page.getAttribute('meta[name=viewport]', 'content'), 'width=device-width, initial-scale=1, viewport-fit=cover');
        assert.equal(await page.getAttribute('meta[name=apple-mobile-web-app-capable]', 'content'), 'yes');
        // 좌우 스크롤 없음
        const s = await noHScroll(page);
        assert.ok(s.sw <= s.iw && s.bw <= s.iw, JSON.stringify(s));
        // 탭바는 로그인 전에는 없음
        assert.equal(await page.locator('.tabbar button:visible').count(), 0);
        // 바탕색: 밝게/어둡게
        assert.equal(await page.evaluate(() => getComputedStyle(document.body).backgroundColor), scheme === 'dark' ? BG.dark : BG.light);
        // 글꼴
        const font = await page.evaluate(async () => {
          await document.fonts.load('600 16px Pretendard', '토닥 홈');
          return { ok: document.fonts.check('600 16px Pretendard', '토닥'), loaded: [...document.fonts].some((f) => /Pretendard/.test(f.family) && f.status === 'loaded'),
            family: getComputedStyle(document.body).fontFamily };
        });
        assert.ok(font.ok && font.loaded, JSON.stringify(font));
        assert.match(font.family, /Pretendard/);
        // 매니페스트
        const mf = await page.evaluate(async () => {
          const href = document.querySelector('link[rel=manifest]').href;
          const r = await fetch(href); return { status: r.status, json: await r.json(), base: href };
        });
        assert.equal(mf.status, 200);
        assert.equal(mf.json.name, '토닥'); assert.equal(mf.json.short_name, '토닥');
        assert.equal(mf.json.display, 'standalone'); assert.equal(mf.json.theme_color, '#F4F5F7');
        assert.ok(!('start_url' in mf.json), '연결 정보를 위해 start_url 없음');
        for (const ic of mf.json.icons) {
          const r = await fetch(new URL(ic.src, mf.base)); assert.equal(r.status, 200, ic.src);
          assert.equal(r.headers.get('content-type'), 'image/png');
        }
        const touch = await page.evaluate(() => document.querySelector('link[rel=apple-touch-icon]').href);
        assert.equal((await fetch(touch)).status, 200);
        // 서비스 워커 등록
        const sw = await page.evaluate(async () => {
          const reg = await navigator.serviceWorker.ready; return { scope: reg.scope, active: !!reg.active };
        });
        assert.ok(sw.active);
        await page.waitForTimeout(1400); // 등장 움직임이 끝난 뒤
        await page.screenshot({ path: `${SHOTS}shell-login-${width}-${scheme}.png` });
        assert.deepEqual(errors, []);
      } finally { await ctx.close(); }
    });

    test(`껍데기(탭) ${tag}`, async () => {
      const { ctx, page, errors } = await open({ width, scheme, key: 'test-key' });
      try {
        await page.goto(srv.url + '/#c=abc123');
        await page.waitForSelector('.tabbar button');
        const labels = await page.locator('.tabbar button').allInnerTexts();
        assert.deepEqual(labels.map((t) => t.trim()), ['홈', '오늘', '통계', '설정']);
        assert.equal(await page.locator('.tabbar button[aria-current=page]').innerText(), '홈');
        // 누르는 곳 40px 이상, 아이콘 있음
        for (const b of await page.locator('.tabbar button').all()) {
          const box = await b.boundingBox();
          assert.ok(box.width >= 40 && box.height >= 40, JSON.stringify(box));
          assert.equal(await b.locator('svg').count(), 1);
        }
        const bottom = await page.evaluate(() => { const r = document.querySelector('.tabbar').getBoundingClientRect(); return [r.bottom, innerHeight]; });
        assert.equal(Math.round(bottom[0]), bottom[1], '탭바는 화면 아래에 붙음');
        // 글자 12px 이상
        assert.ok(await page.evaluate(() => parseFloat(getComputedStyle(document.querySelector('.tabbar button')).fontSize) >= 12));
        await page.evaluate(() => { window.__mark = 1; });
        await page.screenshot({ path: `${SHOTS}shell-tabs-${width}-${scheme}.png` });
        // 화면 등록: 붙임/떼기, 새로고침 없음, 연결 정보(#) 유지
        const log = await page.evaluate(async () => {
          const { registerScreen } = await import('/js/shell.js');
          window.__log = [];
          registerScreen('stats', { mount(el) { el.innerHTML = '<p id="x-stats">통계 화면</p>'; window.__log.push('mount'); }, unmount() { window.__log.push('unmount'); } });
        });
        for (const [name, view] of [['오늘', 'today'], ['통계', 'stats'], ['설정', 'settings'], ['홈', 'home']]) {
          await page.locator('.tabbar button', { hasText: name }).click();
          await page.waitForSelector(`[data-view="${view}"]`);
          assert.equal(await page.locator('.tabbar button[aria-current=page]').innerText(), name);
          assert.equal(await page.evaluate(() => window.__mark), 1, '새로고침 없음');
          assert.equal(await page.evaluate(() => location.hash), '#c=abc123');
          const s = await noHScroll(page);
          assert.ok(s.sw <= s.iw && s.bw <= s.iw, `${name} ${JSON.stringify(s)}`);
          if (view === 'stats') assert.equal(await page.locator('#x-stats').count(), 1);
          // 설정은 Task 14의 진짜 화면(빈 사본에서도 그룹 4개)
          if (view === 'settings') assert.equal(await page.locator('[data-view=settings] .gl').count(), 4);
        }
        assert.deepEqual(await page.evaluate(() => window.__log), ['mount', 'unmount']);
        assert.deepEqual(errors, []);
      } finally { await ctx.close(); }
    });

    test(`공통 부품: 알림·시트·바퀴·눈금·칸·밀기 ${tag}`, async () => {
      const { ctx, page, errors } = await open({ width, scheme, key: 'test-key' });
      try {
        await page.goto(srv.url + '/');
        await page.waitForSelector('.tabbar button');
        // 알림: 버튼 있으면 6000ms, 버튼이 fn을 부름
        const t1 = await page.evaluate(async () => {
          const { toast } = await import('/js/ui/toast.js');
          window.__fn = 0;
          toast('하준 분유 저장', { sub: '20:36 – 20:50 · 14분', actions: [{ label: '수정', fn: () => { window.__fn++; } }, { label: '취소', fn: () => {} }] });
          const el = document.querySelector('.toast');
          return { text: el.querySelector('.t').textContent, tl: el.style.getPropertyValue('--tl'), btns: [...el.querySelectorAll('button')].map((b) => b.textContent) };
        });
        assert.match(t1.text, /하준 분유 저장/); assert.equal(t1.tl.trim(), '6000ms'); assert.deepEqual(t1.btns, ['수정', '취소']);
        const s1 = await noHScroll(page); assert.ok(s1.sw <= s1.iw, JSON.stringify(s1));
        const bb = await page.locator('.toast').boundingBox();
        assert.ok(bb.x >= 0 && bb.x + bb.width <= width, JSON.stringify(bb));
        await page.waitForTimeout(600);
        await page.screenshot({ path: `${SHOTS}shell-toast-${width}-${scheme}.png` });
        await page.locator('.toast button', { hasText: '수정' }).click();
        assert.equal(await page.evaluate(() => window.__fn), 1);
        await page.waitForSelector('.toast', { state: 'detached' });
        // 알림: 버튼 없으면 3000ms
        const t2 = await page.evaluate(async () => {
          const { toast } = await import('/js/ui/toast.js');
          toast('서아 소변 저장'); const el = document.querySelector('.toast');
          return { tl: el.style.getPropertyValue('--tl'), btns: el.querySelectorAll('button').length };
        });
        assert.equal(t2.tl.trim(), '3000ms'); assert.equal(t2.btns, 0);
        if (width === 375 && scheme === 'light') await page.waitForSelector('.toast', { state: 'detached', timeout: 4500 }); // 3초 뒤 저절로 사라짐
        else await page.evaluate(() => document.querySelector('.toast')?.remove());

        // 시트: 배경 누르면 닫힘, onClose, 좌우 스크롤 없음
        await page.evaluate(async () => {
          const { openSheet } = await import('/js/ui/sheet.js'); const { h } = await import('/js/ui/dom.js');
          window.__closed = 0; window.__sh = openSheet(h('div', { class: 'cta', id: 'in-sheet' }, '저장'), { onClose: () => { window.__closed++; } });
        });
        await page.waitForSelector('.sheet #in-sheet');
        const s2 = await noHScroll(page); assert.ok(s2.sw <= s2.iw, JSON.stringify(s2));
        await page.waitForTimeout(550);
        await page.screenshot({ path: `${SHOTS}shell-sheet-${width}-${scheme}.png` });
        await page.mouse.click(width / 2, 20);
        await page.waitForSelector('.sheet', { state: 'detached' });
        assert.equal(await page.evaluate(() => window.__closed), 1);
        assert.equal(await page.locator('.scrim').count(), 0);
        // 시트: 아래로 끌면 닫힘
        await page.evaluate(async () => {
          const { openSheet } = await import('/js/ui/sheet.js'); const { h } = await import('/js/ui/dom.js');
          openSheet(h('div', { class: 'cta' }, '저장'), { onClose: () => { window.__closed++; } });
        });
        await page.waitForTimeout(550);
        const g = await page.locator('.sheet .grab').boundingBox();
        await page.mouse.move(g.x + g.width / 2, g.y + 2); await page.mouse.down();
        await page.mouse.move(g.x + g.width / 2, g.y + 80, { steps: 4 }); await page.mouse.move(g.x + g.width / 2, g.y + 200, { steps: 4 }); await page.mouse.up();
        await page.waitForSelector('.sheet', { state: 'detached' });
        assert.equal(await page.evaluate(() => window.__closed), 2);
        // close(true)는 onClose를 부르지 않음
        await page.evaluate(async () => {
          const { openSheet } = await import('/js/ui/sheet.js'); const { h } = await import('/js/ui/dom.js');
          openSheet(h('div', {}, 'x'), { onClose: () => { window.__closed++; } }).close(true);
        });
        await page.waitForSelector('.sheet', { state: 'detached' });
        assert.equal(await page.evaluate(() => window.__closed), 2);

        // 시간 바퀴: 1분 단위, 한 칸마다 진동
        const w = await page.evaluate(async () => {
          const { timeWheel } = await import('/js/ui/wheel.js'); const { h } = await import('/js/ui/dom.js');
          window.__vib = 0; Object.defineProperty(navigator, 'vibrate', { value: () => { window.__vib++; return true; }, configurable: true });
          const el = h('div', {}); document.body.append(el); window.__ch = [];
          window.__wheel = timeWheel(el, { hh: 3, mm: 12, onChange: (hh, mm) => window.__ch.push([hh, mm]) });
          return await new Promise((res) => setTimeout(() => res({ init: window.__wheel.get(), n: el.querySelectorAll('.col.h .w8').length, nm: el.querySelectorAll('.col.m .w8').length }), 300));
        });
        assert.deepEqual(w.init, { hh: 3, mm: 12 }); assert.equal(w.n, 24); assert.equal(w.nm, 60);
        const w2 = await page.evaluate(async () => {
          const col = document.querySelector('.wheel .col.m'); window.__vib = 0; window.__ch = [];
          col.scrollTop = 17 * 40; await new Promise((r) => setTimeout(r, 300));
          return { got: window.__wheel.get(), vib: window.__vib, ch: window.__ch.at(-1) };
        });
        assert.deepEqual(w2.got, { hh: 3, mm: 17 }); assert.deepEqual(w2.ch, [3, 17]); assert.ok(w2.vib >= 1);
        // 양 눈금: 10ml 단위
        const r = await page.evaluate(async () => {
          document.querySelector('.wheel').remove();
          const { mlRuler } = await import('/js/ui/ruler.js'); const { h } = await import('/js/ui/dom.js');
          const el = h('div', {}); document.body.append(el); window.__rch = [];
          window.__ruler = mlRuler(el, { value: 120, max: 300, step: 10, onChange: (v) => window.__rch.push(v) });
          await new Promise((res) => setTimeout(res, 300)); const init = window.__ruler.get();
          window.__vib = 0; const rs = el.querySelector('.rs'); rs.scrollTop = (300 - 150) / 10 * 12; await new Promise((res) => setTimeout(res, 300));
          return { init, got: window.__ruler.get(), last: window.__rch.at(-1), vib: window.__vib };
        });
        assert.equal(r.init, 120); assert.equal(r.got, 150); assert.equal(r.last, 150); assert.ok(r.vib >= 1);
        // 고르기 칸, 밀어서 보이는 버튼
        const sg = await page.evaluate(async () => {
          document.querySelector('.ruler').remove();
          const { seg } = await import('/js/ui/seg.js'); const { swipeRow } = await import('/js/ui/swipe.js'); const { h } = await import('/js/ui/dom.js');
          const el = h('div', {}); document.body.append(el); const got = [];
          const c = seg(el, ['하준', '서아'], 0, (i) => got.push(i));
          el.children[1].click();
          const row = h('div', { class: 'it', id: 'row' }, h('div', { class: 'fg' }, '행')); document.body.append(row);
          window.__act = 0; const sw = swipeRow(row, { actions: [{ label: '수정', cls: 'e', fn: () => { window.__act++; } }, { label: '삭제', cls: 'd', fn: () => {} }] });
          sw.open();
          return { got, idx: c.get(), i: el.style.getPropertyValue('--i'), swiped: row.classList.contains('swiped'), acts: row.querySelectorAll('.bk > *').length };
        });
        assert.deepEqual(sg.got, [1]); assert.equal(sg.idx, 1); assert.equal(sg.i.trim(), '1'); assert.ok(sg.swiped); assert.equal(sg.acts, 2);
        await page.locator('#row .bk >> text=수정').click();
        assert.equal(await page.evaluate(() => window.__act), 1);
        assert.deepEqual(errors, []);
      } finally { await ctx.close(); }
    });
  }
}

test('동작 줄이기: 시트 움직임 시간 0', async () => {
  for (const reduced of [true, false]) {
    const { ctx, page } = await open({ width: 375, scheme: 'light', key: 'k', reduced });
    try {
      await page.goto(srv.url + '/'); await page.waitForSelector('.tabbar button');
      const d = await page.evaluate(async () => {
        const { openSheet } = await import('/js/ui/sheet.js'); const { h } = await import('/js/ui/dom.js');
        const { toast } = await import('/js/ui/toast.js');
        openSheet(h('div', {}, 'x')); toast('저장');
        const cs = getComputedStyle(document.querySelector('.sheet')), ts = getComputedStyle(document.querySelector('.toast'));
        return [cs.animationDuration, ts.animationDuration, cs.animationName];
      });
      if (reduced) assert.deepEqual([d[0], d[1]], ['0s', '0s']);
      else { assert.equal(d[0], '0.5s'); assert.equal(d[2], 'sheetUp'); }
    } finally { await ctx.close(); }
  }
});

test('밀어도 다음 탭을 삼키지 않음(클릭 없는 터치), 늦게 등록한 화면은 mount 없이 unmount 안 됨', async () => {
  const { ctx, page, errors } = await open({ width: 375, scheme: 'light', key: 'k' });
  try {
    await page.goto(srv.url + '/'); await page.waitForSelector('.tabbar button');
    await page.evaluate(async () => {
      const { swipeRow } = await import('/js/ui/swipe.js'); const { h } = await import('/js/ui/dom.js');
      window.__clicks = 0;
      const row = h('div', { class: 'it', id: 'r2' }, h('div', { class: 'fg', style: 'min-height:58px', onclick: () => { window.__clicks++; } }, '행'));
      document.body.append(row); swipeRow(row, { actions: [{ label: '수정', cls: 'e' }, { label: '삭제', cls: 'd' }] });
      const fg = row.querySelector('.fg'); const r = fg.getBoundingClientRect();
      const ev = (t, x) => fg.dispatchEvent(new PointerEvent(t, { bubbles: true, pointerId: 7, pointerType: 'touch', clientX: x, clientY: r.top + 10 }));
      ev('pointerdown', r.right - 20); ev('pointermove', r.right - 60); ev('pointermove', r.right - 200); ev('pointerup', r.right - 200); // 클릭 없음
    });
    assert.equal(await page.locator('#r2.swiped').count(), 1);
    await page.waitForTimeout(150);
    await page.locator('#r2 .fg').click({ position: { x: 250, y: 10 }, force: true });
    assert.equal(await page.evaluate(() => window.__clicks), 1, '다음 탭이 먹혀야 함');

    const log = await page.evaluate(async () => {
      const { registerScreen } = await import('/js/shell.js'); window.__l = [];
      registerScreen('home', { mount() { window.__l.push('mount'); }, unmount() { window.__l.push('unmount'); } });
      document.querySelector('.tabbar button[data-tab=today]').click();
      return window.__l;
    });
    assert.deepEqual(log, ['mount', 'unmount']);
    assert.deepEqual(errors, []);
  } finally { await ctx.close(); }
});
