import { test, beforeEach } from 'node:test';
import assert from 'node:assert/strict';

// 가짜 localStorage
const mem = new Map();
globalThis.localStorage = {
  getItem: (k) => (mem.has(k) ? mem.get(k) : null),
  setItem: (k, v) => mem.set(k, String(v)),
  removeItem: (k) => mem.delete(k),
  key: (i) => [...mem.keys()][i] ?? null,
  get length() { return mem.size; },
};
// 결정적 id
let uid = 0;
Object.defineProperty(globalThis, 'crypto', { value: { randomUUID: () => 'id' + ++uid }, configurable: true });

// 가짜 서버: 기록 표 + 요청 기록
let opsDown = false, online, server, calls, failAll, onOps;
function serverState() { return { now: 1000, recs: new Map(), me: { id: 'm1', name: '엄마', role: '관리자' }, babies: [{ id: 'b1', name: '하준' }] }; }
globalThis.fetch = async (url, init) => {
  calls.push({ url, init, body: JSON.parse(init.body) });
  if (!online) throw new TypeError('fetch failed');
  if (failAll) return reply(failAll);
  if (opsDown && JSON.parse(init.body).a === 'ops') throw new TypeError('ops down');
  const b = JSON.parse(init.body);
  if (b.a === 'pull') {
    return reply({ ok: true, now: server.now, records: [...server.recs.values()].filter((r) => r.updated > (b.since || 0)), babies: server.babies, family: [], settings: { recordName: 'x' }, me: server.me });
  }
  if (b.a === 'ops') return reply({ ok: true, now: 99999, results: b.ops.map((op) => onOps(op)) });
  return reply({ ok: false, err: 'bad_action' });
};
const reply = (o) => ({ ok: true, text: async () => JSON.stringify(o) });
// 기본 서버 동작: toggle은 새 기록을 만든다
function defaultOps(op) {
  if (op.t === 'toggle') {
    const rec = { id: op.newId, babyId: op.babyId, item: op.item, start: op.at, end: null, ml: null, poo: null, value: null, memo: '', by: '엄마', created: 1, updated: 1, deleted: false };
    server.recs.set(rec.id, rec);
    return { opId: op.opId, ok: true, rec, ended: [] };
  }
  if (op.t === 'update') return { opId: op.opId, ok: true, rec: { ...server.recs.get(op.id), ...op.patch, updated: 5 }, ended: [] };
  if (op.t === 'delete') return { opId: op.opId, ok: true, rec: { ...server.recs.get(op.id), deleted: true, updated: 5 }, ended: [] };
  return { opId: op.opId, ok: false, err: 'bad_op' };
}

// 모듈이 서로 같은 쿼리로 import 하지 못하므로 reset() 방식으로 통일
import * as API from '../../app/js/api.js';
import * as STORE from '../../app/js/store.js';
import * as OUTBOX from '../../app/js/outbox.js';
import * as SYNC from '../../app/js/sync.js';

beforeEach(() => {
  mem.clear(); uid = 0; online = true; opsDown = false; failAll = null; calls = []; server = serverState(); onOps = defaultOps;
  STORE.reset(); OUTBOX.reset(); API.setEndpoint('https://example.test/exec'); API.setKey('KEY');
  STORE.merge({ now: 0, records: [], babies: server.babies, family: [], settings: {}, me: { id: 'm1', name: '엄마' } });
});

test('요청 모양: POST text/plain, 본문에 a와 k', async () => {
  await SYNC.pull();
  const c = calls[0];
  assert.equal(c.url, 'https://example.test/exec');
  assert.equal(c.init.method, 'POST');
  assert.equal(c.init.headers['Content-Type'], 'text/plain;charset=utf-8');
  assert.equal(c.init.redirect, 'follow');
  assert.equal(c.body.a, 'pull'); assert.equal(c.body.k, 'KEY');
  assert.equal(API.getKey(), 'KEY'); assert.equal(mem.get('bl.key'), 'KEY');
});

test('ok:false는 ApiError, 네트워크 실패는 NetworkError', async () => {
  failAll = { ok: false, err: 'forbidden' };
  await assert.rejects(API.call('pull', {}), (e) => e instanceof API.ApiError && e.err === 'forbidden');
  failAll = null; online = false;
  await assert.rejects(API.call('pull', {}), (e) => e instanceof API.NetworkError && e.err === 'network' && e instanceof API.ApiError);
});

