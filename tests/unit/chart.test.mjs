import test from 'node:test';
import assert from 'node:assert/strict';
import { drawLines } from '../../app/js/screens/chart.js';
import { buildStats, dot } from '../../app/js/screens/stats-data.js';

const DAY = 86400e3, MIN = 60e3, OFF = 9 * 3600e3;
const NOW = Date.parse('2026-12-20T21:40+09:00');
const t0 = Math.floor((NOW + OFF) / DAY) * DAY - OFF;
const fake = () => ({ html: '', setAttribute() {}, set innerHTML(v) { this.html = v; }, get innerHTML() { return this.html; } });
const pts = (svg, id) => svg.html.match(new RegExp(`data-baby="${id}"[^>]*points="([^"]+)"`))[1].split(' ').map((p) => p.split(',').map(Number));
const spec = (o = {}) => ({ unit: 1, minSpan: 100, tick: (v) => `${v}ml`, short: (v) => `${v}`, label: dot, ...o });

test('형제 생일이 달라도 한 날짜 축: 같은 날은 같은 x, 늦게 태어난 아기 선은 중간에서 시작', () => {
  const start = t0 - 48 * DAY;
  const mk = (from) => Array.from({ length: Math.round((t0 - from) / DAY) + 1 }, (_, i) => ({ day: from + i * DAY, value: 100 + i }));
  const svg = fake();
  drawLines(svg, [{ id: 'a', vars: '', pts: mk(start) }, { id: 'b', vars: '', pts: mk(t0 - 10 * DAY) }], spec(), 375, 200);
  const a = pts(svg, 'a'), b = pts(svg, 'b');
  assert.equal(a.length, 49); assert.equal(b.length, 11);
  for (let i = 0; i < 11; i++) assert.equal(b[i][0], a[38 + i][0]);
  assert.ok(a.every(([x, y]) => x >= 0 && x <= 375 && y >= 0 && y <= 200));
  assert.equal(svg._at(a[7][0]), start + 7 * DAY, '누른 자리에서 가장 가까운 날');
  assert.ok(svg.html.includes(`>${dot(t0)}</text>`), '마지막 날짜는 늘 씀');
  const babies = [{ id: 'a', name: 'a', birth: start + 3 * 3600e3 }, { id: 'b', name: 'b', birth: t0 - 10 * DAY }];
  assert.equal(buildStats({ records: [], babies, period: '3m', now: NOW }).labelFrom, start);
});

test('눈금 아래 끝은 0 아래로 안 내려가고, 같은 값·점 하나뿐이어도 나눗셈 오류 없음', () => {
  const p = Array.from({ length: 10 }, (_, i) => ({ day: t0 + i * DAY, value: 0.5 }));
  for (const [q, minSpan] of [[p, 2], [p, 0.1], [p.slice(0, 1), 2]]) {
    const svg = fake();
    drawLines(svg, [{ id: 'a', vars: '', pts: q }], spec({ minSpan, tick: (v) => `${v}회` }), 375, 200);
    const ticks = [...svg.html.matchAll(/>(-?[\d.]+)회</g)].map((m) => Number(m[1]));
    assert.ok(ticks.every((v) => v >= 0), ticks.join());
    assert.ok(pts(svg, 'a').every(([, y]) => y >= 0 && y <= 200));
    assert.ok(!/NaN|Infinity/.test(svg.html));
  }
});
