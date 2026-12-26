import { test } from 'node:test';
import assert from 'node:assert/strict';
import { makeGoogle } from './fake-google.mjs';
import { loadGas } from './load.mjs';
import { KAKAO, post, setupAdmin } from './helpers.mjs';

const T0 = Date.UTC(2026, 11, 20, 3, 0, 0);
const MIN = 60000;
const plain = (v) => JSON.parse(JSON.stringify(v));
const BABY = { sex: '남아', birth: Date.UTC(2026, 10, 1, 15), color: '#3366E6' };

function setup() {
  const g = makeGoogle({ now: () => T0, kakao: KAKAO });
  const gas = loadGas(g.globals);
  const admin = setupAdmin(g, gas);
  const baby = (name, extra = {}) => post(gas, { a: 'baby.save', k: admin.key, baby: { ...BABY, name, ...extra } }).json.baby;
  const hajun = baby('하준');
  const sia = baby('서아', { sex: '여아' });
  const siriKey = post(gas, { a: 'siri.key', k: admin.key }).json.siriKey;
  const say = (text, key = siriKey) => {
    const out = gas.doPost({ postData: { contents: JSON.stringify({ siri: key, say: text }) } });
    return { text: out.getContent(), mime: out.getMimeType() };
  };
  const recs = () => plain(gas.readAll('기록'));
  return { g, gas, admin, hajun, sia, siriKey, say, recs, baby };
}

test('parseSay: 띄어쓰기 무시, 앞뒤 공백, 모르는 이름·항목은 null', () => {
  const { gas, hajun, sia } = setup();
  const babies = [hajun, sia];
  const p = (t) => plain(gas.parseSay(t, babies));
  assert.deepEqual([p('하준대변').baby.id, p('하준대변').item], [hajun.id, '대변']);
  assert.equal(p(' 하준 대변 ').item, '대변');
  assert.equal(p('하 준 수 면').baby.id, hajun.id);
  assert.equal(p('서아 모유').baby.id, sia.id);
  for (const t of ['민준 대변', '하준 목욕', '하준', '', '대변', '하준 대변 두번']) assert.equal(gas.parseSay(t, babies), null, t);
});

test('parseSay: 숨긴 아기 제외, 이름이 서로 앞부분이면 긴 이름 우선', () => {
  const { gas, hajun } = setup();
  const hidden = { ...hajun, hidden: true };
  assert.equal(gas.parseSay('하준 대변', [hidden]), null);
  const a = { id: 'b1', name: '하', hidden: false };
  const b = { id: 'b2', name: '하준', hidden: false };
  assert.equal(gas.parseSay('하준 대변', [a, b]).baby.id, 'b2');
  assert.equal(gas.parseSay('하수면', [a, b]).baby.id, 'b1');
});

test('시리: 일반 글자로 대답한다(JSON 아님)', () => {
  const { say } = setup();
  const r = say('하준 대변');
  assert.equal(r.text, '하준 대변, 소변 저장');
  assert.notEqual(r.mime, 'JSON');
});

test('시리: 소변·대변은 한 번 기록, 기록한사람은 이름(시리), 바뀐시각 찍힘', () => {
  const { say, recs, admin, gas } = setup();
  assert.equal(say(' 하준 소변 ').text, '하준 소변 저장');
  assert.equal(say('하준대변').text, '하준 대변 저장', '방금 적은 소변이 있으면 대변만');
  const r = recs();
  assert.equal(r.length, 2);
  assert.deepEqual(r.map((x) => x['기록한사람']), ['엄마(시리)', '엄마(시리)']);
  assert.equal(r[0]['시작'], T0); assert.equal(r[0]['종료'], T0); assert.equal(r[0]['바뀐시각'], T0);
  const pull = post(gas, { a: 'pull', k: admin.key, since: T0 - 1000 }).json;
  assert.equal(pull.records.length, 2);
});

test('시리: 대변에는 소변도 같은 시각에, 소변을 또 말해도 하나, "삭제해 줘"는 둘 다', () => {
  const { say, recs } = setup();
  const live = () => recs().filter((r) => !r['삭제됨']).map((r) => [r['항목'], r['시작']]);
  assert.equal(say('하준 대변').text, '하준 대변, 소변 저장');
  assert.deepEqual(live(), [['대변', T0], ['소변', T0]]);
  assert.equal(say('하준 소변').text, '하준 소변 이미 저장됨');
  assert.equal(live().length, 2);
  assert.equal(say('서아 소변').text, '서아 소변 저장', '다른 아기는 따로');
  assert.equal(say('하준 삭제해 줘').text, '하준 대변 취소');
  assert.deepEqual(live(), [['소변', T0]]);
});