test('끊김 중 toggle 3번: 사본 즉시, 목록 3개, 연결되면 순서대로 보내고 비움', async () => {
  online = false;
  const r1 = SYNC.toggle('b1', '분유');
  const r2 = SYNC.toggle('b1', '수면');
  const r3 = SYNC.toggle('b1', '소변'.length ? '모유' : '모유');
  assert.ok(r1.created && r2.created && r3.created);
  assert.deepEqual(r3.ended.map((e) => e.item), ['수면']);
  assert.equal(STORE.state.records.size, 3);
  assert.equal(STORE.state.records.get(r2.rec.id).end, STORE.state.records.get(r3.rec.id).start);
  await SYNC.flushNow();
  assert.equal(OUTBOX.size(), 3);
  assert.equal(JSON.parse(mem.get('bl.outbox')).length, 3);
  online = true; calls = [];
  await OUTBOX.flush();
  assert.equal(OUTBOX.size(), 0);
  const sent = calls.filter((c) => c.body.a === 'ops');
  assert.equal(sent.length, 1);
  assert.deepEqual(sent[0].body.ops.map((o) => o.item), ['분유', '수면', '모유']);
  assert.ok(sent[0].body.ops.every((o) => o.t === 'toggle' && o.opId && o.newId));
  assert.equal(JSON.parse(mem.get('bl.outbox')).length, 0);
});

test('서버가 기존 기록을 돌려주면 임시 기록이 서버 기록으로 바뀜, 대기 중 ops의 id도 바뀜(지우기·되살리기는 버림)', async () => {
  const real = { id: 'REAL', babyId: 'b1', item: '수면', start: 500, end: null, ml: null, poo: null, value: null, memo: '', by: '아빠', created: 500, updated: 500, deleted: false };
  online = false;
  const t = SYNC.toggle('b1', '수면');
  const tmp = t.rec.id;
  SYNC.updateRecord(tmp, { memo: '메모' });
  SYNC.deleteRecord(tmp);
  SYNC.restoreRecord(tmp);
  onOps = (op) => (op.t === 'toggle' ? { opId: op.opId, ok: true, rec: real, ended: [] } : defaultOps2(op));
  function defaultOps2(op) { return { opId: op.opId, ok: true, rec: { ...real, updated: 7 }, ended: [] }; }
  // 한 개씩 보내면 첫 답(서버 기록 REAL) 뒤에 나가는 op는 REAL id로 바뀌어 있어야 함
  await new Promise((r) => setImmediate(r));
  online = true; calls = [];
  await OUTBOX.flush({ max: 1 });
  assert.ok(!STORE.state.records.has(tmp));
  assert.ok(STORE.state.records.has('REAL'));
  const sent = calls.filter((c) => c.body.a === 'ops').map((c) => c.body.ops[0]);
  assert.deepEqual(sent.map((o) => o.t), ['toggle', 'update']);
  assert.ok(sent.slice(1).every((o) => o.id === 'REAL'), JSON.stringify(sent));
  assert.equal(OUTBOX.size(), 0);
});

test('[취소]: 내 시작이 남이 막 시작한 기록과 합쳐지면 지우기를 보내지 않음(남의 기록이 지워지지 않게)', async () => {
  const real = { id: 'REAL', babyId: 'b1', item: '수면', start: 500, end: null, ml: null, poo: null, value: null, memo: '', by: '아빠', created: 500, updated: 500, deleted: false };
  online = false;
  const t = SYNC.toggle('b1', '수면');
  SYNC.deleteRecord(t.rec.id); // 토스트의 [취소]
  onOps = (op) => (op.t === 'toggle' ? { opId: op.opId, ok: true, rec: real, ended: [] } : { opId: op.opId, ok: true, rec: { ...real, deleted: true, updated: 9 }, ended: [] });
  await new Promise((r) => setImmediate(r));
  online = true; calls = [];
  await OUTBOX.flush();
  const sent = calls.filter((c) => c.body.a === 'ops').flatMap((c) => c.body.ops);
  assert.deepEqual(sent.map((o) => o.t), ['toggle']);
  assert.equal(OUTBOX.size(), 0);
  assert.equal(STORE.state.records.get('REAL').deleted, false);
});

