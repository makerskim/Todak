// 사본 저장: 기록은 저장소(IndexedDB 자리에 가짜), 작은 것은 localStorage. 옮기기·저장 공간 부족·늦은 받아오기.
import { test, beforeEach } from 'node:test';
import assert from 'node:assert/strict';

const quota = () => Object.assign(new Error('QuotaExceededError'), { name: 'QuotaExceededError' });

// 가짜 localStorage: full이면 setItem이 저장 공간 부족(지우기는 됨)
const mem = new Map();
let lsFull = null; // (key) => true면 그 키 저장 실패
globalThis.localStorage = {
  getItem: (k) => (mem.has(k) ? mem.get(k) : null),
  setItem: (k, v) => { if (lsFull && lsFull(k, String(v))) throw quota(); mem.set(k, String(v)); },
  removeItem: (k) => mem.delete(k),
};
let uid = 0;
Object.defineProperty(globalThis, 'crypto', { value: { randomUUID: () => 'id' + ++uid }, configurable: true });
globalThis.fetch = async () => { throw new TypeError('offline'); };

// 가짜 기록 저장소(IndexedDB 대신)
function fakeDb() {
  const recs = new Map();
  const d = {
    recs, failWrites: false, writes: 0,
    getAll: async () => [...recs.values()].map((r) => ({ ...r })),
    write: async (puts, dels) => {
      if (d.failWrites) throw quota();
      d.writes++;
      for (const r of puts) recs.set(r.id, { ...r });
      for (const id of dels) recs.delete(id);
    },
    clear: async () => { recs.clear(); },
  };
  return d;
}

import * as API from '../../app/js/api.js';
import * as STORE from '../../app/js/store.js';
import * as OUTBOX from '../../app/js/outbox.js';
import * as SYNC from '../../app/js/sync.js';

const rec = (id, extra = {}) => ({ id, babyId: 'b1', item: '소변', start: 1, end: 1, ml: null, poo: null, value: null, memo: '', by: '엄마', created: 1, updated: 1, deleted: false, ...extra });
const meta = () => JSON.parse(mem.get('bl.state'));
let db, errors;

beforeEach(() => {
  mem.clear(); lsFull = null; uid = 0; errors = [];
  db = fakeDb();
  STORE.setRecordBackend(db);
  STORE.setOnSaveError((e) => errors.push(e.name));
  STORE.clearSaved(); STORE.reset(); OUTBOX.reset();
  API.setEndpoint('https://example.test/exec'); API.setKey('KEY');
});

test('기록은 저장소에, bl.state에는 기록 없이 작은 것만', async () => {
  STORE.merge({ now: 50, records: [rec('a'), rec('b')], babies: [{ id: 'b1' }], me: { id: 'm1', name: '엄마' } });
  await STORE.settled();
  assert.deepEqual([...db.recs.keys()].sort(), ['a', 'b']);
  assert.equal(meta().records, undefined);
  assert.equal(meta().since, 50);
  STORE.merge({ now: 60, records: [rec('a', { deleted: true, updated: 2 })] });
  await STORE.settled();
  assert.deepEqual([...db.recs.keys()], ['b']);
});

test('다시 시작: bl.state는 바로, 기록은 저장소에서 읽어 채우고 알림', async () => {
  STORE.merge({ now: 50, records: [rec('a'), rec('b')], babies: [{ id: 'b1' }] });
  await STORE.settled();
  STORE.reset();
  const seen = [];
  const off = STORE.subscribe((s) => seen.push(s.records.size));
  STORE.load();
  assert.equal(STORE.state.since, 50);
  assert.deepEqual(STORE.state.babies, [{ id: 'b1' }]);
  await STORE.ready();
  off();
  assert.equal(STORE.state.records.size, 2);
  assert.equal(seen[seen.length - 1], 2);
});

test('저장소를 읽는 사이 바뀐 기록(지움 포함)은 읽어 온 옛 것으로 덮지 않음', async () => {
  STORE.merge({ now: 50, records: [rec('a', { memo: '옛' }), rec('b')] });
  await STORE.settled();
  STORE.reset();
  STORE.load();
  STORE.upsertLocal(rec('a', { memo: '새', updated: 3 }));
  STORE.merge({ now: 70, records: [rec('b', { deleted: true, updated: 3 })] });
  await STORE.ready();
  assert.equal(STORE.state.records.get('a').memo, '새');
  assert.ok(!STORE.state.records.has('b'));
});

