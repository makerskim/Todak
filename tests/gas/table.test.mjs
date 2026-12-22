import { test } from 'node:test';
import assert from 'node:assert/strict';
import { makeGoogle } from './fake-google.mjs';
import { loadGas } from './load.mjs';

const setup = () => {
  const g = makeGoogle({ now: () => Date.UTC(2026, 11, 20, 3, 0, 0) });
  return { g, gas: loadGas(g.globals) };
};
const plain = (v) => JSON.parse(JSON.stringify(v)); // vm 안에서 만든 객체/배열은 프로토타입이 달라 JSON으로 맞춘다
const TAB_NAMES = ['기록', '아기', '가족', '기기', '초대', '설정'];

test('ensureTabs: 두 번 불러도 탭 6개, 첫 줄은 칸 이름, 첫 줄 고정, 시간대 Seoul', () => {
  const { g, gas } = setup();
  gas.ensureTabs(); gas.ensureTabs();
  assert.deepEqual(g.ss.getSheets().map((s) => s.getName()), TAB_NAMES);
  assert.deepEqual(plain(gas.TABS['기록']), ['id', '아기id', '항목', '시작', '종료', '양ml', '대변상태', '값', '메모', '기록한사람', '만든시각', '바뀐시각', '삭제됨']);
  for (const t of TAB_NAMES) {
    const sh = g.ss.getSheetByName(t);
    const n = gas.TABS[t].length;
    assert.deepEqual(plain(sh.getRange(1, 1, 1, n).getValues()[0]), plain(gas.TABS[t]));
    assert.equal(sh.getFrozenRows(), 1);
  }
  assert.equal(g.ss.getSpreadsheetTimeZone(), 'Asia/Seoul');
});

test('ensureTabs: 설정 기본값은 없을 때만 넣고, 시각 모양 글자도 그대로', () => {
  const { gas } = setup();
  gas.ensureTabs();
  const get = () => Object.fromEntries(plain(gas.readAll('설정')).map((r) => [r['이름'], r['값']]));
  assert.deepEqual(get(), { 기록이름: '', 밤잠시작: '19:00', 밤잠끝: '07:00', 시간대: 'Asia/Seoul', 버전: '1' });
  gas.upsert('설정', { 이름: '기록이름', 값: '우리 아기' }, '이름');
  gas.ensureTabs();
  assert.equal(get()['기록이름'], '우리 아기');
  assert.equal(gas.readAll('설정').length, 5);
});

test('upsert: 같은 id 두 번이면 줄 1개, 값은 나중 것', () => {
  const { g, gas } = setup();
  gas.ensureTabs();
  gas.upsert('아기', { id: 'b1', 이름: '하준', 성별: '남아', 태어난날: 1, 색: 'blue', 순서: 1, 숨김: false });
  const back = gas.upsert('아기', { id: 'b1', 이름: '하윤', 성별: '여아', 태어난날: 2, 색: 'red', 순서: 1, 숨김: false });
  assert.equal(g.ss.getSheetByName('아기').getLastRow(), 2);
  assert.equal(back['이름'], '하윤');
  assert.deepEqual(plain(gas.readAll('아기').map((r) => r['이름'])), ['하윤']);
});

test('upsert: 안 준 칸은 그대로 두고 null은 비움, 새 줄이면 빈칸', () => {
  const { gas } = setup();
  gas.ensureTabs();
  gas.upsert('기록', { id: 'r1', 아기id: 'b1', 항목: '분유', 시작: 1000, 양ml: 120, 메모: '잘 먹음' });
  gas.upsert('기록', { id: 'r1', 종료: 2000, 양ml: null });
  const r = plain(gas.readAll('기록'))[0];
  assert.equal(r['메모'], '잘 먹음'); assert.equal(r['종료'], 2000); assert.equal(r['양ml'], '');
});

test('날짜 칸: 시트에는 Date, 읽으면 밀리초 그대로, 빈칸은 null', () => {
  const { g, gas } = setup();
  gas.ensureTabs();
  const ms = Date.UTC(2026, 10, 2, 5, 30, 15, 123);
  gas.upsert('기록', { id: 'r1', 아기id: 'b1', 항목: '수면', 시작: ms, 만든시각: ms + 1, 바뀐시각: ms + 2, 삭제됨: false });
  const cell = g.ss.getSheetByName('기록').getRange(2, 4).getValues()[0][0];
  assert.equal(Object.prototype.toString.call(cell), '[object Date]');
  assert.equal(cell.getTime(), ms);
  const r = gas.readAll('기록')[0];
  assert.equal(r['시작'], ms); assert.equal(r['만든시각'], ms + 1); assert.equal(r['바뀐시각'], ms + 2);
  assert.equal(r['종료'], null);
  assert.equal(r['삭제됨'], false);
  const t = gas.upsert('아기', { id: 'b1', 이름: '하준', 태어난날: ms });
  assert.equal(t['태어난날'], ms);
});

test('날짜 칸: 초대 만료·기기 만든시각·가족 참여시각도 밀리초 왕복', () => {
  const { gas } = setup();
  gas.ensureTabs();
  gas.upsert('초대', { 코드: 'abc', 권한: '기록', 만료: 5000 }, '코드');
  gas.upsert('가족', { id: 'f1', 이름: '엄마', 권한: '관리자', 참여시각: 6000, 내보냄: false });
  assert.equal(gas.readAll('초대')[0]['만료'], 5000);
  assert.equal(gas.readAll('가족')[0]['참여시각'], 6000);
});

