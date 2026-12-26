import { test } from 'node:test';
import assert from 'node:assert/strict';
import { makeGoogle } from './fake-google.mjs';
import { loadGas } from './load.mjs';
import { TOGGLE_CASES } from '../shared/toggle-cases.mjs';
import { KAKAO, post, setupAdmin } from './helpers.mjs';

const T0 = Date.UTC(2026, 11, 20, 3, 0, 0);
const plain = (v) => JSON.parse(JSON.stringify(v));
const mom = { id: 'f1', name: '엄마', role: '관리자' };
const dad = { id: 'f2', name: '아빠', role: '기록' };

const setup = () => {
  const g = makeGoogle({ now: () => T0, kakao: KAKAO });
  const gas = loadGas(g.globals);
  gas.ensureTabs();
  return { g, gas };
};
const rows = (gas) => plain(gas.readAll('기록'));
const seed = (gas, r) => gas.upsert('기록', {
  id: r.id, 아기id: r.babyId, 항목: r.item, 시작: r.start, 종료: r.end ?? null, 기록한사람: r.by || '엄마',
  메모: '', 만든시각: r.start, 바뀐시각: r.start, 삭제됨: false,
});
const run = (gas, member, ops) => plain(gas.applyOps(member, ops));
const toggle = (opId, babyId, item, at, newId) => ({ opId, t: 'toggle', babyId, item, at, newId });

for (const c of TOGGLE_CASES) {
  test(`toggle 표: ${c.name}`, () => {
    const { gas } = setup();
    c.existing.forEach((r) => seed(gas, r));
    const before = rows(gas).length;
    const res = run(gas, { id: 'x', name: c.me, role: '기록' }, [{ opId: 'o1', ...{ t: 'toggle' }, ...c.op }]);
    assert.equal(res.results[0].ok, true);
    const rec = res.results[0].rec;
    for (const [k, v] of Object.entries(c.expect.rec)) assert.equal(rec[k], v, k);
    assert.deepEqual(res.results[0].ended.map((e) => ({ id: e.id, end: e.end })), c.expect.ended);
    assert.equal(rows(gas).length, before + (c.expect.created ? 1 : 0));
  });
}

test('toggle: 새 기록은 기록한사람·만든/바뀐시각·삭제됨 설정', () => {
  const { gas } = setup();
  const r = run(gas, mom, [toggle('o1', 'b1', '분유', T0 - 5000, 'n1')]);
  assert.equal(r.now, T0);
  const rec = r.results[0].rec;
  assert.equal(rec.by, '엄마'); assert.equal(rec.created, T0); assert.equal(rec.updated, T0); assert.equal(rec.deleted, false);
  assert.equal(rec.ml, null); assert.equal(rec.memo, '');
});

test('toggle: 시간이 걸리지 않는 항목은 bad_item', () => {
  const { gas } = setup();
  const r = run(gas, mom, [toggle('o1', 'b1', '소변', T0, 'n1')]);
  assert.deepEqual([r.results[0].ok, r.results[0].err], [false, 'bad_item']);
  assert.equal(rows(gas).length, 0);
});

test('toggle: 수면과 분유는 동시에 진행될 수 있다', () => {
  const { gas } = setup();
  run(gas, mom, [toggle('o1', 'b1', '수면', T0 - 600000, 'n1'), toggle('o2', 'b1', '분유', T0, 'n2')]);
  assert.equal(rows(gas).filter((r) => r['종료'] === null).length, 2);
});

test('Review 1: 다른 기기가 막 시작한 수면 → 줄 1개, 2분 넘으면 정상 종료', () => {
  const { gas } = setup();
  run(gas, mom, [toggle('o1', 'b1', '수면', T0, 'a')]);
  const r = run(gas, dad, [toggle('o2', 'b1', '수면', T0 + 30000, 'b')]);
  assert.equal(r.results[0].rec.id, 'a'); assert.equal(r.results[0].rec.end, null);
  assert.equal(rows(gas).length, 1);
  const r2 = run(gas, dad, [toggle('o3', 'b1', '수면', T0 + 150000, 'c')]);
  assert.equal(r2.results[0].rec.end, T0 + 150000);
  assert.equal(rows(gas).length, 1);
});

test('Review 3: 같은 opId 두 번 → 같은 결과, 줄 수 그대로, 캐시 6시간', () => {
  const { g, gas } = setup();
  const a = run(gas, mom, [toggle('same', 'b1', '분유', T0, 'n1')]);
  g.setNow(T0 + 3600000);
  const b = run(gas, mom, [toggle('same', 'b1', '분유', T0 + 999, 'n2')]);
  assert.deepEqual(b.results[0], a.results[0]);
  assert.equal(rows(gas).length, 1);
  assert.equal(rows(gas)[0]['종료'], null);
});

