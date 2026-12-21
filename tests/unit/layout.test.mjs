// 태블릿 홈 배치 계산(9판 시안 plan): 아기 수·창 크기 → 칸 격자·모양·정사각 타일 크기
import test from 'node:test';
import assert from 'node:assert/strict';
import { plan, tsize, sizes } from '../../app/js/screens/home/layout.js';

const row = (n, W, H, o) => { const L = plan(n, W, H, o); return [L.cols + 'x' + L.rows, L.shape, L.leftMode, L.t]; };

test('가로 1180×820: 1명 side1, 2명 stack(2칸), 3명 side/wide(세 줄), 4명 strip(2×2)', () => {
  assert.deepEqual(row(1, 1180, 820), ['1x1', 'side1', '', 185]);
  assert.deepEqual(row(2, 1180, 820), ['2x1', 'stack', '', 122]);
  assert.deepEqual(row(3, 1180, 820), ['1x3', 'side', 'wide', 92]);
  assert.deepEqual(row(4, 1180, 820), ['2x2', 'strip', '', 105]);
});

test('세로 820×1180: 1명 stack, 2명 strip, 3·4명 side/tall(세로로 쌓음)', () => {
  assert.deepEqual(row(1, 820, 1180), ['1x1', 'stack', '', 174]);
  assert.deepEqual(row(2, 820, 1180), ['1x2', 'strip', '', 174]);
  assert.deepEqual(row(3, 820, 1180), ['1x3', 'side', 'tall', 110]);
  assert.deepEqual(row(4, 820, 1180), ['1x4', 'side', 'tall', 104]);
});

test('타일 크기 이름: 170 XL · 140 L · 110 M · 86 S · 그 아래 XS', () => {
  assert.deepEqual([170, 169, 140, 139, 110, 109, 86, 85].map(tsize), ['XL', 'L', 'L', 'M', 'M', 'S', 'S', 'XS']);
});

test('모든 크기에서 칸이 화면 안(5명 미만): 타일 두 줄 + 머리가 칸 높이를 넘지 않음', () => {
  for (const [W, H] of [[1180, 820], [820, 1180], [768, 1024]]) for (const n of [1, 2, 3, 4]) for (const k of [1, 2]) {
    const L = plan(n, W, H, { k });
    assert.ok(2 * L.t + L.g <= L.ih + 0.5, `${W}x${H} ${n}명 k${k}: 타일 두 줄 ${2 * L.t + L.g} > ${L.ih}`);
    assert.ok(L.t >= 40);
    assert.equal(L.scroll, false);
  }
});

test('5명 이상은 칸 높이를 고정하고 문서가 늘어남', () => {
  const L = plan(6, 820, 1180);
  assert.equal(L.scroll, true);
  assert.equal(L.rows, 6);
  assert.ok(plan(6, 1180, 820).rows === 3);
});

test('진행 칸이 둘이면 항목 하나의 높이로 크기를 줄임(가장 낮은 높이 40px 버튼이 들어가야 함)', () => {
  for (const [W, H] of [[1180, 820], [820, 1180], [768, 1024]]) for (const n of [1, 2, 3, 4]) {
    const S = sizes(plan(n, W, H, { k: 2 }));
    assert.ok(S.perH >= 48, `${W}x${H} ${n}명: 항목 하나 높이 ${S.perH}`);
  }
});
