// 뒤로가기 모의실험: 아무 버튼이나 누르다가 아무 때나 뒤로가기. 늘 한 겹씩 닫히고 홈까지 돌아오는지. node tests/sim/back.mjs [밀리초] [씨앗]
import { chromium } from '../e2e/pw.mjs';
import { startServer } from '../e2e/server.mjs';
import { setupFamily, seedBabies, joinAs, openPhone } from '../e2e/helpers.mjs';
const LIMIT = +process.argv[2] || 50e3, T = Date.now(), b = await chromium.launch(), bad = [];
let steps = 0, backs = 0;
// 방문 기록이 움직인 차례(걸렸을 때 까닭을 보려고)
function trace() {
  const L = window.__L = [], t = () => Math.round(performance.now()), { go, back, pushState } = history;
  history.go = (n) => { L.push([t(), 'go', n, history.state?.d]); go.call(history, n); };
  history.back = () => { L.push([t(), '뒤로', history.state?.d]); back.call(history); };
  history.pushState = (s, a, u) => { L.push([t(), 'push', s.d]); pushState.call(history, s, a, u); };
  addEventListener('popstate', () => L.push([t(), 'pop', history.state?.d]));
}
async function worker(seed) {
  let x = seed * 7919 + 17; const rnd = (n) => (x = (x * 1103515245 + 12345) % 2147483648, Math.floor(x / 65536) % n);
  const srv = await startServer(), fam = await setupFamily(srv);
  await seedBabies(srv, fam.k, ['하준', '서아'].map((name) => ({ name, birth: Date.now() - 40 * 86400e3 }))); await joinAs(srv, fam.k, '기록', { id: 1002, nickname: '아빠' });
  while (Date.now() - T < LIMIT) {
    const [width, height] = [[390, 844], [360, 740], [1180, 820], [820, 1180]][rnd(4)], { page, errors } = await openPhone(b, srv, { k: fam.k, width, height, init: trace });
    page.setDefaultTimeout(4000); await page.waitForSelector('.baby,.tcard');
    // 지금 겹: 창·목록 수 + 설정 안 화면 + 홈이 아닌 탭
    const now = () => page.evaluate(() => { const v = document.querySelector('#screen>.view')?.dataset.view, tab = document.querySelector('#tabbar [aria-current]')?.dataset.tab; const over = document.querySelectorAll('.sheet:not(.closing),.imenu:not(.bye)').length; return { v, tab, over, n: over + (tab !== v ? 1 : 0) + (tab !== 'home' ? 1 : 0), d: history.state?.d || 0, top: [...document.querySelectorAll('.sheet:not(.closing)')].at(-1)?.textContent.slice(0, 30) }; });
    const log = [];
    try {
      for (let i = 0; i < 40 && Date.now() - T < LIMIT; i++) {
        steps++;
        if (rnd(3) === 0) {
          const quick = rnd(4) === 0; if (!quick) await page.waitForTimeout(260); const a = await now(); if (quick ? a.d < 2 : !a.n) continue; // quick: 창이 바뀌는 사이에 누름(한 겹인지는 못 세고, 끝에 자리가 맞는지로 봄)
          await page.evaluate(() => history.back()); await page.waitForTimeout(120); const z = await now(); backs++; log.push('뒤로'); if (quick) { if (z.v === undefined) throw new Error('앱이 닫힘'); continue; }
          if (z.n !== a.n - 1 && !(z.n === a.n && z.top !== a.top)) // 하위 창을 닫으면 앞 창이 다시 열리는 것도 한 겹
            { const L = await page.evaluate(() => JSON.stringify([Math.round(performance.now()), ...window.__L.slice(-9)])); await page.waitForTimeout(900); const y = await now(); throw new Error(`겹/자리 ${a.n}/${a.d} → ${z.n}/${z.d} → 잠시 뒤 ${y.n}/${y.d} ${z.top} ${L}`); }
        } else {
          const t = await page.evaluate((r) => { const over = [...document.querySelectorAll('.imenu:not(.bye),.sheet:not(.closing)')].at(-1); const all = [...(over || document).querySelectorAll('button:not(:disabled)')].filter((e) => e.offsetParent && !/로그아웃|바꾸기|내보내기|공유|카메라|사진/.test(e.textContent + (e.getAttribute('aria-label') || ''))); const e = all[r % all.length]; if (!e) return ''; e.click(); return e.getAttribute('aria-label') || e.textContent.slice(0, 12); }, rnd(9999));
          log.push(t); if (rnd(2)) await page.waitForTimeout(rnd(200));
        }
      }
      await page.waitForTimeout(800); let a = await now(); if (a.d !== a.n + 1 && a.d !== a.n) throw new Error('자리 어긋남 ' + JSON.stringify(a));
      for (let i = 0; i < 10 && a.n; i++) { await page.evaluate(() => history.back()); await page.waitForTimeout(150); a = await now(); }
      if (a.n || a.v !== 'home') throw new Error('홈 아님 ' + JSON.stringify(a));
    } catch (e) { bad.push(String(e).slice(0, 600) + ' | ' + log.slice(-8).join(' > ')); }
    if (errors.length) bad.push('화면 오류 ' + errors[0]);
    await page.context().close();
  }
  await srv.close();
}
await Promise.all([1, 2, 3].map((i) => worker(i + (+process.argv[3] || 0))));
console.log({ steps, backs, 문제: bad.length }); bad.slice(0, 12).forEach((x) => console.log('##', x)); process.exit(0);
