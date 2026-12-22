// QR 코드(ui/qr.js): 크기·위치 찾기 무늬·형식 정보, 같은 글자는 같은 그림. (바깥 해독기 jsQR로 1~1000자 확인한 그림의 지문을 고정)
import test from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { qrMatrix, qrSvg } from '../../app/js/ui/qr.js';

const bits = (q) => { let s = ''; for (let y = 0; y < q.size; y++) for (let x = 0; x < q.size; x++) s += q.dark(x, y) ? 1 : 0; return s; };
const HI = 'b950ae9d87d3';
const LINK = 'https://example.github.io/Todak/#s=' + encodeURIComponent('https://script.google.com/macros/s/AKfycbx' + 'a'.repeat(64) + '/exec');

test('버전: 짧은 글은 1(21칸), 다른 기기 링크(약 150자)는 들어가는 가장 작은 버전, 너무 길면 오류', () => {
  assert.equal(qrMatrix('hi').size, 21);
  const q = qrMatrix(LINK);
  assert.equal(q.size, q.version * 4 + 17);
  assert.ok(q.version >= 7 && q.version <= 10, String(q.version));
  assert.throws(() => qrMatrix('x'.repeat(3000)), /qr_too_long/);
});

test('세 모서리의 위치 찾기 무늬(7칸 테두리 + 가운데 3칸)와 시간 줄', () => {
  const q = qrMatrix(LINK), n = q.size;
  for (const [cx, cy] of [[3, 3], [n - 4, 3], [3, n - 4]]) {
    for (let d = -3; d <= 3; d++) {
      assert.equal(q.dark(cx + d, cy - 3), true); assert.equal(q.dark(cx - 3, cy + d), true);
      assert.equal(q.dark(cx + d, cy - 2), Math.abs(d) === 3);
    }
    assert.equal(q.dark(cx, cy), true);
  }
  for (let i = 8; i < n - 8; i++) { assert.equal(q.dark(i, 6), i % 2 === 0); assert.equal(q.dark(6, i), i % 2 === 0); }
  assert.equal(q.dark(8, n - 8), true, '어두운 칸 하나');
});

test('같은 글자는 늘 같은 그림(해독기로 확인한 지문), svg는 흰 바탕 + 둘레 4칸', () => {
  assert.equal(createHash('sha1').update(bits(qrMatrix('hi'))).digest('hex').slice(0, 12), HI);
  assert.equal(bits(qrMatrix(LINK)), bits(qrMatrix(LINK)));
  const svg = qrSvg('hi');
  assert.match(svg, /^<svg viewBox="0 0 29 29" role="img"/);
  assert.match(svg, /<rect width="29" height="29" fill="#fff"\/>/);
});
