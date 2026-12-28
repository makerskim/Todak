// 나쁜 인터넷 모의실험: 끊김·늦음·답만 사라짐·엉뚱한 답·갑자기 꺼짐·두 창 함께 쓰기. 끝나면 넣은 기록이 시트에 빠짐없이, 한 번씩만 있는지. node tests/sim/network.mjs [밀리초] [씨앗]
import { chromium } from '../e2e/pw.mjs';
import { startServer } from '../e2e/server.mjs';
import { setupFamily, seedBabies, serverRecs, openPhone } from '../e2e/helpers.mjs';
const LIMIT = +process.argv[2] || 50e3, T = Date.now(), b = await chromium.launch(), bad = [];
let made = 0, faults = 0, kills = 0, rounds = 0;
async function round(seed) {
  let x = seed * 7919 + 17; const rnd = (n) => (x = (x * 1103515245 + 12345) % 2147483648, Math.floor(x / 65536) % n);
  const srv = await startServer(), fam = await setupFamily(srv), bs = await seedBabies(srv, fam.k, ['하준', '서아'].map((name) => ({ name, birth: Date.now() - 40 * 86400e3 })));
  const { ctx, page, errors } = await openPhone(b, srv, { k: fam.k }); const pages = [page], want = new Map(); let chaos = true, live = 0;
  const url = page.url();
  await ctx.route((u) => u.href.startsWith(srv.execUrl), async (r) => {
    live++;
    try {
      const k = chaos ? rnd(8) : 9;
      if (k < 5) faults++;
      if (k === 0) return await r.abort();
      if (k === 1) { await r.fetch(); return await r.abort(); }                       // 서버는 받았는데 답이 사라짐
      if (k === 2) return await r.fulfill({ status: 500, body: '<html>오류</html>' });
      if (k === 3) return await r.fulfill({ status: 200, contentType: 'application/json', body: '{"ok":false,"err":"busy"}' });
      if (k === 4) await new Promise((q) => setTimeout(q, 100 + rnd(500)));
      await r.continue();
    } catch { /* 꺼진 창 */ } finally { live--; }
  });
  const open = async () => { const p = await ctx.newPage(); p.on('pageerror', (e) => errors.push(String(e))); await p.goto(url); await p.waitForSelector('[data-view="home"] :is(.baby,.tcard)'); return p; };
  try {
    for (let i = 0; i < 30; i++) {
      const p = pages[rnd(pages.length)], n = `${seed}-${i}`;
      const id = await p.evaluate(async ([babyId, memo]) => (await import('/js/sync.js')).addRecord({ babyId, item: '특이사항', start: Date.now(), memo }).id, [bs[rnd(2)].id, n]); want.set(n, id); made++;
      if (rnd(3) === 0) await p.evaluate(async ([id, memo]) => { (await import('/js/sync.js')).updateRecord(id, { memo }); }, [id, n + '고침']), want.set(n + '고침', id), want.delete(n);
      await page.waitForTimeout(rnd(60)).catch(() => {});
      if (rnd(6) === 0) { kills++; const j = rnd(pages.length); await pages[j].close(); pages.splice(j, 1); if (!pages.length) pages.push(await open()); }
      else if (pages.length < 2 && rnd(4) === 0) pages.push(await open());
    }
    chaos = false; for (const p of pages) await p.close(); const last = await open(); let got = [];
    for (let i = 0; i < 40; i++) { await last.evaluate(async () => { await (await import('/js/sync.js')).flushNow(); }); got = (await serverRecs(srv, fam.k)).map((r) => r.memo); if (await last.evaluate(() => JSON.parse(localStorage.getItem('bl.outbox') || '[]').length) === 0) break; await last.waitForTimeout(100); }
    const lost = [...want.keys()].filter((m) => !got.includes(m)), twice = got.filter((m, i) => got.indexOf(m) !== i);
    if (lost.length) bad.push(`씨앗 ${seed}: 사라진 기록 ${lost.length}개 ${lost.slice(0, 5)}`);
    if (twice.length) bad.push(`씨앗 ${seed}: 두 번 들어간 기록 ${twice.slice(0, 5)}`);
  } catch (e) { bad.push(`씨앗 ${seed}: 멈춤 ${String(e).slice(0, 200)}`); }
  if (errors.length) bad.push(`씨앗 ${seed}: 화면 오류 ${errors[0]}`);
  rounds++; await ctx.close(); await srv.close();
}
let next = +process.argv[3] || 0;
await Promise.all([1, 2, 3].map(async () => { while (Date.now() - T < LIMIT) await round(next++); }));
console.log({ rounds, made, faults, kills, 문제: bad.length }); bad.slice(0, 12).forEach((l) => console.log('##', l)); process.exit(0);