test('앱 재시작: 남은 목록과 사본이 다시 읽히고 다시 보내짐', async () => {
  online = false;
  SYNC.toggle('b1', '분유'); SYNC.toggle('b1', '소변');
  await SYNC.flushNow();
  const sentOpIds = JSON.parse(mem.get('bl.outbox')).map((o) => o.opId);
  STORE.reset(); OUTBOX.reset();
  assert.equal(STORE.state.records.size, 0);
  STORE.load(); OUTBOX.load();
  assert.equal(STORE.state.records.size, 2);
  assert.equal(OUTBOX.size(), 2);
  online = true; calls = [];
  await OUTBOX.flush();
  const ops = calls.find((c) => c.body.a === 'ops').body.ops;
  assert.deepEqual(ops.map((o) => o.opId), sentOpIds);
  assert.equal(OUTBOX.size(), 0);
});

test('두 창: 다른 창이 목록을 덮어써도 다음에 켤 때 누른 차례대로 살아나고, 다른 창이 보낸 것은 다시 보내지 않음', async () => {
  online = false;
  SYNC.toggle('b1', '분유'); SYNC.toggle('b1', '소변');
  await SYNC.flushNow();
  const [a, b] = OUTBOX.peek().map((o) => o.opId);
  mem.set('bl.outbox', '[]'); // 다른 창이 제 목록으로 덮어씀
  OUTBOX.reset(); OUTBOX.load();
  assert.deepEqual(OUTBOX.peek().map((o) => o.opId), [a, b]);
  OUTBOX.enqueue({ t: 'delete', id: 'z' });
  mem.delete('bl.op.' + a); // 다른 창이 첫째를 보냄
  OUTBOX.reset(); OUTBOX.load();
  assert.deepEqual(OUTBOX.peek().map((o) => o.t), ['toggle', 'delete']);
  online = true;
  await OUTBOX.flush();
  assert.equal([...mem.keys()].some((k) => k.startsWith('bl.op.')), false);
  OUTBOX.enqueue({ t: 'delete', id: 'z' }); OUTBOX.clearSaved();
  assert.equal([...mem.keys()].some((k) => k.startsWith('bl.op.') || k === 'bl.outbox'), false);
});

test('받아온 삭제 기록은 사본에서 지워짐', async () => {
  STORE.upsertLocal({ id: 'x', babyId: 'b1', item: '분유', start: 1, end: 2, updated: 1, deleted: false });
  server.recs.set('x', { id: 'x', babyId: 'b1', item: '분유', start: 1, end: 2, updated: 50, deleted: true });
  await SYNC.pull();
  assert.ok(!STORE.state.records.has('x'));
  assert.equal(STORE.state.since, 1000);
});

test('pull은 보낼 목록에 걸린 기록을 덮지 않음, 바뀐 것은 반영, 아기/설정은 교체', async () => {
  online = false;
  const t = SYNC.toggle('b1', '분유');
  online = true;
  server.recs.set(t.rec.id, { ...t.rec, end: 9999, ml: 100, updated: 60 });
  server.recs.set('o', { id: 'o', babyId: 'b1', item: '소변', start: 3, end: null, updated: 60, deleted: false });
  await SYNC.pull();
  assert.equal(STORE.state.records.get(t.rec.id).end, null);
  assert.ok(STORE.state.records.has('o'));
  assert.equal(STORE.state.settings.recordName, 'x');
  assert.equal(STORE.state.me.name, '엄마');
});

test('커서는 pull의 now만', async () => {
  SYNC.toggle('b1', '분유');
  await OUTBOX.flush();
  assert.equal(STORE.state.since, 0);
  await SYNC.pull();
  assert.equal(STORE.state.since, 1000);
});