test('시리: 수면 시작 → 종료(걸린 시간), 모유와 자동 종료', () => {
  const { g, say, recs } = setup();
  assert.equal(say('하준 수면').text, '하준 수면 시작');
  g.setNow(T0 + 80 * MIN);
  assert.equal(say('하준 수면').text, '하준 수면 종료, 1시간 20분');
  assert.equal(recs()[0]['종료'], T0 + 80 * MIN);
  g.setNow(T0 + 100 * MIN);
  assert.equal(say('서아 수면').text, '서아 수면 시작');
  g.setNow(T0 + 110 * MIN);
  assert.equal(say('서아 모유').text, '서아 모유 시작');
  const sleep = recs().find((r) => r['아기id'] && r['항목'] === '수면' && r['종료'] !== null && r['시작'] === T0 + 100 * MIN);
  assert.equal(sleep['종료'], T0 + 110 * MIN);
  g.setNow(T0 + 125 * MIN);
  assert.equal(say('서아 모유').text, '서아 모유 종료, 15분');
});

test('시리: 다른 사람이 2분 안에 이미 시작한 수면은 그대로 두고 시작으로 대답', () => {
  const { gas, say, recs, hajun } = setup();
  gas.upsert('기록', { id: 'p1', 아기id: hajun.id, 항목: '수면', 시작: T0 - 30000, 종료: null, 기록한사람: '아빠', 만든시각: T0, 바뀐시각: T0, 삭제됨: false });
  assert.equal(say('하준 수면').text, '하준 수면 시작');
  assert.equal(recs().length, 1);
  assert.equal(recs()[0]['종료'], null);
});

test('시리로 2분 안에 시작한 내 수면은 앱에서 바로 끝낼 수 있다(남의 것만 2분 보호)', () => {
  const { g, gas, say, recs, hajun, admin } = setup();
  assert.equal(say('하준 수면').text, '하준 수면 시작');
  g.setNow(T0 + 30000);
  const r = post(gas, { a: 'ops', k: admin.key, ops: [{ opId: 'o1', t: 'toggle', babyId: hajun.id, item: '수면', at: T0 + 30000, newId: 'n1' }] }).json;
  assert.equal(r.results[0].ok, true);
  assert.equal(recs().length, 1);
  assert.equal(recs()[0]['종료'], T0 + 30000);
  // 반대로 앱에서 시작한 내 수면도 시리로 2분 안에 끝낼 수 있다
  g.setNow(T0 + 60000);
  post(gas, { a: 'ops', k: admin.key, ops: [{ opId: 'o2', t: 'toggle', babyId: hajun.id, item: '수면', at: T0 + 60000, newId: 'n2' }] });
  g.setNow(T0 + 90000);
  assert.equal(say('하준 수면').text, '하준 수면 종료, 1분');
  assert.equal(recs().find((x) => x.id === 'n2')['종료'], T0 + 90000);
});

test('시리: 분유는 지난번 양으로 저장, 지난 양이 없으면 기록 안 함', () => {
  const { g, gas, say, recs, hajun } = setup();
  assert.equal(say('하준 분유').text, '양도 함께 말하기');
  assert.equal(recs().length, 0);
  gas.upsert('기록', { id: 'm1', 아기id: hajun.id, 항목: '분유', 시작: T0 - 5 * 3600e3, 종료: T0 - 5 * 3600e3 + 10 * MIN, 양ml: 100, 만든시각: T0, 바뀐시각: T0, 삭제됨: false });
  gas.upsert('기록', { id: 'm2', 아기id: hajun.id, 항목: '분유', 시작: T0 - 2 * 3600e3, 종료: T0 - 2 * 3600e3 + 10 * MIN, 양ml: 120, 만든시각: T0, 바뀐시각: T0, 삭제됨: false });
  gas.upsert('기록', { id: 'm4', 아기id: hajun.id, 항목: '분유', 시작: T0 - 1800e3, 종료: T0 - 1700e3, 양ml: 200, 만든시각: T0, 바뀐시각: T0, 삭제됨: true });
  g.setNow(T0);
  assert.equal(say('하준 분유').text, '하준 분유 120ml 저장');
  const added = recs().filter((r) => !['m1', 'm2', 'm4'].includes(r.id));
  assert.equal(added.length, 1);
  assert.deepEqual([added[0]['시작'], added[0]['종료'], added[0]['양ml'], added[0]['기록한사람']], [T0 - 10 * MIN, T0, 120, '엄마(시리)']); // 지난번(10분)만큼 앞에서 시작
});

