// 새 기기에서 구글로 시작: 드라이브에서 이 앱이 만든 시트를 찾고 설정 탭의 서버 주소를 읽는다.
import test from 'node:test';
import assert from 'node:assert/strict';
import { findRecords, validServer } from '../../app/js/google-find.js';

const res = (status, body) => ({ ok: status < 300, status, text: async () => JSON.stringify(body) });
const EXEC = 'https://script.google.com/macros/s/AKfy-test_1/exec';

test('토닥 시트만, 주소가 바른 것만 기록으로(주소 없는 시트는 셈), 토큰은 Bearer로', async () => {
  const seen = [];
  const fetch = async (url, init) => {
    seen.push([url, init.headers.Authorization]);
    if (url.startsWith('https://www.googleapis.com/drive/v3/files?')) return res(200, { files: [{ id: 'sheetA00001', name: 'A' }, { id: 'sheetB00001', name: 'B' }, { id: 'sheetC00001', name: '가계부' }, { id: 'sheetD00001', name: 'D' }] });
    if (url.includes('sheetA00001')) return res(200, { values: [['이름', '값'], ['밤잠시작', '19:00'], ['기록이름', '토닥이네'], ['주소', EXEC]] });
    if (url.includes('sheetB00001')) return res(200, { values: [['이름', '값'], ['밤잠시작', '19:00']] });
    if (url.includes('sheetC00001')) return res(400, { error: { message: 'Unable to parse range' } });
    if (url.includes('sheetD00001')) return res(200, { values: [['기록이름', '나쁜'], ['주소', 'https://evil.example/exec']] });
    return res(404, {});
  };
  const out = await findRecords({ fetch, token: 'T' });
  assert.deepEqual(out, { records: [{ id: 'sheetA00001', name: '토닥이네', endpoint: EXEC }], noAddress: 2 });
  assert.ok(seen.every(([, a]) => a === 'Bearer T'));
  assert.match(seen[1][0], /\/values\/%EC%84%A4%EC%A0%95!A1%3AB60$/);
});

test('토큰이 만료(401)면 auth 오류', async () => {
  await assert.rejects(findRecords({ fetch: async () => res(401, {}), token: 'T' }), (e) => e.code === 'auth');
});

test('서버 주소 모양', () => {
  assert.equal(validServer(EXEC), true);
  assert.equal(validServer('https://script.google.com/a/macros/example.com/s/AKfy/exec'), true);
  assert.equal(validServer('http://127.0.0.1:4000/exec'), true);
  assert.equal(validServer('https://script.google.com/macros/s/x/exec?x=1'), false);
  assert.equal(validServer('javascript:alert(1)'), false);
});