test('bad_key / forbidden: 보내기 멈춤, 상태 auth, 목록 유지', async () => {
  const seen = [];
  const un = STORE.subscribe(() => seen.push(STORE.state.status));
  failAll = { ok: false, err: 'bad_key' };
  SYNC.toggle('b1', '분유');
  await OUTBOX.flush();
  assert.equal(STORE.state.status, 'auth');
  assert.ok(seen.includes('auth'));
  assert.equal(OUTBOX.size(), 1);
  assert.equal(OUTBOX.retryPending(), false);
  un();
  failAll = null; calls = [];
  await OUTBOX.flush();
  assert.equal(OUTBOX.size(), 0);
  assert.notEqual(STORE.state.status, 'auth');
});

test('네트워크 실패: 2,4,8…60초 뒤 재시도 간격, 성공하면 처음으로', async () => {
  online = false;
  SYNC.toggle('b1', '분유');
  await new Promise((r) => setImmediate(r));
  const delays = [OUTBOX.nextDelay()];
  for (let i = 0; i < 6; i++) { await OUTBOX.flush(); delays.push(OUTBOX.nextDelay()); }
  assert.deepEqual(delays, [2000, 4000, 8000, 16000, 32000, 60000, 60000]);
  assert.equal(OUTBOX.retryPending(), true);
  online = true;
  await OUTBOX.flush();
  assert.equal(OUTBOX.size(), 0);
  assert.equal(OUTBOX.nextDelay(), 2000);
});

test('개별 ok:false(bad_time): 그 op만 버리고 계속, 그리고 pull', async () => {
  onOps = (op) => (op.item === '분유' ? { opId: op.opId, ok: false, err: 'bad_time' } : defaultOps(op));
  online = false;
  SYNC.toggle('b1', '분유');
  const u = SYNC.toggle('b1', '소변');
  online = true;
  server.recs.set('srv', { id: 'srv', babyId: 'b1', item: '체온', start: 1, end: null, updated: 70, deleted: false });
  calls = [];
  await OUTBOX.flush();
  assert.equal(OUTBOX.size(), 0);
  assert.ok(![...STORE.state.records.values()].some((r) => r.item === '분유'), '거절된 임시 기록은 사라짐');
  assert.ok(STORE.state.records.has(u.rec.id));
  await new Promise((r) => setImmediate(r));
  assert.ok(calls.some((c) => c.body.a === 'pull'), 'pull 호출');
  assert.ok(STORE.state.records.has('srv'));
});

test('한 번에 최대 20개', async () => {
  online = false;
  for (let i = 0; i < 25; i++) SYNC.toggle('b1', i % 2 ? '소변' : '대변');
  online = true; calls = [];
  await OUTBOX.flush();
  const sizes = calls.filter((c) => c.body.a === 'ops').map((c) => c.body.ops.length);
  assert.deepEqual(sizes, [20, 5]);
});

test('delete는 사본에서 숨기고 restore는 되돌림, 서버에는 op가 감', async () => {
  const t = SYNC.toggle('b1', '소변');
  await OUTBOX.flush();
  SYNC.deleteRecord(t.rec.id);
  assert.equal(STORE.list().length, 0);
  SYNC.restoreRecord(t.rec.id);
  assert.equal(STORE.list().length, 1);
  const ops = JSON.parse(mem.get('bl.outbox')).map((o) => o.t);
  assert.deepEqual(ops, ['delete', 'restore']);
});

test('addRecord / updateRecord 즉시 반영', async () => {
  const rec = { id: 'a1', babyId: 'b1', item: '체온', start: 5, end: null, value: 36.5 };
  SYNC.addRecord(rec);
  assert.equal(STORE.state.records.get('a1').value, 36.5);
  assert.equal(STORE.state.records.get('a1').by, '엄마');
  SYNC.updateRecord('a1', { value: 37 });
  assert.equal(STORE.state.records.get('a1').value, 37);
  const ops = JSON.parse(mem.get('bl.outbox'));
  assert.deepEqual(ops.map((o) => o.t), ['add', 'update']);
});

test('구독은 변경마다, 해제 가능', async () => {
  let n = 0; const un = STORE.subscribe(() => n++);
  SYNC.toggle('b1', '분유');
  assert.ok(n > 0); const m = n; un();
  SYNC.toggle('b1', '소변');
  assert.equal(n, m);
});

test('start(): 노드에서도 안전, stop 반환', async () => {
  const stop = SYNC.start({ interval: 1e6 });
  assert.equal(typeof stop, 'function');
  stop();
});