test('열쇠 칸: 숫자처럼 보이는 글자도 글자로 저장되고 찾아진다', () => {
  const { gas } = setup();
  gas.ensureTabs();
  gas.upsert('초대', { 코드: '000123', 권한: '보기', 만료: 1 }, '코드');
  gas.upsert('초대', { 코드: '000123', 권한: '기록', 만료: 2 }, '코드');
  assert.equal(gas.readAll('초대').length, 1);
  assert.equal(gas.readAll('초대')[0]['코드'], '000123');
  assert.equal(gas.findRow('초대', '코드', '000123').obj['권한'], '기록');
});

test('메모처럼 날짜로 오해받을 글자도 그대로', () => {
  const { gas } = setup();
  gas.ensureTabs();
  gas.upsert('기록', { id: 'r1', 메모: '1/2', 시작: 1 });
  assert.equal(gas.readAll('기록')[0]['메모'], '1/2');
});

test('findRow: 시트 행(1부터)과 객체, 없으면 null', () => {
  const { gas } = setup();
  gas.ensureTabs();
  gas.upsert('기기', { 열쇠: 'k1', 가족id: 'f1', 만든시각: 1 }, '열쇠');
  gas.upsert('기기', { 열쇠: 'k2', 가족id: 'f2', 만든시각: 2 }, '열쇠');
  const f = gas.findRow('기기', '열쇠', 'k2');
  assert.equal(f.row, 3); assert.equal(f.obj['가족id'], 'f2'); assert.equal(f.obj['만든시각'], 2);
  assert.equal(gas.findRow('기기', '열쇠', 'nope'), null);
  assert.equal(gas.findRow('기기', '열쇠', ''), null);
});

test('readAll: 한 번의 getValues로 읽는다, 빈 탭은 []', () => {
  const { g, gas } = setup();
  gas.ensureTabs();
  assert.deepEqual(plain(gas.readAll('기록')), []);
  for (let i = 0; i < 5; i++) gas.upsert('기록', { id: `r${i}`, 시작: i });
  const before = g.stats.getValues;
  assert.equal(gas.readAll('기록').length, 5);
  assert.equal(g.stats.getValues - before, 1);
});

test('nowMs: 가짜 시계를 따른다', () => {
  const { g, gas } = setup();
  assert.equal(gas.nowMs(), Date.UTC(2026, 11, 20, 3));
  g.setNow(42);
  assert.equal(gas.nowMs(), 42);
});

test('없는 탭 이름이면 던진다', () => {
  const { gas } = setup();
  gas.ensureTabs();
  assert.throws(() => gas.readAll('없는탭'));
});

// 진짜 시트(구글로 시트 만들기)에서 본 일: 설정 탭의 "19:00"·"07:00"이 시각 칸이 되어 getValues가 Date를 돌려줌
// → 앱 설정에 "1899-12-30T10:32:08.000Z–1899-12-29T22:32:08.000Z"가 보임
test('설정 탭 값이 시트에서 시각·날짜·숫자로 바뀌어 있어도 글자 "19:00"·"07:00"으로 읽음', () => {
  const { g, gas } = setup();
  gas.ensureTabs();
  const sh = g.ss.getSheetByName('설정');
  // 이미 망가진 시트 흉내: 서식을 지우고 사람이 친 것처럼 다시 씀
  for (let r = 2; r <= sh.getLastRow(); r++) {
    const [name, v] = sh.getRange(r, 1, 1, 2).getValues()[0];
    sh.getRange(r, 2).setNumberFormat('General');
    sh.getRange(r, 2).setValues([[v]]);
    assert.ok(name);
  }
  const typed = Object.fromEntries(sh.getDataRange().getValues().slice(1).map((l) => [l[0], Object.prototype.toString.call(l[1])]));
  assert.equal(typed['밤잠시작'], '[object Date]');
  const s = plain(gas.settingsFromRows(gas.readAll('설정')));
  assert.equal(s.nightStart, '19:00');
  assert.equal(s.nightEnd, '07:00');
  assert.equal(s.version, '1');
});

test('글자 칸에 시트가 바꾼 날짜는 "2026-11-21"로 읽음(찾기도 같은 글자로)', () => {
  const { g, gas } = setup();
  gas.ensureTabs();
  const sh = g.ss.getSheetByName('초대');
  sh.getRange(2, 1, 1, 4).setNumberFormat('General');
  sh.getRange(2, 1, 1, 4).setValues([['0123', '기록', '', '2026-11-21']]);
  const row = plain(gas.readAll('초대'))[0];
  assert.equal(String(row['코드']), '123'); // 앞의 0은 시트가 이미 지움: 다시 못 만듦 → 쓸 때 막아야 함
  assert.equal(row['사용한사람'], '2026-11-21');
  assert.equal(gas.findRow('초대', '사용한사람', '2026-11-21').row, 2);
});

test('새 시트 설정 기본값은 appendRow가 아니라 글자 서식으로 써서 시각으로 바뀌지 않음', () => {
  const { g, gas } = setup();
  gas.ensureTabs();
  const vals = g.ss.getSheetByName('설정').getDataRange().getValues().slice(1);
  for (const [n, v] of vals) assert.equal(typeof v, 'string', `${n}: ${Object.prototype.toString.call(v)}`);
});