test('opId 캐시가 사라져도 같은 newId/rec.id는 다시 쓰지 않음', () => {
  const { g, gas } = setup();
  run(gas, mom, [toggle('o1', 'b1', '분유', T0, 'n1')]);
  run(gas, mom, [{ opId: 'o2', t: 'add', rec: { id: 'u1', babyId: 'b1', item: '소변', start: T0 } }]);
  g.setNow(T0 + 7 * 3600000); // 캐시 만료
  const a = run(gas, mom, [toggle('o9', 'b1', '분유', T0, 'n1')]);
  const b = run(gas, mom, [{ opId: 'o8', t: 'add', rec: { id: 'u1', babyId: 'b1', item: '소변', start: T0 } }]);
  assert.equal(a.results[0].rec.id, 'n1'); assert.equal(a.results[0].rec.end, null);
  assert.equal(b.results[0].rec.id, 'u1');
  assert.equal(rows(gas).length, 2);
});

test('add: 서버가 by·created·updated·deleted를 정함', () => {
  const { gas } = setup();
  const r = run(gas, dad, [{ opId: 'o1', t: 'add', rec: { id: 'u1', babyId: 'b1', item: '체온', start: T0 - 1000, value: '36.8', memo: '1/2', by: '남', created: 1, deleted: true } }]);
  const rec = r.results[0].rec;
  assert.deepEqual([rec.by, rec.created, rec.updated, rec.deleted, rec.value, rec.memo, rec.end], ['아빠', T0, T0, false, '36.8', '1/2', null]);
});

test('update: 허용된 칸만 반영, 바뀐시각 갱신', () => {
  const { g, gas } = setup();
  run(gas, mom, [toggle('o1', 'b1', '분유', T0 - 600000, 'n1')]);
  g.setNow(T0 + 1000);
  const r = run(gas, mom, [{ opId: 'o2', t: 'update', id: 'n1', patch: { end: T0, ml: 120, memo: '잘 먹음', by: '해커', item: '수면', created: 5 } }]);
  const rec = r.results[0].rec;
  assert.deepEqual([rec.end, rec.ml, rec.memo, rec.by, rec.item, rec.created, rec.updated], [T0, 120, '잘 먹음', '엄마', '분유', T0, T0 + 1000]);
});

test('update: end<start는 bad_time이고 쓰지 않음, 없는 id는 not_found', () => {
  const { gas } = setup();
  run(gas, mom, [toggle('o1', 'b1', '분유', T0, 'n1')]);
  const r = run(gas, mom, [
    { opId: 'o2', t: 'update', id: 'n1', patch: { end: T0 - 1 } },
    { opId: 'o3', t: 'update', id: 'zzz', patch: { memo: 'x' } },
    { opId: 'o4', t: 'delete', id: 'zzz' },
    { opId: 'o5', t: 'restore', id: 'zzz' },
  ]);
  assert.deepEqual(r.results.map((x) => x.err), ['bad_time', 'not_found', 'not_found', 'not_found']);
  assert.equal(rows(gas)[0]['종료'], null);
});

test('delete/restore: 삭제됨 바꾸고 바뀐시각 갱신', () => {
  const { g, gas } = setup();
  run(gas, mom, [toggle('o1', 'b1', '분유', T0, 'n1')]);
  g.setNow(T0 + 10);
  const d = run(gas, mom, [{ opId: 'o2', t: 'delete', id: 'n1' }]).results[0].rec;
  assert.deepEqual([d.deleted, d.updated], [true, T0 + 10]);
  g.setNow(T0 + 20);
  const s = run(gas, mom, [{ opId: 'o3', t: 'restore', id: 'n1' }]).results[0].rec;
  assert.deepEqual([s.deleted, s.updated], [false, T0 + 20]);
});

test('삭제된 진행 중 기록은 toggle이 무시한다', () => {
  const { gas } = setup();
  run(gas, mom, [toggle('o1', 'b1', '수면', T0 - 600000, 'n1'), { opId: 'o2', t: 'delete', id: 'n1' }]);
  const r = run(gas, mom, [toggle('o3', 'b1', '수면', T0, 'n2')]);
  assert.equal(r.results[0].rec.id, 'n2');
});

