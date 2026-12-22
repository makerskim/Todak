// 아기 색 다섯 벌(tokens.css --b1~--b5): 진행 중(진한 바탕 + 흰 글자)·이름 글자(연한 바탕·카드 위)가 밝은·어두운 모드 모두 4.5:1 이상.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { COLORS } from '../../app/js/screens/baby-edit.js';

const css = readFileSync(new URL('../../app/css/tokens.css', import.meta.url), 'utf8');
const darkAt = css.indexOf('@media (prefers-color-scheme:dark)');
const vars = (part) => Object.fromEntries([...part.matchAll(/--([\w-]+):\s*(#[0-9A-Fa-f]{6})/g)].map((m) => [m[1], m[2]]));
const light = vars(css.slice(0, darkAt));
const dark = { ...light, ...vars(css.slice(darkAt)) };

const lum = (h) => {
  const [r, g, b] = [1, 3, 5].map((i) => parseInt(h.slice(i, i + 2), 16) / 255).map((v) => (v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4));
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
};
const ratio = (a, b) => { const x = lum(a), y = lum(b); return (Math.max(x, y) + 0.05) / (Math.min(x, y) + 0.05); };

test('아기 색 고르기의 다섯 색이 모두 tokens.css에 한 벌씩 있음', () => {
  const sets = ['b1', 'b2', 'b3', 'b4', 'b5'].map((k) => light[k].toUpperCase());
  assert.deepEqual([...sets].sort(), [...COLORS].map((c) => c.toUpperCase()).sort());
});

for (const [mode, t] of [['밝은', light], ['어두운', dark]]) {
  test(`${mode} 모드: 흰 글자/진한 바탕, 글자색/연한 바탕·카드·회색 바탕 4.5:1 이상`, () => {
    for (const k of ['b1', 'b2', 'b3', 'b4', 'b5']) {
      const checks = [
        ['흰 글자/진한 바탕', '#FFFFFF', t[k + '-solid']],
        ['글자/연한 바탕', t[k + '-ink'], t[k + '-tint']],
        ['글자/카드', t[k + '-ink'], t.card],
        ['글자/회색 바탕', t[k + '-ink'], t.well],
      ];
      for (const [what, fg, bg] of checks) assert.ok(ratio(fg, bg) >= 4.5, `${k} ${what}: ${fg} on ${bg} = ${ratio(fg, bg).toFixed(2)}`);
    }
  });
}