test('옮기기: 예전 bl.state 안의 기록을 저장소로 옮기고 bl.state를 줄임(한 번만)', async () => {
  mem.set('bl.state', JSON.stringify({ records: [rec('a'), rec('b', { value: '37.5', item: '체온' })], babies: [{ id: 'b1' }], since: 99, held: [] }));
  STORE.load();
  assert.equal(STORE.state.records.size, 2, '화면은 바로 보임');
  await STORE.ready(); await STORE.settled();
  assert.deepEqual([...db.recs.keys()].sort(), ['a', 'b']);
  assert.equal(meta().records, undefined);
  assert.equal(meta().since, 99);
  STORE.reset(); STORE.load(); await STORE.ready();
  assert.equal(STORE.state.records.size, 2);
  assert.equal(STORE.state.records.get('b').value, 37.5);
});

test('옮기다 저장소가 가득 차면: 알림, 받은 시각 0으로(다음엔 전부 다시 받음)', async () => {
  mem.set('bl.state', JSON.stringify({ records: [rec('a')], since: 99 }));
  db.failWrites = true;
  STORE.load();
  await STORE.ready(); await STORE.settled();
  assert.deepEqual(errors, ['QuotaExceededError']);
  assert.equal(meta().since, 0);
  assert.equal(STORE.state.records.size, 1, '이번 실행에는 그대로 보임');
});

test('저장소가 비었는데 받은 시각이 있으면(지워짐) 전부 다시 받기', async () => {
  mem.set('bl.state', JSON.stringify({ since: 99, babies: [] }));
  STORE.load();
  await STORE.ready();
  assert.equal(STORE.state.since, 0);
});

test('저장소를 못 열면 예전처럼 bl.state에 기록까지 저장하고 전부 다시 받기', async () => {
  const broken = { getAll: async () => { throw new Error('idb'); }, write: async () => {}, clear: async () => {} };
  STORE.setRecordBackend(broken);
  mem.set('bl.state', JSON.stringify({ since: 99 }));
  STORE.load();
  await STORE.ready();
  assert.equal(STORE.state.since, 0);
  STORE.upsertLocal(rec('a'));
  assert.deepEqual(meta().records.map((r) => r.id), ['a']);
});

test('저장 공간 부족(localStorage): 눌러도 보낼 목록은 남고(먼저 저장), 알림', async () => {
  STORE.merge({ now: 0, records: [], babies: [{ id: 'b1', name: '하준' }], me: { id: 'm1', name: '엄마' } });
  lsFull = (k) => k === 'bl.state';
  const r = SYNC.toggle('b1', '수면');
  assert.ok(r.created);
  assert.equal(JSON.parse(mem.get('bl.outbox')).length, 1, '보낼 목록 저장됨');
  assert.ok(STORE.state.records.has(r.rec.id), '화면에는 보임');
  assert.ok(errors.includes('QuotaExceededError'));
});

test('보낼 목록 저장이 실패해도 던지지 않고 알림, 목록은 메모리에 남아 보냄', async () => {
  STORE.merge({ now: 0, records: [], babies: [{ id: 'b1', name: '하준' }], me: { id: 'm1', name: '엄마' } });
  lsFull = () => true;
  assert.doesNotThrow(() => SYNC.toggle('b1', '소변'));
  assert.equal(OUTBOX.size(), 1);
  assert.ok(errors.length >= 1);
  assert.ok(errors.every((e) => e === 'QuotaExceededError'));
});

