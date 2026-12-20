import { test } from 'node:test';
import assert from 'node:assert/strict';
import { makeGoogle } from './fake-google.mjs';
import { loadGas } from './load.mjs';
import { KAKAO, post, setupAdmin } from './helpers.mjs';

const T0 = Date.UTC(2026, 11, 20, 3, 0, 0);
const JPEG = Buffer.from('fake-jpeg-bytes').toString('base64');
const b1 = { name: '하준', sex: '남아', birth: Date.UTC(2026, 10, 1, 15), color: '#3366E6' };

function setup() {
  const g = makeGoogle({ now: () => T0, kakao: KAKAO });
  const gas = loadGas(g.globals);
  const admin = setupAdmin(g, gas);
  const call = (k, body) => post(gas, { k, ...body }).json;
  return { g, gas, admin, call };
}
const invite = (s, role, code) => {
  const inv = s.call(s.admin.key, { a: 'invite.create', role });
  return post(s.gas, { a: 'login', code, redirect: 'x', invite: inv.code }).json.k;
};
const folders = (g) => { const it = g.globals.DriveApp.getFoldersByName('아기 기록 사진'); const out = []; while (it.hasNext()) out.push(it.next()); return out; };

test('baby.save: 새 아기가 pull에 나온다', () => {
  const s = setup();
  const r = s.call(s.admin.key, { a: 'baby.save', baby: b1 });
  assert.equal(r.ok, true);
  assert.match(r.baby.id, /^b.{8}$/);
  assert.deepEqual([r.baby.name, r.baby.sex, r.baby.order, r.baby.hidden, r.baby.photoId], ['하준', '남아', 0, false, null]);
  const p = s.call(s.admin.key, { a: 'pull', since: 0 });
  assert.deepEqual(p.babies.map((b) => b.id), [r.baby.id]);
  const r2 = s.call(s.admin.key, { a: 'baby.save', baby: { ...b1, name: '서아', sex: '여아' } });
  assert.equal(r2.baby.order, 1);
});

test('baby.save: 검증 오류 코드', () => {
  const s = setup();
  const err = (patch) => s.call(s.admin.key, { a: 'baby.save', baby: { ...b1, ...patch } }).err;
  assert.equal(err({ sex: '기타' }), 'bad_sex');
  assert.equal(err({ name: '   ' }), 'bad_name');
  assert.equal(err({ name: 'a'.repeat(21) }), 'bad_name');
  assert.equal(err({ birth: '2026-11-01' }), 'bad_birth');
  assert.equal(err({ color: '#000000' }), 'bad_color');
  assert.equal(s.call(s.admin.key, { a: 'pull', since: 0 }).babies.length, 0);
});

test('baby.save: 이름 앞뒤 공백 제거, 고치기는 같은 id, 없는 id는 not_found', () => {
  const s = setup();
  const id = s.call(s.admin.key, { a: 'baby.save', baby: { ...b1, name: ' 하준 ' } }).baby.id;
  const r = s.call(s.admin.key, { a: 'baby.save', baby: { ...b1, id, name: '하준이', hidden: true, order: 3 } });
  assert.deepEqual([r.baby.id, r.baby.name, r.baby.hidden, r.baby.order], [id, '하준이', true, 3]);
  assert.equal(s.call(s.admin.key, { a: 'pull', since: 0 }).babies.length, 1);
  assert.equal(s.call(s.admin.key, { a: 'baby.save', baby: { ...b1, id: 'nope' } }).err, 'not_found');
});

test('baby.save: 보기 권한은 forbidden, 기록 권한은 가능', () => {
  const s = setup();
  const view = invite(s, '보기', 'code-gma');
  const rec = invite(s, '기록', 'code-dad');
  assert.equal(s.call(view, { a: 'baby.save', baby: b1 }).err, 'forbidden');
  assert.equal(s.call(rec, { a: 'baby.save', baby: b1 }).ok, true);
});

test('사진: 폴더 하나, 아기당 파일 하나, 다시 저장하면 새 파일로 교체', () => {
  const s = setup();
  const r1 = s.call(s.admin.key, { a: 'baby.save', baby: b1, photo: JPEG });
  assert.ok(r1.baby.photoId);
  const r2 = s.call(s.admin.key, { a: 'baby.save', baby: { ...b1, id: r1.baby.id }, photo: 'data:image/jpeg;base64,' + JPEG });
  assert.notEqual(r2.baby.photoId, r1.baby.photoId);
  assert.equal(folders(s.g).length, 1);
  const it = folders(s.g)[0].getFilesByName(r1.baby.id + '.jpg'); let n = 0; while (it.hasNext()) { it.next(); n++; }
  assert.equal(n, 1);
  assert.equal(s.g.globals.DriveApp.getFileById(r1.baby.photoId).isTrashed(), true);
});

test('사진: 사진 없이 고치면 photoId 유지, 300KB 넘으면 photo_too_big', () => {
  const s = setup();
  const r1 = s.call(s.admin.key, { a: 'baby.save', baby: b1, photo: JPEG });
  const r2 = s.call(s.admin.key, { a: 'baby.save', baby: { ...b1, id: r1.baby.id, name: '하준이' } });
  assert.equal(r2.baby.photoId, r1.baby.photoId);
  const big = Buffer.alloc(300 * 1024 + 1, 1).toString('base64');
  const r3 = s.call(s.admin.key, { a: 'baby.save', baby: { ...b1, id: r1.baby.id }, photo: big });
  assert.equal(r3.err, 'photo_too_big');
  assert.equal(s.call(s.admin.key, { a: 'pull', since: 0 }).babies[0].photoId, r1.baby.photoId);
  const ok = Buffer.alloc(300 * 1024, 1).toString('base64');
  assert.equal(s.call(s.admin.key, { a: 'baby.save', baby: { ...b1, id: r1.baby.id }, photo: ok }).ok, true);
});