test('pull: since 이후만(1분 겹침), since=0은 삭제 포함 전부, now·매핑', () => {
  const { g, gas } = setup();
  g.setNow(T0);
  run(gas, mom, [toggle('o1', 'b1', '분유', T0, 'old')]);
  g.setNow(T0 + 60000);
  run(gas, mom, [toggle('o2', 'b1', '수면', T0 + 60000, 'new'), { opId: 'o3', t: 'delete', id: 'old' }]);
  gas.upsert('아기', { id: 'b1', 이름: '하준', 성별: '남아', 태어난날: T0, 색: '#3366E6', 사진파일id: null, 순서: 1, 숨김: false });
  gas.upsert('가족', { id: 'f1', 로그인종류: 'kakao', 이름: '엄마', 권한: '관리자', 시리열쇠: 'SECRET', 참여시각: T0 });
  const all = plain(gas.pull(mom, 0));
  assert.equal(all.now, T0 + 60000);
  assert.deepEqual(all.records.map((r) => r.id).sort(), ['new', 'old']);
  assert.equal(all.records.find((r) => r.id === 'old').deleted, true);
  assert.deepEqual(all.babies[0], { id: 'b1', name: '하준', sex: '남아', birth: T0, color: '#3366E6', photoId: null, order: 1, hidden: false });
  assert.deepEqual(all.family[0], { id: 'f1', name: '엄마', kind: 'kakao', role: '관리자', joined: T0, removed: false, hasSiriKey: true });
  assert.ok(!JSON.stringify(all).includes('SECRET'));
  assert.deepEqual(all.settings, { recordName: '', nightStart: '19:00', nightEnd: '07:00', tz: 'Asia/Seoul', version: '1', buttons: null, address: '', autoSleep: false, sheetUrl: 'https://docs.google.com/spreadsheets/d/FAKE-SHEET-ID/edit', groups: [], reminders: [], reminderDone: {} });
  assert.equal(all.me.name, '엄마');
  const some = plain(gas.pull(mom, T0 + 60000 - 4000));
  assert.deepEqual(some.records.map((r) => r.id).sort(), ['new', 'old']);
  const none = plain(gas.pull(mom, T0 + 60000 + 60000));
  assert.deepEqual(none.records, []);
  const mid = plain(gas.pull(mom, T0 + 60000 + 1)); // old(T0)는 제외, 바뀐시각이 T0+60000인 것들만
  assert.equal(mid.records.length, 2);
});

test('applyOps: 잠금 안에서 처리하고 풀어 준다, 잠금 실패는 busy', () => {
  const { g, gas } = setup();
  run(gas, mom, [toggle('o1', 'b1', '분유', T0, 'n1'), toggle('o2', 'b2', '분유', T0, 'n2')]);
  assert.equal(g.lock.waits, 1); assert.equal(g.lock.releases, 1);
  g.lock.held = true; // 다른 곳이 잡고 있음 → 가짜가 throw
  const r = run(gas, mom, [toggle('o3', 'b3', '분유', T0, 'n3')]);
  assert.deepEqual(r, { ok: false, err: 'busy' });
  g.lock.held = false;
  assert.equal(rows(gas).length, 2);
});

test('upsert: 처음 서식 범위를 넘은 줄에도 글자 그대로(1/2, 000123, 19:00)', () => {
  const { g, gas } = setup();
  g.ss.getSheetByName('기록').formats.clear(); // 서식이 없는 새 줄 상황
  gas.upsert('기록', { id: '000123', 아기id: 'b1', 항목: '메모', 시작: T0, 값: '19:00', 메모: '1/2', 삭제됨: false });
  const r = plain(gas.readAll('기록'))[0];
  assert.deepEqual([r['id'], r['값'], r['메모']], ['000123', '19:00', '1/2']);
  gas.upsert('기록', { id: '000123', 값: '000456' });
  assert.equal(plain(gas.readAll('기록'))[0]['값'], '000456');
});

test('doPost: ops/pull 경로, JSON 응답, 잘못된 요청 코드', () => {
  const { g, gas } = setup();
  const { key } = setupAdmin(g, gas);
  const a = post(gas, { a: 'ops', k: key, ops: [toggle('o1', 'b1', '분유', T0, 'n1')] });
  assert.equal(a.out.getMimeType(), 'JSON');
  assert.equal(a.json.ok, true); assert.equal(a.json.results[0].rec.id, 'n1');
  const p = post(gas, { a: 'pull', k: key, since: 0 });
  assert.equal(p.json.ok, true); assert.equal(p.json.records.length, 1);
  assert.equal(p.json.me.name, '엄마'); assert.equal(p.json.me.role, '관리자');
  assert.equal(post(gas, { a: 'nope', k: key }).json.err, 'bad_action');
  assert.equal(post(gas, '{깨진').json.err, 'bad_request');
  assert.equal(post(gas, { a: 'pull', k: 'wrong', since: 0 }).json.ok, false);
});