test('시리: 이름·항목 모르면 대답만, 기록 없음', () => {
  const { say, recs } = setup();
  assert.equal(say('민준 대변').text, '이름이나 항목 확인 필요');
  assert.equal(say('하준 목욕').text, '이름이나 항목 확인 필요');
  assert.equal(recs().length, 0);
});

test('시리: 열쇠 문제 — 모름·빈 값·내보냄은 열쇠 확인 필요', () => {
  const s = setup();
  assert.equal(s.say('하준 대변', 'nope').text, '열쇠 확인 필요');
  assert.equal(s.say('하준 대변', '').text, '열쇠 확인 필요');
  const mom = post(s.gas, { a: 'pull', k: s.admin.key, since: 0 }).json.me;
  const inv = post(s.gas, { a: 'invite.create', k: s.admin.key, role: '기록' }).json.code;
  const dadKey = post(s.gas, { a: 'login', code: 'code-dad', redirect: 'x', invite: inv }).json.k;
  const dadSiri = post(s.gas, { a: 'siri.key', k: dadKey }).json.siriKey;
  assert.equal(s.say('하준 소변', dadSiri).text, '하준 소변 저장');
  assert.equal(s.recs()[0]['기록한사람'], '아빠(시리)');
  post(s.gas, { a: 'family.update', k: s.admin.key, id: 'kakao:1002', removed: true });
  assert.equal(s.say('하준 소변', dadSiri).text, '열쇠 확인 필요');
  assert.equal(s.recs().length, 1);
  assert.ok(mom);
});

test('시리: 보기 권한은 권한 확인 필요(기록 안 함)', () => {
  const s = setup();
  const inv = post(s.gas, { a: 'invite.create', k: s.admin.key, role: '기록' }).json.code;
  const gmaKey = post(s.gas, { a: 'login', code: 'code-gma', redirect: 'x', invite: inv }).json.k;
  const gmaSiri = post(s.gas, { a: 'siri.key', k: gmaKey }).json.siriKey;
  post(s.gas, { a: 'family.update', k: s.admin.key, id: 'kakao:1003', role: '보기' });
  assert.equal(s.say('하준 소변', gmaSiri).text, '권한 확인 필요');
  assert.equal(s.recs().length, 0);
});

test('시리: 잠금이 바쁘면 저장 실패', () => {
  const s = setup();
  s.g.lock.held = true; // 다른 요청이 잠금을 쥐고 있음
  assert.equal(s.say('하준 대변').text, '저장 실패');
  s.g.lock.held = false;
  assert.equal(s.recs().length, 0);
});

test('durText_: 시간/분 문구', () => {
  const { gas } = setup();
  assert.deepEqual([40, 60, 96, 0.2].map((m) => gas.durText_(m)), ['40분', '1시간', '1시간 36분', '1분']);
});

// 설정에서 더한 버튼(설계 14.6): 시간 버튼은 "하준 터미타임 시작/종료"(또는 이름만 = 번갈아), 한 번 버튼은 바로 기록. 숫자·숨김·모르는 말은 거절.
const BASE8 = [['분유', 'bottle', 'time'], ['모유', 'breast', 'time'], ['수면', 'moon', 'time'], ['소변', 'drop', 'once'], ['대변', 'poo', 'once'], ['체온', 'temp', 'value'], ['체중', 'scale', 'value'], ['특이사항', 'note', 'memo']]
  .map(([n, icon, kind]) => ({ id: n, name: n, icon, kind, on: true, base: true }));