test('같은 묶음 안 임시 번호: toggle 뒤 update가 서버 기록 번호로 나가고 ml이 남음', async () => {
  const real = { id: 'REAL', babyId: 'b1', item: '분유', start: 500, end: null, ml: null, poo: null, value: null, memo: '', by: '아빠', created: 500, updated: 500, deleted: false };
  server.recs.set('REAL', real);
  onOps = (op) => (op.t === 'toggle'
    ? { opId: op.opId, ok: true, rec: real, ended: [] }
    : (server.recs.has(op.id) ? { opId: op.opId, ok: true, rec: { ...real, ...op.patch, updated: 8 }, ended: [] } : { opId: op.opId, ok: false, err: 'not_found' }));
  online = false;
  const t = SYNC.toggle('b1', '분유');
  SYNC.updateRecord(t.rec.id, { ml: 120 });
  await new Promise((r) => setImmediate(r));
  online = true; calls = [];
  await OUTBOX.flush();
  const sent = calls.filter((c) => c.body.a === 'ops').map((c) => c.body.ops);
  assert.equal(sent.length, 2);
  assert.equal(sent[1][0].t, 'update');
  assert.equal(sent[1][0].id, 'REAL');
  assert.equal(STORE.state.records.get('REAL').ml, 120);
  assert.ok(!STORE.state.records.has(t.rec.id));
});

test('받아오기가 보낼 목록에 걸린 기록을 건너뛰어도 목록이 빠진 뒤 다시 적용됨(기준 시각이 지나가도)', async () => {
  opsDown = true;
  SYNC.toggle('b1', '수면');
  await new Promise((r) => setImmediate(r));
  server.recs.set('OTHER', { id: 'OTHER', babyId: 'b1', item: '모유', start: 5, end: null, ml: null, poo: null, value: null, memo: '', by: '아빠', created: 60, updated: 60, deleted: false });
  await SYNC.pull();
  assert.equal(STORE.state.since, 1000);
  assert.ok(!STORE.state.records.has('OTHER'), '아직 목록에 걸림');
  opsDown = false;
  await OUTBOX.flush();
  assert.equal(OUTBOX.size(), 0);
  assert.ok(STORE.state.records.has('OTHER'), '목록이 빠진 뒤 반영');
  assert.equal(STORE.state.held.size, 0);
});

test('걸림 범위는 열린 기록과 새 번호뿐: 이미 끝난 기록은 바로 반영', async () => {
  opsDown = true;
  SYNC.toggle('b1', '수면');
  await new Promise((r) => setImmediate(r));
  server.recs.set('DONE', { id: 'DONE', babyId: 'b1', item: '수면', start: 5, end: 9, updated: 60, deleted: false });
  await SYNC.pull();
  assert.ok(STORE.state.records.has('DONE'));
});

test('거절된 update는 원래 값으로, 거절된 toggle은 자동 종료도 되돌림', async () => {
  const x = { id: 'x', babyId: 'b1', item: '분유', start: 1, end: 2, ml: 10, memo: '', updated: 1, deleted: false };
  const sl = { id: 'sl', babyId: 'b1', item: '수면', start: 1, end: null, memo: '', updated: 1, deleted: false };
  STORE.upsertLocal(x); STORE.upsertLocal(sl);
  onOps = (op) => ({ opId: op.opId, ok: false, err: op.t === 'update' ? 'bad_time' : 'bad_op' });
  opsDown = true;
  SYNC.updateRecord('x', { ml: 50 });
  const t = SYNC.toggle('b1', '모유');
  SYNC.updateRecord(t.rec.id, { memo: '뒤' });
  assert.equal(STORE.state.records.get('x').ml, 50);
  assert.notEqual(STORE.state.records.get('sl').end, null);
  await new Promise((r) => setImmediate(r));
  opsDown = false;
  await OUTBOX.flush();
  assert.equal(OUTBOX.size(), 0);
  assert.equal(STORE.state.records.get('x').ml, 10);
  assert.equal(STORE.state.records.get('sl').end, null);
  assert.ok(!STORE.state.records.has(t.rec.id), '유령 기록 없음');
});