test('저장소 없는 경우(기록이 bl.state): 보낼 목록 자리가 없으면 기록을 빼서 자리를 만들고 목록을 저장', async () => {
  STORE.setRecordBackend(null);
  STORE.merge({ now: 40, records: [rec('a'), rec('b')], babies: [{ id: 'b1', name: '하준' }], me: { id: 'm1', name: '엄마' } });
  assert.equal(meta().records.length, 2);
  const cap = mem.get('bl.state').length; // bl.state가 이보다 크거나 bl.outbox가 들어갈 자리가 없음
  lsFull = (k, v) => (k === 'bl.state' ? v.length > cap : [...mem.entries()].filter(([x]) => x !== k).reduce((n, [, y]) => n + y.length, 0) + v.length > cap + 50);
  SYNC.toggle('b1', '소변');
  assert.equal(JSON.parse(mem.get('bl.outbox')).length, 1, '보낼 목록은 저장됨');
  assert.equal(meta().records, undefined);
  assert.equal(meta().since, 0, '다음에 전부 다시 받음');
});

test('늦게 도착한 받아오기 답이 보내기 답(더 새 서버 사본)을 되돌리지 않음', async () => {
  STORE.merge({ now: 10, records: [rec('a', { memo: '처음', updated: 10 })] });
  STORE.upsertLocal(rec('a', { memo: '고침', updated: 20 }), true); // 보내기 답
  STORE.merge({ now: 30, records: [rec('a', { memo: '처음', updated: 10 })] }); // 그 전에 읽힌 받아오기
  assert.equal(STORE.state.records.get('a').memo, '고침');
  STORE.merge({ now: 40, records: [rec('a', { deleted: true, updated: 15 })] });
  assert.ok(STORE.state.records.has('a'), '옛 삭제도 건너뜀');
  STORE.merge({ now: 50, records: [rec('a', { memo: '아빠가', updated: 25 })] });
  assert.equal(STORE.state.records.get('a').memo, '아빠가', '더 새 것은 받음');
  // 휴대폰 시계로 찍힌 내 사본은 견주지 않고 서버 것을 받음(시계가 틀려도 묶이지 않게)
  STORE.upsertLocal(rec('a', { memo: '내 시계', updated: 999 }));
  STORE.merge({ now: 60, records: [rec('a', { memo: '서버', updated: 26 })] });
  assert.equal(STORE.state.records.get('a').memo, '서버');
});

test('이미 받은 사본이 있는데 다시 load해도(로그인 직후 받아오기 시작) 메모리 기록을 지우지 않음', async () => {
  STORE.merge({ now: 50, records: [rec('a'), rec('b')] });
  STORE.load();
  assert.equal(STORE.state.records.size, 2);
  await STORE.ready(); await STORE.settled();
  assert.equal(STORE.state.records.size, 2);
  assert.deepEqual([...db.recs.keys()].sort(), ['a', 'b']);
});

test('시작 직후: 저장소를 읽는 동안은 isLoaded false, 받아오기·보내기는 다 읽을 때까지 기다림(진행 중 수면을 빈 목록으로 판단하지 않게)', async () => {
  const sleep = rec('s1', { item: '수면', start: 5, end: null, updated: 5 });
  await db.write([sleep], []);
  mem.set('bl.state', JSON.stringify({ since: 50, babies: [{ id: 'b1', name: '하준' }], me: { id: 'm1', name: '엄마' } }));
  let release;
  const gate = new Promise((r) => { release = r; });
  const slowGetAll = db.getAll;
  db.getAll = async () => { await gate; return slowGetAll(); };
  const asked = [];
  globalThis.fetch = async (url, init) => { asked.push(JSON.parse(init.body)); return { ok: true, text: async () => JSON.stringify({ ok: true, now: 60, records: [], babies: [{ id: 'b1', name: '하준' }], family: [], settings: {}, me: { id: 'm1', name: '엄마' } }) }; };
  STORE.load(); OUTBOX.load();
  assert.equal(STORE.isLoaded(), false);
  const p = SYNC.pull();
  await new Promise((r) => setTimeout(r, 20));
  assert.equal(asked.length, 0, '읽기 전에는 받아오지 않음');
  release();
  await p;
  assert.equal(STORE.isLoaded(), true);
  assert.ok(asked[0].since > 0 && asked[0].since <= 50);
  // 다 읽은 뒤 누르면 진행 중인 수면을 끝냄(새로 시작하지 않음)
  const t = SYNC.toggle('b1', '수면');
  assert.equal(t.created, undefined);
  assert.equal(t.rec.id, 's1');
  assert.notEqual(t.rec.end, null);
  globalThis.fetch = async () => { throw new TypeError('offline'); };
});