function withCustom() {
  const s = setup();
  const r = post(s.gas, { a: 'settings.save', k: s.admin.key, settings: { buttons: [...BASE8,
    { id: 'c1', name: '터미타임', icon: 'blocks', kind: 'time', on: true },
    { id: 'c2', name: '목욕', icon: 'bath', kind: 'once', on: true },
    { id: 'c3', name: '이유식', icon: 'bowl', kind: 'value', unit: 'g', step: 10, on: true },
    { id: 'c4', name: '책', icon: 'book', kind: 'once', on: false }] } }).json;
  assert.equal(r.ok, true, JSON.stringify(r));
  return s;
}

test('시리 새 버튼: 하준 터미타임 시작 → 종료(걸린 시간), 띄어쓰기 없어도 됨, 기록 항목은 버튼 이름', () => {
  const { g, say, recs } = withCustom();
  assert.equal(say('하준 터미타임 시작').text, '하준 터미타임 시작');
  assert.equal(say('하준 터미타임 시작').text, '하준 터미타임 이미 진행 중', '두 번 시작해도 하나');
  g.setNow(T0 + 20 * MIN);
  assert.equal(say('하준터미타임종료').text, '하준 터미타임 종료, 20분');
  assert.equal(say('하준 터미타임 종료').text, '하준 터미타임 진행 중 아님');
  const r = recs();
  assert.equal(r.length, 1);
  assert.deepEqual([r[0]['항목'], r[0]['시작'], r[0]['종료'], r[0]['기록한사람']], ['터미타임', T0, T0 + 20 * MIN, '엄마(시리)']);
  g.setNow(T0 + 30 * MIN);
  assert.equal(say('서아 터미타임').text, '서아 터미타임 시작', '이름만 말하면 번갈아');
});

test('시리 새 버튼: 한 번 버튼은 바로 기록, 숫자·숨긴 버튼·모르는 말은 거절', () => {
  const { say, recs } = withCustom();
  assert.equal(say('하준 목욕').text, '하준 목욕 저장');
  assert.equal(recs()[0]['항목'], '목욕');
  for (const t of ['하준 이유식', '하준 책', '하준 수영', '하준 목욕 시작', '하준 소변 시작']) assert.equal(say(t).text, '이름이나 항목 확인 필요', t);
  assert.equal(recs().length, 1);
});

test('parseSay: 말로 받아 적은 마침표는 무시, 세 글자 이름은 성 빼고도 됨', async () => {
  const { parseSay } = loadGas(makeGoogle({ now: () => T0, kakao: KAKAO }).globals);
  const babies = [{ id: 'b1', name: '김시영' }, { id: 'b2', name: '김지안' }];
  assert.equal(parseSay('시영 분유.', babies, []).baby.id, 'b1');
  assert.equal(parseSay('김지안 대변', babies, []).baby.id, 'b2');
  assert.equal(parseSay('지안, 수면!', babies, []).item, '수면');
  assert.equal(parseSay('도 분유', babies, []), null);
});

test('시리 + 수유 뒤 수면: 켜져 있으면 분유·모유 끝에 자던 수면을 끝내고 새 수면, 꺼져 있으면 그대로', () => {
  const run = (on) => {
    const x = setup();
    const { gas, admin, hajun, sia, say, recs } = x;
    gas.upsert('기록', { id: 'm1', 아기id: hajun.id, 항목: '분유', 시작: T0 - 5 * 3600e3, 종료: T0 - 5 * 3600e3, 양ml: 100, 만든시각: T0, 바뀐시각: T0, 삭제됨: false });
    gas.upsert('기록', { id: 'z1', 아기id: hajun.id, 항목: '수면', 시작: T0 - 3600e3, 종료: null, 만든시각: T0, 바뀐시각: T0, 삭제됨: false });
    gas.upsert('기록', { id: 'b1', 아기id: sia.id, 항목: '모유', 시작: T0 - 20 * MIN, 종료: null, 만든시각: T0, 바뀐시각: T0, 삭제됨: false });
    if (on) assert.equal(post(gas, { a: 'settings.save', k: admin.key, settings: { autoSleep: true } }).json.ok, true);
    const text = [say('하준 분유').text, say('서아 모유').text];
    const sleep = (id) => recs().filter((r) => r['항목'] === '수면' && r['아기id'] === id).map((r) => [r['시작'] - T0, r['종료'] ? r['종료'] - T0 : null]);
    return { text, a: sleep(hajun.id), b: sleep(sia.id) };
  };
  const off = run(false);
  assert.deepEqual(off.text, ['하준 분유 100ml 저장', '서아 모유 종료, 20분']);
  assert.deepEqual([off.a, off.b], [[[-3600e3, null]], []]);
  const on = run(true);
  assert.deepEqual(on.text, ['하준 분유 100ml 저장, 수면 시작', '서아 모유 종료, 20분, 수면 시작']);
  assert.deepEqual([on.a, on.b], [[[-3600e3, 0], [0, null]], [[0, null]]]);
});

