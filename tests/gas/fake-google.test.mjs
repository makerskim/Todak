import { test } from 'node:test';
import assert from 'node:assert/strict';
import { makeGoogle } from './fake-google.mjs';

test('시트: 1부터 센 행·열, 날짜는 Date로, 크기 틀리면 던짐', () => {
  const { ss } = makeGoogle();
  const sh = ss.insertSheet('t');
  sh.appendRow(['a', 1, new Date(1000)]);
  assert.equal(sh.getLastRow(), 1);
  const v = sh.getRange(1, 1, 1, 3).getValues();
  assert.deepEqual([v[0][0], v[0][1], v[0][2].getTime()], ['a', 1, 1000]);
  assert.throws(() => sh.getRange(1, 1, 2, 2).setValues([[1, 2]]));
  assert.throws(() => sh.getRange(0, 1));
  assert.deepEqual(sh.getDataRange().getValues().length, 1);
});

test('시트: 서식 없는 칸의 "19:00"은 시각으로 바뀌고 "@" 칸은 setValues 때 글자 그대로', () => {
  const { ss, globals } = makeGoogle();
  ss.setSpreadsheetTimeZone('Asia/Seoul');
  const sh = ss.insertSheet('t');
  sh.getRange(1, 2, 10, 1).setNumberFormat('@');
  sh.getRange(1, 1, 1, 3).setValues([['19:00', '19:00', '2026-11-21']]);
  const [a, b, c] = sh.getRange(1, 1, 1, 3).getValues()[0];
  assert.equal(Object.prototype.toString.call(a), '[object Date]');
  // 진짜 시트에서 본 값: 1899-12-30T10:32:08.000Z(서울 1899년 시간대 +8:27:52)
  assert.equal(a.toISOString(), '1899-12-30T10:32:08.000Z');
  assert.equal(globals.Utilities.formatDate(a, 'Asia/Seoul', 'HH:mm'), '19:00');
  assert.equal(b, '19:00');
  assert.equal(globals.Utilities.formatDate(c, 'Asia/Seoul', 'yyyy-MM-dd'), '2026-11-21');
});

test('시트: appendRow는 사람이 친 것처럼 해석해 "@" 칸이어도 "07:00"이 시각으로 바뀜(진짜 시트에서 본 일)', () => {
  const { ss } = makeGoogle();
  const sh = ss.insertSheet('t');
  sh.getRange(1, 1, 10, 2).setNumberFormat('@');
  sh.appendRow(['밤잠끝', '07:00']);
  assert.equal(Object.prototype.toString.call(sh.getRange(1, 2).getValues()[0][0]), '[object Date]');
});

test('LockService: 부르는 횟수를 세고 겹쳐 잠그면 던진다', () => {
  const { globals, lock } = makeGoogle();
  const l = globals.LockService.getScriptLock();
  l.waitLock(30000);
  assert.throws(() => l.waitLock(30000));
  l.releaseLock();
  assert.deepEqual({ w: lock.waits, r: lock.releases, held: lock.held }, { w: 1, r: 1, held: false });
});

test('CacheService: ttl이 지나면 사라진다', () => {
  const { globals, setNow } = makeGoogle({ now: () => 0 });
  const c = globals.CacheService.getScriptCache();
  c.put('op1', '1', 60);
  assert.equal(c.get('op1'), '1');
  setNow(61000);
  assert.equal(c.get('op1'), null);
});

test('PropertiesService와 Utilities', () => {
  const { globals } = makeGoogle();
  const p = globals.PropertiesService.getScriptProperties();
  assert.equal(p.getProperty('x'), null);
  p.setProperty('x', 'y');
  assert.equal(p.getProperty('x'), 'y');
  const u = globals.Utilities;
  assert.match(u.getUuid(), /^[0-9a-f-]{36}$/);
  assert.equal(u.newBlob(u.base64Decode(u.base64Encode('가나다')), 'text/plain', 'a.txt').getDataAsString(), '가나다');
  assert.equal(u.newBlob('x', 'image/jpeg', 'p.jpg').getContentType(), 'image/jpeg');
});

test('DriveApp: 폴더 찾기/만들기, 파일 하나를 덮어쓰고 휴지통', () => {
  const { globals } = makeGoogle();
  const D = globals.DriveApp;
  assert.equal(D.getFoldersByName('아기 기록 사진').hasNext(), false);
  const folder = D.createFolder('아기 기록 사진');
  assert.equal(D.getFoldersByName('아기 기록 사진').next().getId(), folder.getId());
  const f = folder.createFile('b1.jpg', 'AAA', 'image/jpeg');
  const again = folder.getFilesByName('b1.jpg').next();
  again.setContent('BBB');
  assert.equal(D.getFileById(f.getId()).getBlob().getDataAsString(), 'BBB');
  f.setTrashed(true);
  assert.equal(folder.getFilesByName('b1.jpg').hasNext(), false);
});

test('ContentService', () => {
  const { globals } = makeGoogle();
  const o = globals.ContentService.createTextOutput('{"ok":true}').setMimeType(globals.ContentService.MimeType.JSON);
  assert.equal(o.getContent(), '{"ok":true}');
  assert.equal(o.getMimeType(), 'JSON');
});

test('UrlFetchApp: 카카오 토큰 교환과 사용자 정보, 기록 남김', () => {
  const { globals, fetchLog } = makeGoogle({ kakao: { c1: { id: 777, nickname: '엄마' } } });
  const F = globals.UrlFetchApp;
  const tok = JSON.parse(F.fetch('https://kauth.kakao.com/oauth/token', { method: 'post', payload: { grant_type: 'authorization_code', code: 'c1', redirect_uri: 'x', client_id: 'k' } }).getContentText());
  const me = JSON.parse(F.fetch('https://kapi.kakao.com/v2/user/me', { headers: { Authorization: `Bearer ${tok.access_token}` } }).getContentText());
  assert.deepEqual(me, { id: 777, properties: { nickname: '엄마' } });
  assert.equal(fetchLog.length, 2);
  assert.throws(() => F.fetch('https://kauth.kakao.com/oauth/token', { method: 'post', payload: { grant_type: 'authorization_code', code: 'bad' } }));
  const r = F.fetch('https://kauth.kakao.com/oauth/token', { method: 'post', muteHttpExceptions: true, payload: { grant_type: 'authorization_code', code: 'bad' } });
  assert.equal(r.getResponseCode(), 400);
  assert.throws(() => F.fetch('https://example.com/'));
});