test('거절된 delete는 삭제 표시를 되돌림', async () => {
  STORE.upsertLocal({ id: 'y', babyId: 'b1', item: '소변', start: 1, end: null, updated: 1, deleted: false });
  onOps = (op) => ({ opId: op.opId, ok: false, err: 'not_found' });
  SYNC.deleteRecord('y');
  await OUTBOX.flush();
  assert.equal(STORE.state.records.get('y').deleted, false);
});

test('op별 err:server는 버리지 않고 다시 보냄', async () => {
  let n = 0;
  onOps = (op) => (n++ === 0 ? { opId: op.opId, ok: false, err: 'server' } : defaultOps(op));
  opsDown = true;
  const t = SYNC.toggle('b1', '분유');
  await new Promise((r) => setImmediate(r));
  opsDown = false;
  await OUTBOX.flush();
  assert.equal(OUTBOX.size(), 1);
  assert.ok(STORE.state.records.has(t.rec.id));
  assert.equal(OUTBOX.retryPending(), true);
  await OUTBOX.flush();
  assert.equal(OUTBOX.size(), 0);
});

test('보낼 목록이 빠져 걸린 기록이 풀리면 구독자에게 알리고 저장함', async () => {
  opsDown = true;
  SYNC.toggle('b1', '수면');
  await new Promise((r) => setImmediate(r));
  server.recs.set('OTHER', { id: 'OTHER', babyId: 'b1', item: '모유', start: 5, end: null, ml: null, poo: null, value: null, memo: '', by: '아빠', created: 60, updated: 60, deleted: false });
  await SYNC.pull();
  assert.ok(!STORE.state.records.has('OTHER'));
  const seen = [];
  const off = STORE.subscribe((s) => seen.push(s.records.has('OTHER')));
  opsDown = false;
  await OUTBOX.flush();
  off();
  assert.ok(seen.includes(true), '풀린 뒤 알림');
  assert.equal(seen[seen.length - 1], true);
  const saved = JSON.parse(localStorage.getItem('bl.state'));
  assert.ok(saved.records.some((r) => r.id === 'OTHER'), '풀린 기록도 저장');
});

test('받아온 기록의 value는 숫자로(글자 칸이라 글자로 옴), 비었거나 숫자가 아니면 null', async () => {
  const rec = (id, value) => ({ id, babyId: 'b1', item: '체온', start: 1, end: null, ml: null, poo: null, value, memo: '', by: '엄마', created: 1, updated: 2, deleted: false });
  STORE.merge({ now: 5, records: [rec('a', '37.5'), rec('b', ''), rec('c', null), rec('d', '해열제'), rec('e', 4.2), rec('f', ' 52 ')] });
  const v = (id) => STORE.state.records.get(id).value;
  assert.deepEqual(['a', 'b', 'c', 'd', 'e', 'f'].map(v), [37.5, null, null, null, 4.2, 52]);
  // 보내고 돌아온 기록(ops 결과)도 같은 모양
  onOps = (op) => ({ opId: op.opId, ok: true, rec: { ...op.rec, value: '36.9' }, ended: [] });
  SYNC.addRecord({ babyId: 'b1', item: '체온', start: 3, value: 36.9 });
  await OUTBOX.flush();
  assert.ok([...STORE.state.records.values()].some((r) => r.value === 36.9));
  assert.ok(![...STORE.state.records.values()].some((r) => typeof r.value === 'string'));
});

test('먼저 보낼 것(새 버튼 목록)이 안 나가면 기록도 보내지 않고 조금 뒤 다시, 나가면 그다음 기록', async () => {
  const order = [];
  let ready = false;
  OUTBOX.setBeforeSend(async () => { order.push('buttons'); return ready; });
  try {
    online = false;
    const t = SYNC.toggle('b1', '터미타임');
    online = true;
    calls = [];
    await OUTBOX.flush();
    assert.equal(calls.filter((c) => c.body.a === 'ops').length, 0, '버튼이 못 나가면 기록도 기다림');
    assert.equal(OUTBOX.size(), 1);
    assert.equal(OUTBOX.retryPending(), true);
    ready = true;
    onOps = (op) => { order.push('ops'); return defaultOps(op); };
    await OUTBOX.flush();
    assert.deepEqual(order.slice(-2), ['buttons', 'ops'], '버튼 다음 기록');
    assert.equal(order.filter((x) => x === 'ops').length, 1);
    assert.equal(OUTBOX.size(), 0);
    assert.ok(STORE.state.records.has(t.rec.id));
  } finally { OUTBOX.setBeforeSend(null); }
});