test('doPost: 탭 준비는 실행당 한 번만 확인(없는 시트에서도 바로 동작)', () => {
  const g = makeGoogle({ now: () => T0, kakao: KAKAO });
  const gas = loadGas(g.globals); // ensureTabs를 부르지 않음
  const { key } = setupAdmin(g, gas);
  const p = post(gas, { a: 'pull', k: key, since: 0 });
  assert.equal(p.json.ok, true);
  assert.equal(g.ss.getSheets().length, 6);
  g.ss.sheets.pop(); // 시트 하나가 지워지면 다시 만든다
  assert.equal(post(gas, { a: 'pull', k: key, since: 0 }).json.ok, true);
  assert.equal(g.ss.getSheets().length, 6);
});

test('Fix1: 1000줄을 넘겨도 쓰기 가능하고 글자 그대로(1/2, 000123, 19:00)', () => {
  const { g, gas } = setup();
  const sh = g.ss.getSheetByName('기록');
  sh._set(1000, 1, 'filler');
  assert.throws(() => sh.getRange(1001, 1)); // 가짜도 진짜처럼 범위 밖은 오류
  gas.upsert('기록', { id: '000123', 아기id: 'b1', 항목: '메모', 시작: T0, 값: '19:00', 메모: '1/2', 삭제됨: false });
  const r = plain(gas.readAll('기록')).find((x) => x['id'] === '000123');
  assert.deepEqual([r['값'], r['메모']], ['19:00', '1/2']);
  assert.ok(sh.getMaxRows() >= 1001);
});

test('Fix2: 종료한 toggle을 캐시 없이 다시 보내도 새 시작이 생기지 않음', () => {
  const { g, gas } = setup();
  run(gas, mom, [toggle('o1', 'b1', '수면', T0 - 600000, 'n1')]);
  const first = run(gas, mom, [toggle('o2', 'b1', '수면', T0, 'n2')]);
  assert.equal(first.results[0].rec.end, T0);
  g.setNow(T0 + 7 * 3600000); // 캐시 만료 대신 다른 opId로 재전송 흉내
  const replay = run(gas, mom, [toggle('o2-retry', 'b1', '수면', T0, 'n2')]);
  assert.equal(replay.results[0].rec.id, 'n1');
  assert.equal(rows(gas).length, 1);
  assert.equal(rows(gas).filter((r) => r['종료'] === null).length, 0);
});

test('Fix3: 일괄 처리 도중 받아오기가 있어도 늦게 쓴 줄을 다음 받아오기가 가져옴', () => {
  const g = makeGoogle({ now: () => T0 });
  const cache = g.globals.CacheService.getScriptCache();
  const origGet = cache.get.bind(cache);
  let gas; let mid = null; let calls = 0;
  cache.get = (k) => {
    if (++calls === 2) { g.setNow(T0 + 10000); mid = plain(gas.pull(mom, 0)); } // 두 번째 op 직전에 시간이 흐르고 받아오기
    return origGet(k);
  };
  gas = loadGas(g.globals);
  gas.ensureTabs();
  run(gas, mom, [toggle('a', 'b1', '분유', T0, 'n1'), toggle('b', 'b2', '분유', T0, 'n2')]);
  assert.equal(mid.now, T0 + 10000);
  const next = plain(gas.pull(mom, mid.now));
  assert.ok(next.records.some((r) => r.id === 'n2'));
});

test('toggle: 진행 중 기록 시작보다 이르거나 같은 시각은 그대로 돌려줌(by 무관)', () => {
  const { gas } = setup();
  run(gas, mom, [toggle('o1', 'b1', '수면', T0, 'n1')]);
  for (const [i, at] of [T0 - 1000, T0].entries()) {
    const r = run(gas, mom, [toggle('p' + i, 'b1', '수면', at, 'm' + i)]);
    assert.equal(r.results[0].ok, true);
    assert.equal(r.results[0].rec.id, 'n1'); assert.equal(r.results[0].rec.end, null);
    assert.deepEqual(r.results[0].ended, []);
  }
  assert.equal(rows(gas).length, 1);
});

test('add: 이미 진행 중인 같은 항목이 있으면 하나 더 만들지 않고 그 기록을 돌려줌', () => {
  const { gas } = setup();
  run(gas, mom, [toggle('o1', 'b1', '수면', T0, 'n1')]);
  const add = (opId, id, babyId, end) => run(gas, mom, [{ opId, t: 'add', rec: { id, babyId, item: '수면', start: T0 + 60000, end } }]).results[0];
  const r = add('o2', 'n2', 'b1', null);
  assert.equal(r.ok, true); assert.equal(r.rec.id, 'n1');
  assert.equal(rows(gas).length, 1);
  assert.equal(add('o3', 'n3', 'b2', null).rec.id, 'n3', '다른 아기는 따로');
  assert.equal(add('o4', 'n4', 'b1', T0 + 120000).rec.id, 'n4', '끝난 기록은 그대로 더함');
});