test('시리 주소(doGet): 열쇠·말이 주소에 있으면 기록하고 글자로 대답, 말이 비면 기록 안 함, 바로 다시 온 같은 요청은 한 번만', () => {
  const { gas, siriKey, recs } = setup();
  const get = (parameter) => gas.doGet({ parameter }).getContent();
  assert.equal(get({ siri: siriKey, say: '하준 소변' }), '하준 소변 저장');
  assert.equal(get({ siri: siriKey, say: '하준 소변' }), '하준 소변 저장');
  assert.equal(recs().length, 1);
  assert.equal(get({ siri: siriKey, say: encodeURIComponent('서아 수면') }), '서아 수면 시작'); // 두 번 바뀌어 온 글자
  assert.equal(get({ siri: siriKey, say: ' ' }), '못 들음');
  assert.equal(get({ siri: siriKey }), '못 들음');
  assert.equal(get({ siri: 'x'.repeat(32), say: '하준 소변' }), '열쇠 확인 필요');
  assert.equal(recs().length, 2);
  assert.match(gas.doGet({ parameter: {} }).getContent(), /토닥 연결 완료/);
  assert.match(gas.doGet().getContent(), /토닥 연결 완료/);
});

test('시리: 분유 양을 말하면 그 양으로(숫자·한글·단위), 이상한 양은 기록 안 함', () => {
  const { gas, say, recs, hajun, sia } = setup();
  const ml = (t) => { const h = gas.parseSay(t, [hajun, sia]); return h && h.item === '분유' ? h.ml : 'X'; };
  for (const [t, n] of [['하준 분유 70', 70], ['하준 분유 70ml', 70], ['하준 분유 70 ML.', 70], ['하준 분유 70cc', 70], ['하준 분유 70미리', 70], ['하준 분유 120 밀리리터', 120],
    ['하준 분유 칠십', 70], ['하준 분유 십', 10], ['하준 분유 칠십오 밀리', 75], ['하준 분유 백', 100], ['하준 분유 백이십', 120], ['하준 분유 백오', 105], ['하준 분유 이백삼십 미리', 230],
    ['하준 70 분유', 70], ['하준 백이십 미리 분유', 120], ['하준 분유', null], ['하준 분유 0', 0], ['하준 분유 301', 0], ['하준 분유 구백', 0],
    ['하준 분유 두번', 'X'], ['하준 분유 미리', 'X'], ['하준 소변 70', 'X']]) assert.equal(ml(t), n, t);
  assert.equal(say('하준 분유 70').text, '하준 분유 70ml 저장');
  assert.equal(say('하준 분유').text, '하준 분유 70ml 저장'); // 다음번은 지난 양
  assert.equal(say('서아 분유 백이십').text, '서아 분유 120ml 저장');
  assert.deepEqual(recs().map((r) => r['양ml']), [70, 70, 120]);
  for (const t of ['하준 분유 700', '하준 분유 7.5', '하준 분유 1,2']) assert.equal(say(t).text, '양 확인 필요', t);
  assert.equal(recs().length, 3);
});

test('시리: 앱에서 시작해 둔 분유가 있으면 새로 적지 않고 그 기록을 말한 양으로 끝냄', () => {
  const { gas, say, recs, hajun, sia } = setup();
  const open = (id, b) => gas.upsert('기록', { id, 아기id: b.id, 항목: '분유', 시작: T0 - 15 * MIN, 종료: null, 만든시각: T0, 바뀐시각: 1, 삭제됨: false });
  open('o1', hajun); open('o2', sia);
  assert.equal(say('하준 분유 80').text, '하준 분유 80ml 저장');
  assert.equal(recs().length, 2);
  const [a, b] = ['o1', 'o2'].map((id) => recs().find((r) => r.id === id));
  assert.deepEqual([a['시작'], a['종료'], a['양ml'], a['바뀐시각']], [T0 - 15 * MIN, T0, 80, T0]);
  assert.equal(b['종료'] || null, null); // 다른 아기 것은 그대로
});

