// 화면 시험 도우미: 시험 서버에 가족·아기·기록을 API로 바로 넣고, 열쇠를 넣은 휴대폰 창을 연다.
import assert from 'node:assert/strict';

let opN = 0;

export async function api(srv, a, body = {}) {
  const res = await fetch(srv.execUrl, { method: 'POST', headers: { 'Content-Type': 'text/plain;charset=utf-8' }, body: JSON.stringify({ a, ...body }) });
  return res.json();
}

/** 가짜 카카오에서 이 사람의 코드를 받음 */
export async function kakaoCode(srv, user) {
  srv.setKakaoUser(user);
  const u = new URL(srv.execUrl.replace(/\/exec$/, '/kakao/authorize'));
  u.searchParams.set('client_id', 'test-rest-key');
  u.searchParams.set('redirect_uri', 'http://127.0.0.1/cb');
  const res = await fetch(u, { redirect: 'manual' });
  return new URL(res.headers.get('location')).searchParams.get('code');
}

/** 처음 사람(관리자) 만들기 → {k, me} */
export async function setupFamily(srv, user = { id: 1001, nickname: '엄마' }) {
  const r = await api(srv, 'setup', { code: await kakaoCode(srv, user), redirect: 'http://127.0.0.1/cb', recordName: '토닥이네' });
  assert.equal(r.ok, true, JSON.stringify(r));
  return { k: r.k, me: r.me };
}

/** 초대로 가족 더하기 → {k, me} */
export async function joinAs(srv, adminKey, role, user) {
  const inv = await api(srv, 'invite.create', { k: adminKey, role });
  const r = await api(srv, 'login', { code: await kakaoCode(srv, user), redirect: 'http://127.0.0.1/cb', invite: inv.code });
  assert.equal(r.ok, true, JSON.stringify(r));
  return { k: r.k, me: r.me };
}

/** 아기 넣기(baby.save). babies: [{name, sex?, birth, color?, hidden?, photo?}] → 저장된 아기들 */
export async function seedBabies(srv, k, babies) {
  const out = [];
  const colors = ['#3366E6', '#E86A32', '#1F9D6B'];
  for (const [i, b] of babies.entries()) {
    const { photo, ...rest } = b;
    const r = await api(srv, 'baby.save', { k, baby: { sex: '남아', color: colors[i % 3], order: i, ...rest }, ...(photo ? { photo } : {}) });
    assert.equal(r.ok, true, JSON.stringify(r));
    out.push(r.baby);
  }
  return out;
}

/** 기록 넣기(ops add) */
export async function addRecs(srv, k, recs) {
  const ops = recs.map((rec) => ({ opId: 'seed' + ++opN, t: 'add', rec: { id: 'r' + opN, end: null, ml: null, poo: null, value: null, memo: '', ...rec } }));
  const r = await api(srv, 'ops', { k, ops });
  assert.ok(r.ok && r.results.every((x) => x.ok), JSON.stringify(r));
  return r.results.map((x) => x.rec);
}

/** 서버의 기록(삭제 제외) */
export async function serverRecs(srv, k) {
  const r = await api(srv, 'pull', { k, since: 0 });
  return r.records.filter((x) => !x.deleted);
}

/** 로그인된 휴대폰 창: 열쇠·주소를 넣고 연다. clock(ms)을 주면 그 시각에서 시계가 흐름. */
export async function openPhone(browser, srv, { k, width = 375, height = 760, scheme = 'light', clock, init, dsf = 1 } = {}) {
  const ctx = await browser.newContext({ viewport: { width, height }, deviceScaleFactor: dsf, colorScheme: scheme, serviceWorkers: 'block' });
  await ctx.addInitScript(([key, exec]) => {
    try { if (!localStorage.getItem('bl.key')) { localStorage.setItem('bl.key', key); localStorage.setItem('bl.endpoint', exec); } } catch {}
  }, [k, srv.execUrl]);
  if (init) await (Array.isArray(init) ? ctx.addInitScript(init[0], init[1]) : ctx.addInitScript(init));
  const page = await ctx.newPage();
  const errors = [];
  page.on('pageerror', (e) => errors.push(String(e)));
  if (clock !== undefined) await page.clock.install({ time: clock });
  await page.goto(`${srv.url}/#s=${encodeURIComponent(srv.execUrl)}`);
  await page.waitForSelector('[data-view="home"] :is(.baby,.tcard)');
  return { ctx, page, errors };
}

export const noHScroll = async (page) => {
  const s = await page.evaluate(() => ({ sw: document.documentElement.scrollWidth, bw: document.body.scrollWidth, iw: window.innerWidth }));
  assert.ok(s.sw <= s.iw && s.bw <= s.iw, JSON.stringify(s));
};

/** 휴대폰에 저장된 기록 사본(IndexedDB bl-records) */
export function savedRecords(page) {
  return page.evaluate(() => new Promise((resolve, reject) => {
    const q = indexedDB.open('bl-records', 1);
    q.onupgradeneeded = () => q.result.createObjectStore('records', { keyPath: 'id' });
    q.onerror = () => reject(q.error);
    q.onsuccess = () => {
      const db = q.result;
      const g = db.transaction('records').objectStore('records').getAll();
      g.onsuccess = () => { db.close(); resolve(g.result); };
      g.onerror = () => { db.close(); reject(g.error); };
    };
  }));
}

/** 저장된 기록 사본이 조건을 맞출 때까지(최대 ms) */
export async function waitSaved(page, pred, ms = 10000) {
  const until = Date.now() + ms;
  for (;;) {
    const recs = await savedRecords(page);
    if (pred(recs)) return recs;
    if (Date.now() > until) throw new Error('저장된 사본이 조건과 다름: ' + JSON.stringify(recs).slice(0, 400));
    await new Promise((r) => setTimeout(r, 100));
  }
}

/** 화면 그림 저장: SHOTS 환경 변수(폴더)가 있을 때만. 없으면 찍지 않음. */
export async function shot(target, name, opts = {}) {
  const dir = process.env.SHOTS;
  if (!dir) return null;
  const { mkdirSync } = await import('node:fs');
  const { join, dirname } = await import('node:path');
  const path = join(dir, name);
  mkdirSync(dirname(path), { recursive: true });
  return target.screenshot({ ...opts, path });
}