test('photo: 아기의 사진파일id만 돌려준다(보기 권한도 가능), 그 밖의 파일은 not_found', () => {
  const s = setup();
  const view = invite(s, '보기', 'code-gma');
  const r = s.call(s.admin.key, { a: 'baby.save', baby: b1, photo: JPEG });
  const got = s.call(view, { a: 'photo', photoId: r.baby.photoId });
  assert.deepEqual([got.ok, got.data], [true, JPEG]);
  // 아기와 무관한 드라이브 파일
  const other = folders(s.g)[0].createFile('비밀.txt', 'secret', 'text/plain').getId();
  assert.equal(s.call(view, { a: 'photo', photoId: other }).err, 'not_found');
  assert.equal(s.call(view, { a: 'photo', photoId: 'zzz' }).err, 'not_found');
  assert.equal(s.call(view, { a: 'photo' }).err, 'not_found');
  assert.equal(s.call('badkey', { a: 'photo', photoId: r.baby.photoId }).err, 'bad_key');
});

test('settings.save: 기록이름 30자, 밤잠 HH:MM, 관리자만', () => {
  const s = setup();
  const ok = s.call(s.admin.key, { a: 'settings.save', settings: { recordName: '우리 집', nightStart: '20:00', nightEnd: '06:30' } });
  assert.deepEqual([ok.ok, ok.settings.recordName, ok.settings.nightStart, ok.settings.nightEnd], [true, '우리 집', '20:00', '06:30']);
  assert.equal(s.call(s.admin.key, { a: 'settings.save', settings: { recordName: 'x'.repeat(31) } }).err, 'bad_request');
  assert.equal(s.call(s.admin.key, { a: 'settings.save', settings: { recordName: 5 } }).err, 'bad_request');
  assert.equal(s.call(s.admin.key, { a: 'settings.save', settings: { nightEnd: '7:00' } }).err, 'bad_request');
  const rec = invite(s, '기록', 'code-dad');
  assert.equal(s.call(rec, { a: 'settings.save', settings: { recordName: 'a' } }).err, 'forbidden');
});

test('me.rename: 본인만 바꾸고(보기도 가능), 1–20자, 옛 기록의 by는 그대로', () => {
  const s = setup();
  const view = invite(s, '보기', 'code-gma');
  s.call(s.admin.key, { a: 'baby.save', baby: b1 });
  const r = s.call(view, { a: 'me.rename', name: '  외할머니 ' });
  assert.deepEqual([r.ok, r.me.name, r.me.role], [true, '외할머니', '보기']);
  const p = s.call(s.admin.key, { a: 'pull', since: 0 });
  assert.deepEqual(p.family.map((m) => m.name).sort(), ['엄마', '외할머니']);
  assert.equal(p.family.find((m) => m.name === '엄마').role, '관리자');
  assert.equal(s.call(view, { a: 'me.rename', name: '' }).err, 'bad_name');
  assert.equal(s.call(view, { a: 'me.rename', name: '   ' }).err, 'bad_name');
  assert.equal(s.call(view, { a: 'me.rename', name: 'ㄱ'.repeat(21) }).err, 'bad_name');
  assert.equal(s.call(view, { a: 'me.rename', name: 7 }).err, 'bad_name');
  assert.equal(s.call(view, { a: 'me.rename', name: 'ㄱ'.repeat(20) }).ok, true);
  assert.equal(s.call('nope', { a: 'me.rename', name: '가' }).err, 'bad_key');
  // 옛 기록의 by 는 이름 글자 그대로
  const mom = s.admin.key;
  s.call(mom, { a: 'ops', ops: [{ opId: 'o1', t: 'add', rec: { id: 'r1', babyId: 'x', item: '소변', start: T0 } }] });
  s.call(mom, { a: 'me.rename', name: '엄마2' });
  assert.equal(s.call(mom, { a: 'pull', since: 0 }).records.find((x) => x.id === 'r1').by, '엄마');
});

test('pull.settings.sheetUrl: 스프레드시트 주소', () => {
  const s = setup();
  assert.match(s.call(s.admin.key, { a: 'pull', since: 0 }).settings.sheetUrl, /^https:\/\/docs\.google\.com\/spreadsheets\/d\/.+/);
});

test('me.hasSiriKey: 열쇠를 만들기 전 false, 만든 뒤 true, 열쇠 글자는 pull 어디에도 없음', () => {
  const s = setup();
  assert.equal(s.call(s.admin.key, { a: 'pull', since: 0 }).me.hasSiriKey, false);
  const k = s.call(s.admin.key, { a: 'siri.key' }).siriKey;
  const p = s.call(s.admin.key, { a: 'pull', since: 0 });
  assert.equal(p.me.hasSiriKey, true);
  assert.equal(p.family[0].hasSiriKey, true);
  assert.equal(Object.keys(p.me).includes('siriKey'), false);
  assert.equal(JSON.stringify(p).includes(k), false);
});

test('권한 칸의 앞뒤 공백(손으로 고친 시트)은 무시: "기록 "도 기록 권한', () => {
  const s = setup();
  const k = invite(s, '기록', 'code-dad');
  const f = s.gas.readAll('가족').find((r) => r['이름'] === '아빠');
  s.gas.upsert('가족', { id: f['id'], 권한: ' 기록 ' }, 'id');
  const r = s.call(k, { a: 'ops', ops: [{ opId: 'o1', t: 'add', rec: { id: 'r1', babyId: 'x', item: '소변', start: T0 } }] });
  assert.equal(r.ok, true);
  assert.equal(s.call(k, { a: 'pull', since: 0 }).me.role, '기록');
});