test('시리 지우기: 여러 말투를 알아듣고, 모르는 이름·항목은 지우지 않음', () => {
  const { gas, hajun, sia } = setup();
  const babies = [hajun, sia, { id: 'k', name: '김시영' }], buttons = [{ id: 'c1', name: '이유식', kind: 'once', on: true }];
  const u = (t) => { const w = gas.siriUndoSay_(t, babies, buttons); return w && (w.bad ? 'X' : [w.baby ? w.baby.name : null, w.item]); };
  for (const t of ['삭제', '삭제해 줘', '취소해줘', '방금 거 삭제해줘', '방금 기록 취소해 주세요', '지워 줘.', '마지막 거 지워줘', '되돌려 줘', '방금 한 거 취소']) assert.deepEqual(u(t), [null, null], t);
  for (const t of ['시영 분유 삭제해 줘', '김시영 분유 취소', '시영이 분유 지워줘', '시영이 방금 분유 지워줘', '시영 분유 70 삭제', '시영 분유 기록을 지워 줘', '방금 시영 분유 삭제']) assert.deepEqual(u(t), ['김시영', '분유'], t);
  assert.deepEqual(u('시영 이유식 삭제'), ['김시영', '이유식']);
  assert.deepEqual(u('서아 취소'), ['서아', null]);
  assert.deepEqual(u('서아 거 지워줘'), ['서아', null]);
  assert.deepEqual(u('소변 삭제해줘'), [null, '소변']);
  for (const t of ['민준 소변 삭제', '하준 목욕 삭제', '전부 삭제해줘']) assert.equal(u(t), 'X', t);
  for (const t of ['하준 소변', '하준', '분유 70']) assert.equal(u(t), null, t);
});

test('시리 지우기: 말하기 전으로 — 새 기록은 삭제, 끝낸 수유는 다시 진행 중, 끊긴 수면은 이어짐, 앱에서 바뀐 것·한 시간 지난 것은 그대로', () => {
  const { g, gas, admin, hajun, sia, say, recs } = setup();
  let t = T0; const go = (min) => { t += min * MIN; g.setNow(t); };
  assert.equal(post(gas, { a: 'settings.save', k: admin.key, settings: { autoSleep: true } }).json.ok, true);
  const op = (o) => assert.equal(post(gas, { a: 'ops', k: admin.key, ops: [{ opId: 'o' + Math.random(), ...o }] }).json.results[0].ok, true);
  const live = () => recs().filter((r) => !r['삭제됨']).map((r) => [r['아기id'] === hajun.id ? '하준' : '서아', r['항목'], r['시작'] - T0, r['종료'] ? r['종료'] - T0 : null, r['양ml'] || null]);
  assert.equal(say('삭제해 줘').text, '지울 시리 기록 없음');
  // 앱에서 진행 중인 분유를 시리가 끝냄 → 무르면 분유가 다시 진행 중, 수면은 없음
  op({ t: 'toggle', babyId: hajun.id, item: '분유', at: T0, newId: 'f1' });
  go(9);
  const before = live();
  assert.equal(say('하준 분유 70').text, '하준 분유 70ml 저장, 수면 시작');
  assert.equal(live().length, 2);
  go(1);
  assert.equal(say('삭제해 줘').text, '하준 분유 취소, 분유 다시 진행 중');
  assert.deepEqual(live(), before);
  const p = post(gas, { a: 'pull', k: admin.key, since: t - 1 }).json.records; // 다른 휴대폰도 바뀐 것을 받음
  assert.deepEqual(p.map((r) => r.deleted).sort(), [false, true]);
  assert.equal(say('삭제해 줘').text, '지울 시리 기록 없음');
  // 자는 중에 분유 → 그 아기 것만 골라 무르면 잠이 이어짐, 서아 소변은 그대로
  assert.equal(say('하준 분유 80').text, '하준 분유 80ml 저장, 수면 시작');
  go(30);
  const asleep = live();
  assert.equal(say('하준 분유 60').text, '하준 분유 60ml 저장, 수면 시작');
  go(1); say('서아 소변');
  assert.equal(say('하준 분유 삭제해 줘').text, '하준 분유 취소, 수면 다시 진행 중');
  assert.deepEqual(live().filter((r) => r[0] === '하준'), asleep);
  // 이어서 한 번 더: 그 앞의 하준 분유도 무를 수 있음(시리가 다시 고친 기록이라도)
  assert.equal(say('하준 취소').text, '하준 분유 취소, 분유 다시 진행 중');
  assert.deepEqual(live(), [...before, ['서아', '소변', 40 * MIN + MIN, 40 * MIN + MIN, null]]);
  // 앱에서 고친 기록은 안 건드림
  go(1); say('서아 대변');
  const poo = recs().find((r) => r['항목'] === '대변');
  go(1); op({ t: 'update', id: poo.id, patch: { poo: '소/노랑/보통' } });
  assert.equal(say('서아 대변 삭제').text, '서아 대변, 앱에서 바뀐 기록. 앱에서 지우기');
  assert.equal(recs().find((r) => r.id === poo.id)['삭제됨'], false);
  // 시리로 끝낸 뒤 앱에서 새 수유를 시작했으면 되살리지 않음
  assert.equal(say('하준 분유 50').text, '하준 분유 50ml 저장, 수면 시작');
  go(1); op({ t: 'toggle', babyId: hajun.id, item: '모유', at: t, newId: 'm9' });
  assert.match(say('하준 분유 삭제').text, /앱에서 바뀐 기록/);
  // 한 시간이 지나면 안 됨
  say('서아 소변'); go(61);
  assert.equal(say('서아 소변 삭제').text, '지울 시리 기록 없음');
  // 이름을 잘못 들으면 아무것도 안 지움
  const n = live().length; say('서아 소변');
  assert.equal(say('민준 소변 삭제').text, '이름이나 항목 확인 필요');
  assert.equal(live().length, n + 1);
});