test('bad_item 거절이라도 못 보낸 버튼 목록이 있으면 되돌리지 않고 다시 보냄', async () => {
  let pending = true;
  OUTBOX.setHeld(() => pending);
  try {
    onOps = (op) => (pending ? { opId: op.opId, ok: false, err: 'bad_item' } : defaultOps(op));
    opsDown = true;
    const t = SYNC.toggle('b1', '터미타임');
    await new Promise((r) => setImmediate(r));
    opsDown = false;
    await OUTBOX.flush();
    assert.equal(OUTBOX.size(), 1, '남김');
    assert.ok(STORE.state.records.has(t.rec.id), '사본도 그대로');
    pending = false;
    await OUTBOX.flush();
    assert.equal(OUTBOX.size(), 0);
    assert.ok(STORE.state.records.has(t.rec.id));
    // 버튼 목록이 없으면 bad_item은 예전처럼 되돌림
    onOps = (op) => ({ opId: op.opId, ok: false, err: 'bad_item' });
    const u = SYNC.toggle('b1', '놀이');
    await OUTBOX.flush();
    assert.ok(!STORE.state.records.has(u.rec.id));
  } finally { OUTBOX.setHeld(null); }
});

// ── 수면이 두 개 떠 있던 일 ──
const srvRec = (id, o) => ({ id, babyId: 'b1', item: '수면', start: 1, end: null, ml: null, poo: null, value: null, memo: '', by: '엄마', created: 1, updated: 1, deleted: false, ...o });
const openSleeps = () => STORE.list().filter((r) => r.item === '수면' && r.end === null).map((r) => r.id);

test('수유를 보내는 중에 받아온 옛 답이 함께 끝낸 수면을 되살리지 않음', async () => {
  server.recs.set('s1', srvRec('s1'));
  await SYNC.pull();
  STORE.state.settings = { ...STORE.state.settings, autoSleep: true };
  opsDown = true;
  SYNC.toggle('b1', '분유');
  await new Promise((r) => setImmediate(r));
  assert.deepEqual(openSleeps(), [], '수유를 누르면 수면은 끝남');
  STORE.merge({ now: server.now, records: [srvRec('s1')] }, OUTBOX.touches); // 보내기 전에 떠난 옛 답
  assert.deepEqual(openSleeps(), []);
});

test('이미 두 개 떠 있는 휴대폰: 다음 받아오기에서 전부 다시 받아 하나로 맞춤(놓친 끝남, 서버에 없는 것 모두)', async () => {
  const D = 86400e3;
  server.now = 100 * D;
  server.recs.set('old', srvRec('old', { start: 90 * D, end: 90 * D + 1000, updated: 90 * D }));
  server.recs.set('cur', srvRec('cur', { start: 99.9 * D, updated: 99.9 * D }));
  STORE.merge({ now: server.now, records: [
    srvRec('old', { start: 90 * D, updated: 89 * D }),   // 끝난 것을 놓침
    srvRec('ghost', { start: 95 * D, updated: 95 * D }), // 서버에 아예 없음
    srvRec('cur', { start: 99.9 * D, updated: 99.9 * D }),
  ] });
  assert.equal(openSleeps().length, 3);
  const real = Date.now;
  Date.now = () => real() + 3600e3; // 앞 시험의 "방금 전부 받음"과 겹치지 않게
  try { await SYNC.pull(); } finally { Date.now = real; }
  assert.deepEqual(openSleeps(), ['cur']);
  assert.ok(STORE.state.records.has('old'));
  assert.ok(!STORE.state.records.has('ghost'));
});

test('다시 맞출 때 아직 못 보낸 기록은 지우지 않음', async () => {
  server.now = Date.now() + 10 * 60e3;
  server.recs.set('x', srvRec('x', { item: '소변', updated: 5 }));
  opsDown = true;
  const t = SYNC.toggle('b1', '수면');
  await new Promise((r) => setImmediate(r));
  await SYNC.pull();
  assert.ok(STORE.state.records.has(t.rec.id));
});