test('시리로만 적은 분유: 지난번 걸린 만큼 앞에서 시작, 그 사이 끝난 수유 뒤부터, 자던 수면은 수유 시작에 끝남', () => {
  const { g, gas, admin, hajun, sia, say, recs } = setup();
  g.setNow(T0);
  assert.equal(post(gas, { a: 'settings.save', k: admin.key, settings: { autoSleep: true } }).json.ok, true);
  const put = (id, b, item, a, e, ml = null) => gas.upsert('기록', { id, 아기id: b.id, 항목: item, 시작: T0 + a * MIN, 종료: e === null ? null : T0 + e * MIN, 양ml: ml, 만든시각: T0, 바뀐시각: 1, 삭제됨: false });
  put('f1', hajun, '분유', -200, -175, 80); put('z1', hajun, '수면', -175, null);
  put('f2', sia, '분유', -200, -180, 80); put('m2', sia, '모유', -30, -12);
  const all = (b) => recs().filter((r) => r['아기id'] === b.id && !r['삭제됨']).map((r) => [r['항목'], (r['시작'] - T0) / MIN, r['종료'] ? (r['종료'] - T0) / MIN : r['종료'] === T0 ? 0 : null]);
  say('하준 분유 70');
  assert.deepEqual(all(hajun), [['분유', -200, -175], ['수면', -175, -25], ['분유', -25, 0], ['수면', 0, null]]);
  assert.equal(say('삭제해 줘').text, '하준 분유 취소, 수면 다시 진행 중');
  assert.deepEqual(all(hajun), [['분유', -200, -175], ['수면', -175, null]]);
  say('서아 분유 60');
  assert.deepEqual(all(sia).slice(2), [['분유', -12, 0], ['수면', 0, null]]);
});

test('시리: 분유 진행 중에 모유·수면은 양부터 묻고, 모유 진행 중에 분유는 모유를 끝냄', () => {
  const { gas, g, hajun, say, recs } = setup();
  g.setNow(T0);
  gas.upsert('기록', { id: 'f1', 아기id: hajun.id, 항목: '분유', 시작: T0 - 9 * MIN, 종료: null, 만든시각: T0, 바뀐시각: 1, 삭제됨: false });
  for (const i of ['모유', '수면']) assert.equal(say('하준 ' + i).text, '하준 분유 진행 중. 분유 양 먼저 말하기');
  assert.equal(recs().length, 1);
  say('하준 분유 60'); g.setNow(T0 + MIN); say('하준 모유'); g.setNow(T0 + 9 * MIN);
  assert.equal(say('하준 분유 20').text, '하준 분유 20ml 저장');
  assert.equal(recs().filter((r) => !r['종료']).length, 0);
});
